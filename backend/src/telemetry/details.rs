use crate::telemetry::{classify_interface, is_filter_interface, TelemetryEngine};
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Serialize, Clone, Default)]
pub struct CpuDetails {
    pub name: String,
    pub utilization_pct: f32,
    pub utility_pct: f32,
    pub speed_mhz: f64,
    pub base_speed_mhz: f64,
    pub sockets: u32,
    pub cores: u32,
    pub logical_processors: u32,
    pub virtualization: Option<bool>,
    pub l1_cache_kb: u64,
    pub l2_cache_kb: u64,
    pub l3_cache_kb: u64,
    pub processes: u32,
    pub threads: u32,
    pub handles: u32,
    pub uptime_secs: u64,
}

#[derive(Serialize, Clone, Default)]
pub struct MemoryDetails {
    pub total_bytes: u64,
    pub in_use_bytes: u64,
    pub available_bytes: u64,
    pub committed_bytes: u64,
    pub commit_limit_bytes: u64,
    pub cached_bytes: u64,
    pub paged_pool_bytes: u64,
    pub nonpaged_pool_bytes: u64,
    pub standby_bytes: u64,
    pub modified_bytes: u64,
    pub free_bytes: u64,
    pub hardware_reserved_bytes: u64,
    pub speed_mhz: u32,
    pub slots_used: u32,
    pub slots_total: u32,
    pub form_factor: String,
    pub memory_type: String,
}

#[derive(Serialize, Clone, Default)]
pub struct DiskDetails {
    pub id: String,
    pub label: String,
    pub model: String,
    pub media_type: String,
    pub bus_type: String,
    pub drive_letters: Vec<String>,
    pub capacity_bytes: u64,
    pub formatted_bytes: u64,
    pub is_system_disk: bool,
    pub has_page_file: bool,
    pub active_time_pct: f32,
    pub avg_response_ms: f32,
    pub read_bytes_sec: u64,
    pub write_bytes_sec: u64,
}

#[derive(Serialize, Clone, Default)]
pub struct NetworkDetails {
    pub name: String,
    pub description: String,
    pub adapter_type: String,
    pub connected: bool,
    pub link_speed_bps: u64,
    pub ipv4: Vec<String>,
    pub ipv6: Vec<String>,
    pub mac_address: String,
    pub ssid: Option<String>,
    pub signal_pct: Option<u32>,
    pub send_bytes_sec: u64,
    pub recv_bytes_sec: u64,
    pub total_sent_bytes: u64,
    pub total_received_bytes: u64,
}

#[derive(Serialize, Clone, Default)]
pub struct EngineUtil {
    pub name: String,
    pub pct: f32,
}

#[derive(Serialize, Clone, Default)]
pub struct GpuDetails {
    pub id: String,
    pub name: String,
    pub utilization_pct: f32,
    pub engines: Vec<EngineUtil>,
    pub dedicated_used_bytes: u64,
    pub shared_used_bytes: u64,
    pub dedicated_total_bytes: u64,
    pub shared_total_bytes: u64,
    pub driver_version: String,
    pub driver_date: String,
    pub physical_location: String,
}

#[derive(Serialize, Clone, Default)]
pub struct SystemDetails {
    pub platform: &'static str,
    pub static_ready: bool,
    pub serial_ports: Vec<String>,
    pub cpu: CpuDetails,
    pub memory: MemoryDetails,
    pub disks: Vec<DiskDetails>,
    pub networks: Vec<NetworkDetails>,
    pub gpus: Vec<GpuDetails>,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct StaticMemModule {
    capacity: u64,
    speed: u32,
    form_factor: u32,
    mem_type: u32,
    locator: String,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct StaticDisk {
    id: String,
    name: String,
    media_type: String,
    bus_type: String,
    size: u64,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct StaticLogicalDisk {
    letter: String,
    size: u64,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct StaticGpu {
    name: String,
    driver_version: String,
    driver_date: String,
    location: String,
    dedicated_bytes: u64,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct StaticNic {
    name: String,
    description: String,
    speed_bps: u64,
    status: String,
}

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
struct StaticDetails {
    sockets: u32,
    cores: u32,
    logical: u32,
    virtualization: Option<bool>,
    l1_kb: u64,
    l2_kb: u64,
    l3_kb: u64,
    visible_memory_bytes: u64,
    mem_slots_total: u32,
    mem_modules: Vec<StaticMemModule>,
    disks: Vec<StaticDisk>,
    logical_disks: Vec<StaticLogicalDisk>,
    pagefiles: Vec<String>,
    system_drive: String,
    gpus: Vec<StaticGpu>,
    adapters: Vec<StaticNic>,
}

#[derive(Clone, Default)]
struct GpuDyn {
    luid: String,
    util: f32,
    engines: Vec<EngineUtil>,
    dedicated: u64,
    shared: u64,
}

#[derive(Clone, Default)]
struct DiskDyn {
    id: String,
    letters: Vec<String>,
    active_pct: f32,
    resp_ms: f32,
    read_bps: u64,
    write_bps: u64,
}

#[derive(Clone, Default)]
struct DynamicDetails {
    speed_mhz: f64,
    utility_pct: f64,
    processes: u32,
    threads: u32,
    handles: u32,
    physical_total: u64,
    physical_available: u64,
    memory: HashMap<&'static str, u64>,
    disks: Vec<DiskDyn>,
    gpus: Vec<GpuDyn>,
}

#[derive(Clone, Default)]
struct WlanInfo {
    ssid: String,
    signal_pct: u32,
    connected: bool,
}

/// One second of per-device activity, kept so charts have no holes while the page shows something else.
#[derive(Serialize, Clone, Default)]
pub struct DevicePoint {
    pub t: i64,
    /// (disk id, active time %)
    pub disks: Vec<(String, f32)>,
    /// (adapter name, sent bytes/s, received bytes/s)
    pub nets: Vec<(String, u64, u64)>,
    /// (adapter id, utilization %)
    pub gpus: Vec<(String, f32)>,
}

const HISTORY_SECONDS: usize = 3600;

pub struct DetailsStore {
    history: RwLock<VecDeque<DevicePoint>>,
    dynamic: RwLock<DynamicDetails>,
    wlan: RwLock<Vec<WlanInfo>>,
    static_info: RwLock<Option<StaticDetails>>,
    static_loading: AtomicBool,
    static_last_fail: RwLock<Option<Instant>>,
    nic_desc: RwLock<HashMap<String, String>>,
}

impl DetailsStore {
    pub fn new() -> Self {
        DetailsStore {
            history: RwLock::new(VecDeque::new()),
            dynamic: RwLock::new(DynamicDetails::default()),
            wlan: RwLock::new(Vec::new()),
            static_info: RwLock::new(None),
            static_loading: AtomicBool::new(false),
            static_last_fail: RwLock::new(None),
            nic_desc: RwLock::new(HashMap::new()),
        }
    }

    pub fn history_since(&self, t: i64) -> Vec<DevicePoint> {
        self.history.read().iter().filter(|p| p.t > t).cloned().collect()
    }

    fn record(&self, point: DevicePoint) {
        let mut history = self.history.write();
        history.push_back(point);
        while history.len() > HISTORY_SECONDS {
            history.pop_front();
        }
    }

    pub fn ensure_static_loading(self: &Arc<Self>) {
        if self.static_info.read().is_some() {
            return;
        }
        if let Some(t) = *self.static_last_fail.read() {
            if t.elapsed() < Duration::from_secs(60) {
                return;
            }
        }
        if self.static_loading.swap(true, Ordering::SeqCst) {
            return;
        }
        let store = self.clone();
        std::thread::Builder::new()
            .name("tb-static-hw".into())
            .spawn(move || {
                match load_static_details() {
                    Some(s) => {
                        *store.nic_desc.write() = s.adapters.iter().map(|a| (a.name.to_lowercase(), a.description.clone())).collect();
                        *store.static_info.write() = Some(s);
                    }
                    None => *store.static_last_fail.write() = Some(Instant::now()),
                }
                store.static_loading.store(false, Ordering::SeqCst);
            })
            .ok();
    }
}

#[cfg(windows)]
fn load_static_details() -> Option<StaticDetails> {
    use std::os::windows::process::CommandExt;
    const SCRIPT: &str = r#"
$ErrorActionPreference='SilentlyContinue'
$cs=Get-CimInstance Win32_ComputerSystem
$cpu=@(Get-CimInstance Win32_Processor)
$cache=@(Get-CimInstance Win32_CacheMemory)
$mem=@(Get-CimInstance Win32_PhysicalMemory)
$arr=@(Get-CimInstance Win32_PhysicalMemoryArray)
$vid=@(Get-CimInstance Win32_VideoController)
$ld=@(Get-CimInstance Win32_LogicalDisk | Where-Object {$_.DriveType -in 2,3})
$pf=@(Get-CimInstance Win32_PageFileUsage)
$pd=@(Get-PhysicalDisk)
$na=@(Get-NetAdapter)
function CacheKb($lvl){ [uint64](($cache | Where-Object {$_.Level -eq $lvl} | Measure-Object InstalledSize -Sum).Sum) }
$classKey='HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'
$gpus=@(foreach($v in $vid){
  $loc=(Get-PnpDeviceProperty -InstanceId $v.PNPDeviceID -KeyName DEVPKEY_Device_LocationInfo).Data
  $ded=[uint64]0
  foreach($k in (Get-ChildItem $classKey | Where-Object {$_.PSChildName -match '^\d{4}$'})){
    $p=Get-ItemProperty $k.PSPath
    if($p.DriverDesc -eq $v.Name){ $q=$p.'HardwareInformation.qwMemorySize'; if($q -is [byte[]]){$ded=[BitConverter]::ToUInt64($q,0)} elseif($q){$ded=[uint64]$q}; break }
  }
  [pscustomobject]@{name=$v.Name;driver_version=$v.DriverVersion;driver_date=$(if($v.DriverDate){$v.DriverDate.ToString('yyyy-MM-dd')}else{''});location=$loc;dedicated_bytes=$ded}
})
[pscustomobject]@{
  sockets=[int]$cpu.Count
  cores=[int](($cpu|Measure-Object NumberOfCores -Sum).Sum)
  logical=[int](($cpu|Measure-Object NumberOfLogicalProcessors -Sum).Sum)
  virtualization=[bool]($cpu[0].VirtualizationFirmwareEnabled -or $cs.HypervisorPresent)
  l1_kb=(CacheKb 3); l2_kb=(CacheKb 4); l3_kb=(CacheKb 5)
  visible_memory_bytes=[uint64]$cs.TotalPhysicalMemory
  mem_slots_total=[int](($arr|Measure-Object MemoryDevices -Sum).Sum)
  mem_modules=@($mem|ForEach-Object{[pscustomobject]@{capacity=[uint64]$_.Capacity;speed=[int]$(if($_.ConfiguredClockSpeed){$_.ConfiguredClockSpeed}else{$_.Speed});form_factor=[int]$_.FormFactor;mem_type=[int]$_.SMBIOSMemoryType;locator=[string]$_.DeviceLocator}})
  disks=@($pd|ForEach-Object{[pscustomobject]@{id=[string]$_.DeviceId;name=[string]$_.FriendlyName;media_type=[string]$_.MediaType;bus_type=[string]$_.BusType;size=[uint64]$_.Size}})
  logical_disks=@($ld|ForEach-Object{[pscustomobject]@{letter=[string]$_.DeviceID;size=[uint64]$_.Size}})
  pagefiles=@($pf|ForEach-Object{([string]$_.Name).Substring(0,2).ToUpper()})
  system_drive=[string]$env:SystemDrive
  gpus=$gpus
  adapters=@($na|ForEach-Object{[pscustomobject]@{name=[string]$_.Name;description=[string]$_.InterfaceDescription;speed_bps=[uint64]$_.Speed;status=[string]$_.Status}})
} | ConvertTo-Json -Depth 6 -Compress
"#;
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT])
        .creation_flags(0x0800_0000)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let start = text.find('{')?;
    serde_json::from_str::<StaticDetails>(&text[start..]).ok()
}

#[cfg(not(windows))]
fn load_static_details() -> Option<StaticDetails> {
    Some(StaticDetails::default())
}

#[cfg(windows)]
#[allow(non_snake_case, non_camel_case_types)]
mod ffi {
    use std::ffi::c_void;

    #[repr(C)]
    pub struct PDH_FMT_COUNTERVALUE {
        pub status: u32,
        pub value: f64,
    }

    #[repr(C)]
    pub struct PDH_FMT_COUNTERVALUE_ITEM_W {
        pub name: *const u16,
        pub value: PDH_FMT_COUNTERVALUE,
    }

    #[link(name = "pdh")]
    extern "system" {
        pub fn PdhOpenQueryW(src: *const u16, user: usize, q: *mut isize) -> i32;
        pub fn PdhAddEnglishCounterW(q: isize, path: *const u16, user: usize, c: *mut isize) -> i32;
        pub fn PdhCollectQueryData(q: isize) -> i32;
        pub fn PdhGetFormattedCounterValue(c: isize, fmt: u32, ty: *mut u32, v: *mut PDH_FMT_COUNTERVALUE) -> i32;
        pub fn PdhGetFormattedCounterArrayW(c: isize, fmt: u32, size: *mut u32, count: *mut u32, buf: *mut u8) -> i32;
        pub fn PdhCloseQuery(q: isize) -> i32;
    }

    #[repr(C)]
    pub struct PERFORMANCE_INFORMATION {
        pub cb: u32,
        pub CommitTotal: usize,
        pub CommitLimit: usize,
        pub CommitPeak: usize,
        pub PhysicalTotal: usize,
        pub PhysicalAvailable: usize,
        pub SystemCache: usize,
        pub KernelTotal: usize,
        pub KernelPaged: usize,
        pub KernelNonpaged: usize,
        pub PageSize: usize,
        pub HandleCount: u32,
        pub ProcessCount: u32,
        pub ThreadCount: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        pub fn GetTickCount64() -> u64;
        pub fn K32GetPerformanceInfo(info: *mut PERFORMANCE_INFORMATION, cb: u32) -> i32;
    }

    #[link(name = "advapi32")]
    extern "system" {
        pub fn RegOpenKeyExW(key: isize, sub: *const u16, opts: u32, sam: u32, out: *mut isize) -> i32;
        pub fn RegQueryValueExW(key: isize, name: *const u16, reserved: *mut u32, ty: *mut u32, data: *mut u8, len: *mut u32) -> i32;
        pub fn RegCloseKey(key: isize) -> i32;
    }

    #[link(name = "wlanapi")]
    extern "system" {
        pub fn WlanOpenHandle(version: u32, reserved: *mut c_void, negotiated: *mut u32, handle: *mut isize) -> u32;
        pub fn WlanCloseHandle(handle: isize, reserved: *mut c_void) -> u32;
        pub fn WlanEnumInterfaces(handle: isize, reserved: *mut c_void, list: *mut *mut u8) -> u32;
        pub fn WlanQueryInterface(handle: isize, guid: *const u8, opcode: u32, reserved: *mut c_void, size: *mut u32, data: *mut *mut u8, ty: *mut u32) -> u32;
        pub fn WlanFreeMemory(p: *mut c_void);
    }
}

#[cfg(windows)]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn read_registry(subkey: &str, value: &str) -> Option<(u32, Vec<u8>)> {
    unsafe {
        let mut h: isize = 0;
        if ffi::RegOpenKeyExW(0x8000_0002u32 as isize, wide(subkey).as_ptr(), 0, 0x20019, &mut h) != 0 {
            return None;
        }
        let mut ty = 0u32;
        let mut len = 0u32;
        let name = wide(value);
        let mut res = ffi::RegQueryValueExW(h, name.as_ptr(), std::ptr::null_mut(), &mut ty, std::ptr::null_mut(), &mut len);
        let mut buf = vec![0u8; len as usize];
        if res == 0 {
            res = ffi::RegQueryValueExW(h, name.as_ptr(), std::ptr::null_mut(), &mut ty, buf.as_mut_ptr(), &mut len);
        }
        ffi::RegCloseKey(h);
        if res != 0 {
            return None;
        }
        buf.truncate(len as usize);
        Some((ty, buf))
    }
}

#[cfg(windows)]
fn cpu_registry_info() -> (String, f64) {
    const KEY: &str = "HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0";
    let name = read_registry(KEY, "ProcessorNameString")
        .map(|(_, b)| {
            let u: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|&c| c != 0).collect();
            String::from_utf16_lossy(&u).trim().to_string()
        })
        .unwrap_or_default();
    let mhz = read_registry(KEY, "~MHz")
        .filter(|(_, b)| b.len() >= 4)
        .map(|(_, b)| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f64)
        .unwrap_or(0.0);
    (name, mhz)
}

#[cfg(windows)]
struct Pdh {
    query: isize,
}

#[cfg(windows)]
impl Pdh {
    fn new() -> Option<Self> {
        let mut q = 0isize;
        if unsafe { ffi::PdhOpenQueryW(std::ptr::null(), 0, &mut q) } == 0 {
            Some(Pdh { query: q })
        } else {
            None
        }
    }

    fn add(&self, path: &str) -> Option<isize> {
        let mut c = 0isize;
        if unsafe { ffi::PdhAddEnglishCounterW(self.query, wide(path).as_ptr(), 0, &mut c) } == 0 {
            Some(c)
        } else {
            None
        }
    }

    fn collect(&self) -> bool {
        unsafe { ffi::PdhCollectQueryData(self.query) == 0 }
    }

    fn value(&self, h: Option<isize>) -> Option<f64> {
        let h = h?;
        let mut ty = 0u32;
        let mut v = ffi::PDH_FMT_COUNTERVALUE { status: 0, value: 0.0 };
        let r = unsafe { ffi::PdhGetFormattedCounterValue(h, 0x200, &mut ty, &mut v) };
        if r == 0 && v.status == 0 {
            Some(v.value)
        } else {
            None
        }
    }

    fn array(&self, h: Option<isize>) -> Vec<(String, f64)> {
        let Some(h) = h else { return Vec::new() };
        unsafe {
            let mut size = 0u32;
            let mut count = 0u32;
            let r = ffi::PdhGetFormattedCounterArrayW(h, 0x200, &mut size, &mut count, std::ptr::null_mut());
            if r != 0x8000_07D2u32 as i32 || size == 0 {
                return Vec::new();
            }
            let mut buf = vec![0u64; (size as usize + 7) / 8];
            let r = ffi::PdhGetFormattedCounterArrayW(h, 0x200, &mut size, &mut count, buf.as_mut_ptr() as *mut u8);
            if r != 0 {
                return Vec::new();
            }
            let items = std::slice::from_raw_parts(buf.as_ptr() as *const ffi::PDH_FMT_COUNTERVALUE_ITEM_W, count as usize);
            let mut out = Vec::with_capacity(items.len());
            for it in items {
                if it.value.status != 0 && it.value.status != 1 {
                    continue;
                }
                let mut len = 0usize;
                while *it.name.add(len) != 0 {
                    len += 1;
                }
                let name = String::from_utf16_lossy(std::slice::from_raw_parts(it.name, len));
                out.push((name, it.value.value));
            }
            out
        }
    }
}

#[cfg(windows)]
impl Drop for Pdh {
    fn drop(&mut self) {
        unsafe {
            ffi::PdhCloseQuery(self.query);
        }
    }
}

/// Splits a GPU Engine instance such as `pid_1_luid_0x00000000_0x00014F8C_phys_0_eng_0_engtype_3D` into (luid, engine type).
pub fn parse_gpu_engine_instance(name: &str) -> Option<(String, String)> {
    let lower = name.to_lowercase();
    let l = lower.find("luid_")? + 5;
    let p = lower[l..].find("_phys_")? + l;
    let luid = lower[l..p].to_string();
    let t = lower.find("_engtype_")? + 9;
    let ty = name[t..].to_string();
    Some((luid, ty))
}

fn parse_gpu_adapter_instance(name: &str) -> Option<String> {
    let lower = name.to_lowercase();
    let l = lower.find("luid_")? + 5;
    let p = lower[l..].find("_phys_")? + l;
    Some(lower[l..p].to_string())
}

/// Per adapter: utilization is the busiest engine type, where each type sums its engines (Task Manager semantics).
fn aggregate_gpu_engines(instances: &[(String, f64)]) -> HashMap<String, Vec<EngineUtil>> {
    let mut sums: HashMap<(String, String), f64> = HashMap::new();
    for (name, v) in instances {
        if let Some((luid, ty)) = parse_gpu_engine_instance(name) {
            *sums.entry((luid, ty)).or_insert(0.0) += *v;
        }
    }
    let mut out: HashMap<String, Vec<EngineUtil>> = HashMap::new();
    for ((luid, ty), v) in sums {
        if ty.is_empty() {
            continue;
        }
        out.entry(luid).or_default().push(EngineUtil { name: ty, pct: v.clamp(0.0, 100.0) as f32 });
    }
    for engines in out.values_mut() {
        engines.sort_by(|a, b| b.pct.partial_cmp(&a.pct).unwrap_or(std::cmp::Ordering::Equal).then(a.name.cmp(&b.name)));
    }
    out
}

fn parse_disk_instance(name: &str) -> Option<(String, Vec<String>)> {
    let mut parts = name.split_whitespace();
    let id = parts.next()?;
    if id.eq_ignore_ascii_case("_total") || id.parse::<u32>().is_err() {
        return None;
    }
    Some((id.to_string(), parts.map(|p| p.to_uppercase()).collect()))
}

#[cfg(windows)]
fn query_wlan() -> Vec<WlanInfo> {
    let mut result = Vec::new();
    unsafe {
        let mut negotiated = 0u32;
        let mut handle = 0isize;
        if ffi::WlanOpenHandle(2, std::ptr::null_mut(), &mut negotiated, &mut handle) != 0 {
            return result;
        }
        let mut list: *mut u8 = std::ptr::null_mut();
        if ffi::WlanEnumInterfaces(handle, std::ptr::null_mut(), &mut list) == 0 && !list.is_null() {
            let count = std::ptr::read_unaligned(list as *const u32) as usize;
            for i in 0..count {
                let item = list.add(8 + i * 532);
                let state = std::ptr::read_unaligned(item.add(528) as *const u32);
                let mut info = WlanInfo { connected: state == 1, ..Default::default() };
                if info.connected {
                    let mut size = 0u32;
                    let mut data: *mut u8 = std::ptr::null_mut();
                    let mut ty = 0u32;
                    if ffi::WlanQueryInterface(handle, item, 7, std::ptr::null_mut(), &mut size, &mut data, &mut ty) == 0 && !data.is_null() && size >= 588 {
                        let ssid_len = (std::ptr::read_unaligned(data.add(520) as *const u32) as usize).min(32);
                        let ssid = std::slice::from_raw_parts(data.add(524), ssid_len);
                        info.ssid = String::from_utf8_lossy(ssid).to_string();
                        info.signal_pct = std::ptr::read_unaligned(data.add(576) as *const u32);
                    }
                    if !data.is_null() {
                        ffi::WlanFreeMemory(data as *mut _);
                    }
                }
                result.push(info);
            }
            ffi::WlanFreeMemory(list as *mut _);
        }
        ffi::WlanCloseHandle(handle, std::ptr::null_mut());
    }
    result
}

/// Starts the 1 Hz sampler. It runs with no client connected too, or the history would have holes.
pub fn start_sampler(
    store: Arc<DetailsStore>,
    gpu_metrics: Arc<RwLock<(f32, u64)>>,
    per_iface: Arc<RwLock<(Instant, HashMap<String, (u64, u64)>, HashMap<String, (u64, u64)>)>>,
) {
    #[cfg(windows)]
    {
        std::thread::Builder::new()
            .name("tb-details".into())
            .spawn(move || {
                let Some(pdh) = Pdh::new() else { return };
                let c_freq = pdh.add("\\Processor Information(_Total)\\Actual Frequency");
                let c_util = pdh.add("\\Processor Information(_Total)\\% Processor Utility");
                let c_std_n = pdh.add("\\Memory\\Standby Cache Normal Priority Bytes");
                let c_std_r = pdh.add("\\Memory\\Standby Cache Reserve Bytes");
                let c_std_c = pdh.add("\\Memory\\Standby Cache Core Bytes");
                let c_mod = pdh.add("\\Memory\\Modified Page List Bytes");
                let c_free = pdh.add("\\Memory\\Free & Zero Page List Bytes");
                let c_paged = pdh.add("\\Memory\\Pool Paged Bytes");
                let c_nonp = pdh.add("\\Memory\\Pool Nonpaged Bytes");
                let c_idle = pdh.add("\\PhysicalDisk(*)\\% Idle Time");
                let c_resp = pdh.add("\\PhysicalDisk(*)\\Avg. Disk sec/Transfer");
                let c_dr = pdh.add("\\PhysicalDisk(*)\\Disk Read Bytes/sec");
                let c_dw = pdh.add("\\PhysicalDisk(*)\\Disk Write Bytes/sec");
                let c_geng = pdh.add("\\GPU Engine(*)\\Utilization Percentage");
                let c_gded = pdh.add("\\GPU Adapter Memory(*)\\Dedicated Usage");
                let c_gsh = pdh.add("\\GPU Adapter Memory(*)\\Shared Usage");
                pdh.collect();
                let mut tick = 0u64;
                let mut last_gpus: Vec<GpuDyn> = Vec::new();

                loop {
                    std::thread::sleep(Duration::from_millis(1000));
                    if !pdh.collect() {
                        continue;
                    }
                    let mut d = DynamicDetails::default();
                    d.speed_mhz = pdh.value(c_freq).unwrap_or(0.0);
                    d.utility_pct = pdh.value(c_util).unwrap_or(0.0).max(0.0);

                    unsafe {
                        let mut info = std::mem::zeroed::<ffi::PERFORMANCE_INFORMATION>();
                        info.cb = std::mem::size_of::<ffi::PERFORMANCE_INFORMATION>() as u32;
                        if ffi::K32GetPerformanceInfo(&mut info, info.cb) != 0 {
                            let ps = info.PageSize as u64;
                            d.processes = info.ProcessCount;
                            d.threads = info.ThreadCount;
                            d.handles = info.HandleCount;
                            d.physical_total = info.PhysicalTotal as u64 * ps;
                            d.physical_available = info.PhysicalAvailable as u64 * ps;
                            d.memory.insert("committed", info.CommitTotal as u64 * ps);
                            d.memory.insert("commit_limit", info.CommitLimit as u64 * ps);
                        }
                    }
                    let g = |h| pdh.value(h).unwrap_or(0.0).max(0.0) as u64;
                    d.memory.insert("standby", g(c_std_n) + g(c_std_r) + g(c_std_c));
                    d.memory.insert("modified", g(c_mod));
                    d.memory.insert("free", g(c_free));
                    d.memory.insert("paged_pool", g(c_paged));
                    d.memory.insert("nonpaged_pool", g(c_nonp));

                    let idle = pdh.array(c_idle);
                    let resp: HashMap<String, f64> = pdh.array(c_resp).into_iter().collect();
                    let rd: HashMap<String, f64> = pdh.array(c_dr).into_iter().collect();
                    let wr: HashMap<String, f64> = pdh.array(c_dw).into_iter().collect();
                    for (name, idle_pct) in idle {
                        if let Some((id, letters)) = parse_disk_instance(&name) {
                            d.disks.push(DiskDyn {
                                id,
                                letters,
                                active_pct: (100.0 - idle_pct).clamp(0.0, 100.0) as f32,
                                resp_ms: (resp.get(&name).copied().unwrap_or(0.0) * 1000.0).max(0.0) as f32,
                                read_bps: rd.get(&name).copied().unwrap_or(0.0).max(0.0) as u64,
                                write_bps: wr.get(&name).copied().unwrap_or(0.0).max(0.0) as u64,
                            });
                        }
                    }
                    d.disks.sort_by_key(|x| x.id.parse::<u32>().unwrap_or(u32::MAX));

                    // The GPU Engine wildcard has hundreds of instances; sample it every other second
                    tick += 1;
                    if tick % 2 == 1 {
                        let engines = aggregate_gpu_engines(&pdh.array(c_geng));
                        let mut dedicated: HashMap<String, u64> = HashMap::new();
                        let mut shared: HashMap<String, u64> = HashMap::new();
                        for (n, v) in pdh.array(c_gded) {
                            if let Some(l) = parse_gpu_adapter_instance(&n) {
                                dedicated.insert(l, v.max(0.0) as u64);
                            }
                        }
                        for (n, v) in pdh.array(c_gsh) {
                            if let Some(l) = parse_gpu_adapter_instance(&n) {
                                shared.insert(l, v.max(0.0) as u64);
                            }
                        }
                        let mut luids: Vec<String> = dedicated.keys().chain(shared.keys()).chain(engines.keys()).cloned().collect();
                        luids.sort();
                        luids.dedup();
                        for luid in luids {
                            let eng = engines.get(&luid).cloned().unwrap_or_default();
                            d.gpus.push(GpuDyn {
                                util: eng.iter().map(|e| e.pct).fold(0.0, f32::max),
                                engines: eng,
                                dedicated: dedicated.get(&luid).copied().unwrap_or(0),
                                shared: shared.get(&luid).copied().unwrap_or(0),
                                luid,
                            });
                        }
                        last_gpus = d.gpus.clone();
                    } else {
                        d.gpus = last_gpus.clone();
                    }

                    if let Some(primary) = d.gpus.iter().max_by_key(|g| g.dedicated + g.shared) {
                        *gpu_metrics.write() = (primary.util, primary.dedicated + primary.shared);
                    }

                    store.record(DevicePoint {
                        t: chrono::Utc::now().timestamp_millis(),
                        disks: d.disks.iter().map(|x| (x.id.clone(), x.active_pct)).collect(),
                        nets: per_iface
                            .read()
                            .2
                            .iter()
                            .filter(|(name, _)| !is_filter_interface(name))
                            .map(|(name, &(rx, tx))| (name.clone(), tx, rx))
                            .collect(),
                        gpus: d.gpus.iter().map(|g| (g.luid.clone(), g.util)).collect(),
                    });
                    *store.wlan.write() = query_wlan();
                    *store.dynamic.write() = d;
                }
            })
            .ok();
    }
    #[cfg(not(windows))]
    {
        let _ = (store, gpu_metrics, per_iface);
    }
}

fn memory_type_name(code: u32) -> &'static str {
    match code {
        20 => "DDR",
        21 => "DDR2",
        24 => "DDR3",
        26 => "DDR4",
        27 => "LPDDR",
        28 => "LPDDR2",
        29 => "LPDDR3",
        30 => "LPDDR4",
        34 => "DDR5",
        35 => "LPDDR5",
        _ => "Unknown",
    }
}

fn form_factor_name(code: u32, locator: &str) -> String {
    if locator.to_lowercase().contains("onboard") {
        return "On-board (soldered)".to_string();
    }
    match code {
        8 => "DIMM",
        12 => "SODIMM",
        21 => "BGA",
        _ => "Unknown",
    }
    .to_string()
}

fn disk_media_label(media: &str, bus: &str) -> String {
    let m = if media.eq_ignore_ascii_case("Unspecified") || media.is_empty() { "" } else { media };
    match (m.is_empty(), bus.is_empty()) {
        (true, true) => String::new(),
        (false, true) => m.to_string(),
        (true, false) => bus.to_string(),
        (false, false) => format!("{} ({})", m, bus),
    }
}

impl DetailsStore {
    /// Name-based classification, refined by the driver description once known (e.g. a virtual adapter named "Ethernet 5").
    pub fn classify(&self, name: &str) -> &'static str {
        let kind = classify_interface(name);
        if kind == "ethernet" {
            if let Some(desc) = self.nic_desc.read().get(&name.to_lowercase()) {
                let by_desc = classify_interface(desc);
                if by_desc == "virtual" || by_desc == "wifi" {
                    return by_desc;
                }
            }
        }
        kind
    }

    pub fn primary_gpu_name(&self) -> Option<String> {
        self.static_info.read().as_ref().and_then(|s| s.gpus.first()).map(|g| g.name.clone()).filter(|n| !n.is_empty())
    }
}

impl TelemetryEngine {
    pub fn get_system_details(&self) -> SystemDetails {
        let store = self.details.clone();
        store.ensure_static_loading();
        let st_opt = store.static_info.read().clone();
        let static_ready = st_opt.is_some();
        let st = st_opt.unwrap_or_default();
        let dynamic = store.dynamic.read().clone();

        #[cfg(windows)]
        let (cpu_name, base_mhz, uptime_secs) = {
            let (n, m) = cpu_registry_info();
            (n, m, unsafe { ffi::GetTickCount64() } / 1000)
        };
        #[cfg(not(windows))]
        let (cpu_name, base_mhz, uptime_secs) = (String::new(), 0.0, sysinfo::System::uptime());

        let (logical, physical, brand) = {
            let sys = self.sys.read();
            (
                sys.cpus().len() as u32,
                sys.physical_core_count().unwrap_or(0) as u32,
                sys.cpus().first().map(|c| c.brand().to_string()).unwrap_or_default(),
            )
        };

        let cpu = CpuDetails {
            name: if cpu_name.is_empty() { brand } else { cpu_name },
            utilization_pct: (*self.pdh_os_cpu.read()).map(|c| c.0).unwrap_or(0.0),
            utility_pct: dynamic.utility_pct as f32,
            speed_mhz: dynamic.speed_mhz,
            base_speed_mhz: base_mhz,
            sockets: st.sockets.max(1),
            cores: if st.cores > 0 { st.cores } else { physical },
            logical_processors: if st.logical > 0 { st.logical } else { logical },
            virtualization: st.virtualization,
            l1_cache_kb: st.l1_kb,
            l2_cache_kb: st.l2_kb,
            l3_cache_kb: st.l3_kb,
            processes: dynamic.processes,
            threads: dynamic.threads,
            handles: dynamic.handles,
            uptime_secs,
        };

        #[cfg(not(windows))]
        let dynamic = {
            let mut dynamic = dynamic;
            let sys = self.sys.read();
            (dynamic.physical_total, dynamic.physical_available) = (sys.total_memory(), sys.available_memory());
            dynamic
        };

        let installed: u64 = st.mem_modules.iter().map(|m| m.capacity).sum();
        let first_mod = st.mem_modules.first().cloned().unwrap_or_default();
        let m = |k: &str| dynamic.memory.get(k).copied().unwrap_or(0);
        let total = if dynamic.physical_total > 0 { dynamic.physical_total } else { st.visible_memory_bytes };
        let memory = MemoryDetails {
            total_bytes: total,
            in_use_bytes: total.saturating_sub(dynamic.physical_available),
            available_bytes: dynamic.physical_available,
            committed_bytes: m("committed"),
            commit_limit_bytes: m("commit_limit"),
            cached_bytes: m("standby") + m("modified"),
            paged_pool_bytes: m("paged_pool"),
            nonpaged_pool_bytes: m("nonpaged_pool"),
            standby_bytes: m("standby"),
            modified_bytes: m("modified"),
            free_bytes: m("free"),
            hardware_reserved_bytes: installed.saturating_sub(st.visible_memory_bytes),
            speed_mhz: first_mod.speed,
            slots_used: st.mem_modules.len() as u32,
            slots_total: st.mem_slots_total,
            form_factor: form_factor_name(first_mod.form_factor, &first_mod.locator),
            memory_type: memory_type_name(first_mod.mem_type).to_string(),
        };

        let page_letters: Vec<String> = st.pagefiles.iter().map(|p| p.to_uppercase()).collect();
        let sys_drive = st.system_drive.to_uppercase();
        let disks: Vec<DiskDetails> = dynamic
            .disks
            .iter()
            .map(|dd| {
                let sd = st.disks.iter().find(|s| s.id == dd.id);
                let formatted: u64 = st
                    .logical_disks
                    .iter()
                    .filter(|l| dd.letters.iter().any(|x| x.eq_ignore_ascii_case(&l.letter)))
                    .map(|l| l.size)
                    .sum();
                let letters_label = if dd.letters.is_empty() { String::new() } else { format!(" ({})", dd.letters.join(" ")) };
                DiskDetails {
                    id: dd.id.clone(),
                    label: format!("Disk {}{}", dd.id, letters_label),
                    model: sd.map(|s| s.name.clone()).unwrap_or_default(),
                    media_type: sd
                        .map(|s| disk_media_label(&s.media_type, &s.bus_type))
                        .unwrap_or_else(|| if static_ready && !dd.letters.is_empty() { "Removable".to_string() } else { String::new() }),
                    bus_type: sd.map(|s| s.bus_type.clone()).unwrap_or_default(),
                    drive_letters: dd.letters.clone(),
                    capacity_bytes: sd.map(|s| s.size).unwrap_or(formatted),
                    formatted_bytes: formatted,
                    is_system_disk: dd.letters.iter().any(|x| x.eq_ignore_ascii_case(&sys_drive)),
                    has_page_file: dd.letters.iter().any(|x| page_letters.contains(&x.to_uppercase())),
                    active_time_pct: dd.active_pct,
                    avg_response_ms: dd.resp_ms,
                    read_bytes_sec: dd.read_bps,
                    write_bytes_sec: dd.write_bps,
                }
            })
            .collect();

        let wlan = store.wlan.read().clone();
        let mut wifi_used = false;
        let mut networks = Vec::new();
        {
            let nets = self.networks.read();
            let per = self.per_iface_metrics.read();
            for (name, data) in nets.iter().filter(|(n, _)| !is_filter_interface(n)) {
                let nic = st.adapters.iter().find(|a| a.name.eq_ignore_ascii_case(name));
                let kind = store.classify(name);
                if kind == "loopback" {
                    continue;
                }
                let mut ipv4 = Vec::new();
                let mut ipv6 = Vec::new();
                for ip in data.ip_networks() {
                    match ip.addr {
                        std::net::IpAddr::V4(a) => ipv4.push(a.to_string()),
                        std::net::IpAddr::V6(a) => ipv6.push(a.to_string()),
                    }
                }
                let (mut ssid, mut signal) = (None, None);
                if kind == "wifi" && !wifi_used {
                    if let Some(w) = wlan.iter().find(|w| w.connected) {
                        ssid = Some(w.ssid.clone());
                        signal = Some(w.signal_pct);
                        wifi_used = true;
                    }
                }
                let (rx, tx) = per.2.get(name).copied().unwrap_or((0, 0));
                networks.push(NetworkDetails {
                    name: name.clone(),
                    description: nic.map(|n| n.description.clone()).unwrap_or_default(),
                    adapter_type: kind.to_string(),
                    connected: nic.map(|n| n.status.eq_ignore_ascii_case("Up")).unwrap_or(!ipv4.is_empty()),
                    link_speed_bps: nic.map(|n| n.speed_bps).unwrap_or(0),
                    ipv4,
                    ipv6,
                    mac_address: data.mac_address().to_string(),
                    ssid,
                    signal_pct: signal,
                    send_bytes_sec: tx,
                    recv_bytes_sec: rx,
                    total_sent_bytes: data.total_transmitted(),
                    total_received_bytes: data.total_received(),
                })
            }
        }
        networks.sort_by(|a, b| a.name.cmp(&b.name));

        // Dynamic adapters sorted by LUID are paired with the driver list; the busiest ones are the physical GPUs
        // (the Microsoft Basic Render Driver adapter has no meaningful memory usage).
        let mut gpu_dyn = dynamic.gpus.clone();
        let want = st.gpus.len().max(1);
        gpu_dyn.sort_by(|a, b| (b.dedicated + b.shared).cmp(&(a.dedicated + a.shared)));
        gpu_dyn.truncate(want);
        gpu_dyn.sort_by(|a, b| a.luid.cmp(&b.luid));
        let shared_total = total / 2;
        let gpus: Vec<GpuDetails> = gpu_dyn
            .iter()
            .enumerate()
            .map(|(i, g)| {
                let s = st.gpus.get(i);
                GpuDetails {
                    id: g.luid.clone(),
                    name: s.map(|s| s.name.clone()).unwrap_or_else(|| self.gpu_name.clone()),
                    utilization_pct: g.util,
                    engines: g.engines.clone(),
                    dedicated_used_bytes: g.dedicated,
                    shared_used_bytes: g.shared,
                    dedicated_total_bytes: s.map(|s| s.dedicated_bytes).unwrap_or(0),
                    shared_total_bytes: shared_total,
                    driver_version: s.map(|s| s.driver_version.clone()).unwrap_or_default(),
                    driver_date: s.map(|s| s.driver_date.clone()).unwrap_or_default(),
                    physical_location: s.map(|s| s.location.clone()).unwrap_or_default(),
                }
            })
            .collect();

        SystemDetails { platform: std::env::consts::OS, static_ready, serial_ports: self.serial_ports(), cpu, memory, disks, networks, gpus }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_gpu_engine_instance_names() {
        let (luid, ty) = parse_gpu_engine_instance("pid_1234_luid_0x00000000_0x00014F8C_phys_0_eng_0_engtype_3D").unwrap();
        assert_eq!(luid, "0x00000000_0x00014f8c");
        assert_eq!(ty, "3D");
        let (_, ty) = parse_gpu_engine_instance("pid_9_luid_0x00000000_0x00014F8C_phys_0_eng_3_engtype_VideoDecode").unwrap();
        assert_eq!(ty, "VideoDecode");
        assert!(parse_gpu_engine_instance("garbage").is_none());
    }

    #[test]
    fn gpu_utilization_is_busiest_engine_type_with_engines_summed() {
        let inst = vec![
            ("pid_1_luid_0x0_0xA_phys_0_eng_0_engtype_3D".to_string(), 30.0),
            ("pid_2_luid_0x0_0xA_phys_0_eng_0_engtype_3D".to_string(), 25.0),
            ("pid_1_luid_0x0_0xA_phys_0_eng_1_engtype_Copy".to_string(), 10.0),
            ("pid_1_luid_0x0_0xB_phys_0_eng_0_engtype_3D".to_string(), 150.0),
        ];
        let agg = aggregate_gpu_engines(&inst);
        let a = &agg["0x0_0xa"];
        assert_eq!(a[0].name, "3D");
        assert!((a[0].pct - 55.0).abs() < 0.01);
        assert!((agg["0x0_0xb"][0].pct - 100.0).abs() < 0.01);
    }

    #[test]
    fn parses_physical_disk_instances() {
        assert_eq!(parse_disk_instance("0 c: d:"), Some(("0".to_string(), vec!["C:".to_string(), "D:".to_string()])));
        assert_eq!(parse_disk_instance("1 e:"), Some(("1".to_string(), vec!["E:".to_string()])));
        assert_eq!(parse_disk_instance("_Total"), None);
    }

    #[test]
    fn classifies_adapters_by_driver_description() {
        let store = DetailsStore::new();
        assert_eq!(store.classify("Ethernet 5"), "ethernet");
        store.nic_desc.write().insert("ethernet 5".into(), "Check Point Virtual Network Adapter For Endpoint VPN Client".into());
        store.nic_desc.write().insert("ethernet 4".into(), "Realtek USB FE Family Controller".into());
        assert_eq!(store.classify("Ethernet 5"), "virtual");
        assert_eq!(store.classify("Ethernet 4"), "ethernet");
        assert_eq!(store.classify("Wi-Fi"), "wifi");
    }

    #[test]
    fn memory_labels() {
        assert_eq!(memory_type_name(30), "LPDDR4");
        assert_eq!(memory_type_name(26), "DDR4");
        assert_eq!(form_factor_name(0, "Bottom-OnBoard 1-1"), "On-board (soldered)");
        assert_eq!(form_factor_name(12, "DIMM A"), "SODIMM");
    }

    #[cfg(windows)]
    #[test]
    fn live_pdh_arrays_and_wlan_do_not_crash() {
        let pdh = Pdh::new().unwrap();
        let c = pdh.add("\\PhysicalDisk(*)\\% Idle Time");
        pdh.collect();
        std::thread::sleep(Duration::from_millis(300));
        pdh.collect();
        let arr = pdh.array(c);
        assert!(!arr.is_empty(), "PhysicalDisk wildcard must return instances");
        let _ = query_wlan();
        let (name, mhz) = cpu_registry_info();
        assert!(!name.is_empty() && mhz > 100.0);
    }
}
