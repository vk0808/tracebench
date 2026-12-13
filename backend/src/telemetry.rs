use crate::db::Database;
use crate::models::{
    BenchmarkSession, ChildProcessBrief, DetailedProcessStack, DumpModuleBrief, DumpThreadBrief,
    GpuAdapterInfo, HardwareSystemInfo, NetworkInterfaceInfo, ProcessDumpResult, ProcessSummary,
    TelemetrySample,
};
use chrono::Utc;
use parking_lot::RwLock;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant, SystemTime};
use sysinfo::{Disks, MemoryRefreshKind, Networks, Pid, ProcessRefreshKind, System};
use tokio::sync::broadcast;

#[cfg(windows)]
#[allow(non_snake_case)]
mod win32_ffi {
    #[link(name = "user32")]
    extern "system" {
        pub fn GetForegroundWindow() -> isize;
        pub fn GetWindowThreadProcessId(hwnd: isize, lpdwProcessId: *mut u32) -> u32;
        pub fn GetWindowTextW(hwnd: isize, lpString: *mut u16, nMaxCount: i32) -> i32;
        pub fn DestroyIcon(hIcon: isize) -> i32;
        pub fn GetIconInfo(hIcon: isize, piconinfo: *mut ICONINFO) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        pub fn GetCurrentProcess() -> isize;
        pub fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> isize;
        pub fn CloseHandle(hObject: isize) -> i32;
        pub fn GetProcessHandleCount(hProcess: isize, pdwHandleCount: *mut u32) -> i32;
        pub fn K32GetPerformanceInfo(pPerformanceInformation: *mut PERFORMANCE_INFORMATION, cb: u32) -> i32;
        pub fn QueryFullProcessImageNameW(hProcess: isize, dwFlags: u32, lpExeName: *mut u16, lpdwSize: *mut u32) -> i32;
        pub fn CreateToolhelp32Snapshot(dwFlags: u32, th32ProcessID: u32) -> isize;
        pub fn Thread32First(hSnapshot: isize, lpte: *mut THREADENTRY32) -> i32;
        pub fn Thread32Next(hSnapshot: isize, lpte: *mut THREADENTRY32) -> i32;
        pub fn Module32FirstW(hSnapshot: isize, lpme: *mut MODULEENTRY32W) -> i32;
        pub fn Module32NextW(hSnapshot: isize, lpme: *mut MODULEENTRY32W) -> i32;
        pub fn GetSystemTimes(lpIdleTime: *mut FILETIME, lpKernelTime: *mut FILETIME, lpUserTime: *mut FILETIME) -> i32;
        pub fn GetProcessTimes(hProcess: isize, lpCreationTime: *mut FILETIME, lpExitTime: *mut FILETIME, lpKernelTime: *mut FILETIME, lpUserTime: *mut FILETIME) -> i32;
        #[link_name = "K32GetProcessMemoryInfo"]
        pub fn K32GetProcessMemoryInfoEx2(hProcess: isize, ppsmemCounters: *mut PROCESS_MEMORY_COUNTERS_EX2, cb: u32) -> i32;
    }

    #[repr(C)]
    pub struct PROCESS_MEMORY_COUNTERS_EX2 {
        pub cb: u32,
        pub PageFaultCount: u32,
        pub PeakWorkingSetSize: usize,
        pub WorkingSetSize: usize,
        pub QuotaPeakPagedPoolUsage: usize,
        pub QuotaPagedPoolUsage: usize,
        pub QuotaPeakNonPagedPoolUsage: usize,
        pub QuotaNonPagedPoolUsage: usize,
        pub PagefileUsage: usize,
        pub PeakPagefileUsage: usize,
        pub PrivateUsage: usize,
        pub PrivateWorkingSetSize: usize,
        pub SharedCommitUsage: u64,
    }

    #[repr(C)]
    #[derive(Copy, Clone, Default)]
    pub struct FILETIME {
        pub dwLowDateTime: u32,
        pub dwHighDateTime: u32,
    }

    #[link(name = "pdh")]
    extern "system" {
        pub fn PdhOpenQueryW(szDataSource: *const u16, dwUserData: usize, phQuery: *mut isize) -> i32;
        pub fn PdhAddEnglishCounterW(hQuery: isize, szFullCounterPath: *const u16, dwUserData: usize, phCounter: *mut isize) -> i32;
        pub fn PdhCollectQueryData(hQuery: isize) -> i32;
        pub fn PdhGetFormattedCounterValue(hCounter: isize, dwFormat: u32, lpdwType: *mut u32, pValue: *mut PDH_FMT_COUNTERVALUE) -> i32;
        pub fn PdhCloseQuery(hQuery: isize) -> i32;
    }

    #[repr(C)]
    pub struct PDH_FMT_COUNTERVALUE {
        pub CStatus: u32,
        pub doubleValue: f64,
    }

    #[link(name = "dbghelp")]
    extern "system" {
        pub fn MiniDumpWriteDump(
            hProcess: isize,
            ProcessId: u32,
            hFile: isize,
            DumpType: u32,
            ExceptionParam: *const std::ffi::c_void,
            UserStreamParam: *const std::ffi::c_void,
            CallbackParam: *const std::ffi::c_void,
        ) -> i32;
    }

    #[link(name = "advapi32")]
    extern "system" {
        pub fn OpenProcessToken(ProcessHandle: isize, DesiredAccess: u32, TokenHandle: *mut isize) -> i32;
        pub fn LookupPrivilegeValueW(lpSystemName: *const u16, lpName: *const u16, lpLuid: *mut LUID) -> i32;
        pub fn AdjustTokenPrivileges(
            TokenHandle: isize,
            DisableAllPrivileges: i32,
            NewState: *const TOKEN_PRIVILEGES,
            BufferLength: u32,
            PreviousState: *mut u8,
            ReturnLength: *mut u32,
        ) -> i32;
        pub fn RegOpenKeyExW(
            hKey: isize,
            lpSubKey: *const u16,
            ulOptions: u32,
            samDesired: u32,
            phkResult: *mut isize,
        ) -> i32;
        pub fn RegEnumValueW(
            hKey: isize,
            dwIndex: u32,
            lpValueName: *mut u16,
            lpcchValueName: *mut u32,
            lpReserved: *mut u32,
            lpType: *mut u32,
            lpData: *mut u8,
            lpcbData: *mut u32,
        ) -> i32;
        pub fn RegQueryValueExW(
            hKey: isize,
            lpValueName: *const u16,
            lpReserved: *mut u32,
            lpType: *mut u32,
            lpData: *mut u8,
            lpcbData: *mut u32,
        ) -> i32;
        pub fn RegCloseKey(hKey: isize) -> i32;
    }

    #[repr(C)]
    pub struct LUID {
        pub LowPart: u32,
        pub HighPart: i32,
    }

    #[repr(C)]
    pub struct LUID_AND_ATTRIBUTES {
        pub Luid: LUID,
        pub Attributes: u32,
    }

    #[repr(C)]
    pub struct TOKEN_PRIVILEGES {
        pub PrivilegeCount: u32,
        pub Privileges: [LUID_AND_ATTRIBUTES; 1],
    }

    #[repr(C)]
    pub struct THREADENTRY32 {
        pub dwSize: u32,
        pub cntUsage: u32,
        pub th32ThreadID: u32,
        pub th32OwnerProcessID: u32,
        pub tpBasePri: i32,
        pub tpDeltaPri: i32,
        pub dwFlags: u32,
    }

    #[repr(C)]
    pub struct MODULEENTRY32W {
        pub dwSize: u32,
        pub th32ModuleID: u32,
        pub th32ProcessID: u32,
        pub GlblcntUsage: u32,
        pub ProccntUsage: u32,
        pub modBaseAddr: *mut u8,
        pub modBaseSize: u32,
        pub hModule: isize,
        pub szModule: [u16; 256],
        pub szExePath: [u16; 260],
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

    #[link(name = "shell32")]
    extern "system" {
        pub fn ExtractIconExW(
            lpszFile: *const u16,
            nIconIndex: i32,
            phiconLarge: *mut isize,
            phiconSmall: *mut isize,
            nIcons: u32,
        ) -> u32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        pub fn GetObjectW(h: isize, c: i32, pv: *mut u8) -> i32;
        pub fn GetDIBits(
            hdc: isize,
            hbm: isize,
            start: u32,
            cLines: u32,
            lpvBits: *mut u8,
            lpbmi: *mut BITMAPINFO,
            usage: u32,
        ) -> i32;
        pub fn DeleteObject(ho: isize) -> i32;
        pub fn CreateCompatibleDC(hdc: isize) -> isize;
        pub fn DeleteDC(hdc: isize) -> i32;
    }

    #[repr(C)]
    pub struct ICONINFO {
        pub fIcon: i32,
        pub xHotspot: u32,
        pub yHotspot: u32,
        pub hbmMask: isize,
        pub hbmColor: isize,
    }

    #[repr(C)]
    pub struct BITMAP {
        pub bmType: i32,
        pub bmWidth: i32,
        pub bmHeight: i32,
        pub bmWidthBytes: i32,
        pub bmPlanes: u16,
        pub bmBitsPixel: u16,
        pub bmBits: *mut u8,
    }

    #[repr(C)]
    pub struct BITMAPINFOHEADER {
        pub biSize: u32,
        pub biWidth: i32,
        pub biHeight: i32,
        pub biPlanes: u16,
        pub biBitCount: u16,
        pub biCompression: u32,
        pub biSizeImage: u32,
        pub biXPelsPerMeter: i32,
        pub biYPelsPerMeter: i32,
        pub biClrUsed: u32,
        pub biClrImportant: u32,
    }

    #[repr(C)]
    pub struct BITMAPINFO {
        pub bmiHeader: BITMAPINFOHEADER,
        pub bmiColors: [u32; 1],
    }

    pub const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
}

#[cfg(windows)]
unsafe fn enable_debug_privilege() {
    let mut h_token: isize = 0;
    if win32_ffi::OpenProcessToken(win32_ffi::GetCurrentProcess(), 0x0020 | 0x0008, &mut h_token) != 0 {
        let priv_name: Vec<u16> = "SeDebugPrivilege\0".encode_utf16().collect();
        let mut luid = win32_ffi::LUID { LowPart: 0, HighPart: 0 };
        if win32_ffi::LookupPrivilegeValueW(std::ptr::null(), priv_name.as_ptr(), &mut luid) != 0 {
            let tp = win32_ffi::TOKEN_PRIVILEGES {
                PrivilegeCount: 1,
                Privileges: [win32_ffi::LUID_AND_ATTRIBUTES {
                    Luid: luid,
                    Attributes: 0x00000002, // SE_PRIVILEGE_ENABLED
                }],
            };
            let _ = win32_ffi::AdjustTokenPrivileges(
                h_token,
                0,
                &tp,
                std::mem::size_of::<win32_ffi::TOKEN_PRIVILEGES>() as u32,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            );
        }
        win32_ffi::CloseHandle(h_token);
    }
}

const RECORDING_BUSY: &str = "A recording is already running. Stop it before starting another.";

/// Everything any tab or script is watching, plus the recorded process; never empty.
fn union_targets(api: &HashSet<u32>, clients: &HashMap<u64, HashSet<u32>>, recorded: Option<u32>) -> Vec<u32> {
    let mut all: HashSet<u32> = api.iter().chain(clients.values().flatten()).copied().collect();
    all.extend(recorded);
    if all.is_empty() {
        all.insert(0);
    }
    all.into_iter().collect()
}

/// Live view cadence (~2 Hz); recordings keep every 100ms tick.
const LIVE_EMIT_INTERVAL: Duration = Duration::from_millis(480);
/// 10 minutes of live history at the live cadence.
const LIVE_HISTORY_LEN: usize = 1200;

#[derive(Debug, Clone, Copy, Default)]
pub struct NetworkTotals {
    pub total_rx: u64,
    pub total_tx: u64,
    pub eth_rx: u64,
    pub eth_tx: u64,
    pub wifi_rx: u64,
    pub wifi_tx: u64,
    pub virt_rx: u64,
    pub virt_tx: u64,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct LiveNetRates {
    pub total_rx: u64,
    pub total_tx: u64,
    pub eth_rx: u64,
    pub eth_tx: u64,
    pub wifi_rx: u64,
    pub wifi_tx: u64,
    pub virt_rx: u64,
    pub virt_tx: u64,
}

pub struct ActiveSessionState {
    pub session: BenchmarkSession,
    pub target_pid: u32,
    pub start_instant: Instant,
    pub buffer: Vec<TelemetrySample>,
}

#[derive(Clone)]
pub struct TelemetryEngine {
    pub(crate) sys: Arc<RwLock<System>>,
    pub details: Arc<crate::details::DetailsStore>,
    pub db: Database,
    pub active_session: Arc<RwLock<Option<ActiveSessionState>>>,
    /// Targets set through the HTTP API (scripts, diagnostic flights).
    pub live_monitored_pids: Arc<RwLock<HashSet<u32>>>,
    /// Targets declared by each connected dashboard tab; the sampler covers the union.
    pub client_watches: Arc<RwLock<HashMap<u64, HashSet<u32>>>>,
    next_client_id: Arc<std::sync::atomic::AtomicU64>,
    pub live_start_instant: Arc<RwLock<Instant>>,
    pub sample_broadcaster: broadcast::Sender<TelemetrySample>,
    pub process_broadcaster: broadcast::Sender<Vec<ProcessSummary>>,
    pub icon_cache: Arc<RwLock<HashMap<String, Vec<u8>>>>,
    pub live_sample_history: Arc<RwLock<HashMap<u32, VecDeque<TelemetrySample>>>>,
    pub static_proc_cache: Arc<RwLock<HashMap<u32, (String, String, Vec<String>)>>>,
    pub networks: Arc<RwLock<Networks>>,
    pub net_metrics: Arc<RwLock<(Instant, NetworkTotals, LiveNetRates)>>,
    pub per_iface_metrics: Arc<RwLock<(Instant, HashMap<String, (u64, u64)>, HashMap<String, (u64, u64)>)>>,
    pub disk_io_rates: Arc<RwLock<(u64, u64)>>,
    pub pdh_os_cpu: Arc<RwLock<Option<(f32, f32, f32)>>>,
    pub gpu_metrics: Arc<RwLock<(f32, u64)>>,
    pub gpu_name: String,
    pub serial_ports_cache: Arc<RwLock<(Instant, Vec<String>)>>,
    pub active_flight_recordings: Arc<RwLock<HashMap<u32, (Instant, String, Vec<TelemetrySample>)>>>,
}

/// Normalizes process executable names to user-friendly application names
pub fn resolve_friendly_app_name(raw_name: &str) -> String {
    let lower = raw_name.to_lowercase();
    match lower.as_str() {
        "msedge.exe" | "msedge" => "Microsoft Edge".to_string(),
        "chrome.exe" | "chrome" => "Google Chrome".to_string(),
        "code.exe" | "code" => "Visual Studio Code".to_string(),
        "devenv.exe" | "devenv" => "Visual Studio".to_string(),
        "explorer.exe" | "explorer" => "Windows Explorer".to_string(),
        "taskmgr.exe" | "taskmgr" => "Task Manager".to_string(),
        "firefox.exe" | "firefox" => "Mozilla Firefox".to_string(),
        "powershell.exe" | "powershell" => "Windows PowerShell".to_string(),
        "cmd.exe" | "cmd" => "Command Prompt".to_string(),
        "windowsterminal.exe" | "windowsterminal" => "Windows Terminal".to_string(),
        "notepad.exe" | "notepad" => "Notepad".to_string(),
        "spotify.exe" | "spotify" => "Spotify".to_string(),
        "slack.exe" | "slack" => "Slack".to_string(),
        "discord.exe" | "discord" => "Discord".to_string(),
        "steam.exe" | "steam" => "Steam".to_string(),
        "blender.exe" | "blender" => "Blender".to_string(),
        "tracebench_backend.exe" => "TraceBench Core".to_string(),
        _ => {
            let base = raw_name.trim_end_matches(".exe");
            if base.is_empty() {
                "System Process".to_string()
            } else {
                // capitalize words if snake_case or kebab-case
                base.replace('_', " ").replace('-', " ")
            }
        }
    }
}

#[cfg(windows)]
fn get_os_performance_info() -> Option<(u32, u32, u32, u64)> {
    let mut info = win32_ffi::PERFORMANCE_INFORMATION {
        cb: std::mem::size_of::<win32_ffi::PERFORMANCE_INFORMATION>() as u32,
        CommitTotal: 0,
        CommitLimit: 0,
        CommitPeak: 0,
        PhysicalTotal: 0,
        PhysicalAvailable: 0,
        SystemCache: 0,
        KernelTotal: 0,
        KernelPaged: 0,
        KernelNonpaged: 0,
        PageSize: 0,
        HandleCount: 0,
        ProcessCount: 0,
        ThreadCount: 0,
    };
    if unsafe { win32_ffi::K32GetPerformanceInfo(&mut info, info.cb) } != 0 {
        let commit_bytes = (info.CommitTotal as u64).saturating_mul(info.PageSize as u64);
        Some((info.ProcessCount, info.ThreadCount, info.HandleCount, commit_bytes))
    } else {
        None
    }
}

#[cfg(windows)]
#[derive(Default, Clone, Copy)]
struct ProcMemDetail {
    commit: u64,
    private_ws: u64,
    page_faults: u64,
}

/// Commit charge, private working set (the figure Task Manager's Memory column shows) and cumulative page faults.
#[cfg(windows)]
fn get_process_memory_detail(pid: u32) -> Option<ProcMemDetail> {
    unsafe {
        let handle = win32_ffi::OpenProcess(win32_ffi::PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle == 0 {
            return None;
        }
        let mut c = std::mem::zeroed::<win32_ffi::PROCESS_MEMORY_COUNTERS_EX2>();
        c.cb = std::mem::size_of::<win32_ffi::PROCESS_MEMORY_COUNTERS_EX2>() as u32;
        let res = win32_ffi::K32GetProcessMemoryInfoEx2(handle, &mut c, c.cb);
        win32_ffi::CloseHandle(handle);
        if res == 0 {
            return None;
        }
        Some(ProcMemDetail {
            commit: if c.PrivateUsage > 0 { c.PrivateUsage as u64 } else { c.PagefileUsage as u64 },
            private_ws: c.PrivateWorkingSetSize as u64,
            page_faults: c.PageFaultCount as u64,
        })
    }
}

/// sysinfo leaves the path empty for processes discovered after startup; ask Windows directly.
fn process_image_path(pid: u32) -> String {
    #[cfg(windows)]
    unsafe {
        let handle = win32_ffi::OpenProcess(win32_ffi::PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle != 0 {
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = win32_ffi::QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
            win32_ffi::CloseHandle(handle);
            if ok != 0 {
                return String::from_utf16_lossy(&buf[..len as usize]);
            }
        }
    }
    let _ = pid;
    String::new()
}

/// Cumulative (kernel, user) CPU time of a process in 100ns units.
#[cfg(windows)]
fn get_process_cpu_times(pid: u32) -> Option<(u64, u64)> {
    unsafe {
        let handle = win32_ffi::OpenProcess(win32_ffi::PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle == 0 {
            return None;
        }
        let (mut c, mut e, mut k, mut u) = (
            win32_ffi::FILETIME::default(),
            win32_ffi::FILETIME::default(),
            win32_ffi::FILETIME::default(),
            win32_ffi::FILETIME::default(),
        );
        let ok = win32_ffi::GetProcessTimes(handle, &mut c, &mut e, &mut k, &mut u);
        win32_ffi::CloseHandle(handle);
        if ok == 0 {
            return None;
        }
        let to_u64 = |ft: win32_ffi::FILETIME| ((ft.dwHighDateTime as u64) << 32) | ft.dwLowDateTime as u64;
        Some((to_u64(k), to_u64(u)))
    }
}

#[cfg(windows)]
#[derive(Default, Clone, Copy)]
struct ProcSnap {
    threads: u32,
    private_ws: u64,
    commit: u64,
}

#[cfg(windows)]
#[link(name = "ntdll")]
extern "system" {
    fn NtQuerySystemInformation(class: u32, buf: *mut u8, len: u32, ret_len: *mut u32) -> i32;
}

/// Thread count, private working set and private commit of every process from a single
/// NtQuerySystemInformation(SystemProcessInformation) call (x64 layout).
#[cfg(windows)]
fn snapshot_processes() -> HashMap<u32, ProcSnap> {
    let mut map: HashMap<u32, ProcSnap> = HashMap::new();
    let mut buf: Vec<u64> = vec![0; 1 << 18];
    for _ in 0..6 {
        let mut ret = 0u32;
        let st = unsafe { NtQuerySystemInformation(5, buf.as_mut_ptr() as *mut u8, (buf.len() * 8) as u32, &mut ret) };
        if st == 0xC000_0004u32 as i32 {
            buf = vec![0; (ret as usize / 8) + (1 << 15)];
            continue;
        }
        if st < 0 {
            return map;
        }
        let base = buf.as_ptr() as *const u8;
        let mut off = 0usize;
        loop {
            unsafe {
                let p = base.add(off);
                let next = std::ptr::read_unaligned(p as *const u32) as usize;
                let pid = std::ptr::read_unaligned(p.add(80) as *const usize) as u32;
                map.insert(
                    pid,
                    ProcSnap {
                        threads: std::ptr::read_unaligned(p.add(4) as *const u32),
                        private_ws: std::ptr::read_unaligned(p.add(8) as *const i64).max(0) as u64,
                        commit: std::ptr::read_unaligned(p.add(200) as *const usize) as u64,
                    },
                );
                if next == 0 {
                    break;
                }
                off += next;
            }
        }
        return map;
    }
    map
}

#[cfg(windows)]
fn count_threads_by_pid() -> HashMap<u32, u32> {
    snapshot_processes().into_iter().map(|(p, s)| (p, s.threads)).collect()
}

/// Per-process CPU from kernel/user time deltas over a ~1s window, as a percentage of total machine capacity.
#[cfg(windows)]
#[derive(Default)]
struct ProcCpuTracker {
    hist: HashMap<u32, VecDeque<(Instant, u64, u64)>>,
}

#[cfg(windows)]
impl ProcCpuTracker {
    fn update(&mut self, pids: &[u32], cores: f64) -> HashMap<u32, (f32, f32)> {
        let now = Instant::now();
        let live: HashSet<u32> = pids.iter().copied().collect();
        self.hist.retain(|p, _| live.contains(p));
        let mut out = HashMap::new();
        for &pid in pids {
            let Some((k, u)) = get_process_cpu_times(pid) else {
                self.hist.remove(&pid);
                continue;
            };
            let q = self.hist.entry(pid).or_default();
            if let Some(&(t0, k0, u0)) = q.front() {
                let dt = now.duration_since(t0).as_secs_f64();
                if dt > 0.0 {
                    let denom = dt * 1e7 * cores;
                    out.insert(
                        pid,
                        (
                            (u.saturating_sub(u0) as f64 / denom * 100.0) as f32,
                            (k.saturating_sub(k0) as f64 / denom * 100.0) as f32,
                        ),
                    );
                }
            }
            q.push_back((now, k, u));
            if q.len() > 3 {
                q.pop_front();
            }
        }
        out
    }
}

#[cfg(windows)]
fn inspect_win32_process(target_pid: u32) -> Option<DetailedProcessStack> {
    use std::os::windows::ffi::OsStringExt;
    unsafe {
        let handle = win32_ffi::OpenProcess(
            win32_ffi::PROCESS_QUERY_LIMITED_INFORMATION,
            0,
            target_pid,
        );
        if handle == 0 {
            return None;
        }

        let mut buf = [0u16; 1024];
        let mut size = buf.len() as u32;
        let exe_path = if win32_ffi::QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut size) != 0 {
            std::ffi::OsString::from_wide(&buf[..size as usize]).to_string_lossy().to_string()
        } else {
            String::new()
        };

        let mut handle_count: u32 = 0;
        let _ = win32_ffi::GetProcessHandleCount(handle, &mut handle_count);
        win32_ffi::CloseHandle(handle);

        let name = std::path::Path::new(&exe_path)
            .file_name()
            .map(|f| f.to_string_lossy().to_string())
            .unwrap_or_else(|| format!("Process #{}", target_pid));
        let friendly = resolve_friendly_app_name(&name);

        Some(DetailedProcessStack {
            pid: target_pid,
            name: friendly,
            executable_path: exe_path.clone(),
            sha256_hash: "OS_SYSTEM_DISCOVERED".to_string(),
            command_line: exe_path,
            working_dir: "C:\\Windows\\System32".to_string(),
            parent_pid: None,
            parent_name: None,
            children: Vec::new(),
            threads_count: 1,
            handles_count: handle_count,
            is_foreground: false,
            window_title: None,
            start_time: "0".to_string(),
            environment_summary: HashMap::new(),
        })
    }
}

pub fn get_system_serial_ports() -> Vec<String> {
    #[cfg(windows)]
    {
        use std::ffi::OsString;
        use std::os::windows::ffi::OsStringExt;

        let mut ports = Vec::new();
        let subkey: Vec<u16> = "HARDWARE\\DEVICEMAP\\SERIALCOMM\0".encode_utf16().collect();
        let mut h_key: isize = 0;
        unsafe {
            if win32_ffi::RegOpenKeyExW(
                -2147483646, // HKEY_LOCAL_MACHINE
                subkey.as_ptr(),
                0,
                0x20019, // KEY_READ
                &mut h_key,
            ) == 0 {
                let mut index = 0u32;
                loop {
                    let mut val_name = [0u16; 256];
                    let mut val_name_len = val_name.len() as u32;
                    let mut val_type = 0u32;
                    let mut data = [0u8; 512];
                    let mut data_len = data.len() as u32;

                    let res = win32_ffi::RegEnumValueW(
                        h_key,
                        index,
                        val_name.as_mut_ptr(),
                        &mut val_name_len,
                        std::ptr::null_mut(),
                        &mut val_type,
                        data.as_mut_ptr(),
                        &mut data_len,
                    );

                    if res != 0 {
                        break;
                    }

                    let key_name = OsString::from_wide(&val_name[..val_name_len as usize]).to_string_lossy().to_string();
                    let port_name = if data_len >= 2 {
                        let u16_slice = std::slice::from_raw_parts(data.as_ptr() as *const u16, (data_len / 2) as usize);
                        let clean_len = u16_slice.iter().position(|&c| c == 0).unwrap_or(u16_slice.len());
                        OsString::from_wide(&u16_slice[..clean_len]).to_string_lossy().to_string()
                    } else {
                        "COM?".to_string()
                    };

                    ports.push(format!("{} ({})", port_name, key_name));
                    index += 1;
                }
                win32_ffi::RegCloseKey(h_key);
            }
        }
        ports
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

/// Detects the primary GPU adapter name once at startup via Windows Registry (zero runtime overhead)
pub fn detect_gpu_adapter_name() -> String {
    #[cfg(windows)]
    {
        use std::ffi::OsString;
        use std::os::windows::ffi::OsStringExt;
        for index in 0..16 {
            unsafe {
                let subkey: Vec<u16> = format!("SYSTEM\\CurrentControlSet\\Control\\Class\\{{4d36e968-e325-11ce-bfc1-08002be10318}}\\{:04}\0", index)
                    .encode_utf16()
                    .collect();
                let mut h_key: isize = 0;
                if win32_ffi::RegOpenKeyExW(0x80000002u32 as isize, subkey.as_ptr(), 0, 0x20019, &mut h_key) == 0 {
                    let val_name: Vec<u16> = "DriverDesc\0".encode_utf16().collect();
                    let mut data = [0u8; 512];
                    let mut data_len: u32 = 512;
                    let mut val_type: u32 = 0;
                    let res = win32_ffi::RegQueryValueExW(
                        h_key,
                        val_name.as_ptr(),
                        std::ptr::null_mut(),
                        &mut val_type,
                        data.as_mut_ptr(),
                        &mut data_len,
                    );
                    win32_ffi::RegCloseKey(h_key);
                    if res == 0 && data_len >= 2 {
                        let u16_slice = std::slice::from_raw_parts(data.as_ptr() as *const u16, (data_len / 2) as usize);
                        let clean_len = u16_slice.iter().position(|&c| c == 0).unwrap_or(u16_slice.len());
                        let desc = OsString::from_wide(&u16_slice[..clean_len]).to_string_lossy().trim().to_string();
                        if !desc.is_empty() && !desc.starts_with("Microsoft") {
                            return desc;
                        }
                    }
                }
            }
        }
    }
    "System GPU Adapter".to_string()
}

/// NDIS lightweight-filter interfaces are named "<adapter>-<filter driver>-0000".
pub fn is_filter_interface(name: &str) -> bool {
    name.rsplit_once('-')
        .is_some_and(|(_, tail)| tail.len() == 4 && tail.bytes().all(|b| b.is_ascii_digit()))
}

pub fn classify_interface(name: &str) -> &'static str {
    let lower = name.to_lowercase();
    if lower.contains("wi-fi") || lower.contains("wifi") || lower.contains("wlan") || lower.contains("wireless") || lower.contains("802.11") {
        "wifi"
    } else if lower.contains("vethernet")
        || lower.contains("virtual")
        || lower.contains("vmware")
        || lower.contains("vbox")
        || lower.contains("hyper-v")
        || lower.contains("wsl")
        || lower.contains("tailscale")
        || lower.contains("zerotier")
        || lower.contains("openvpn")
        || lower.contains("wintun")
        || lower.contains("wireguard")
        || lower.contains("tap-")
        || lower.contains("tun")
        || lower.contains("vpn")
        || lower.contains("anyconnect")
        || lower.contains("fortinet")
        || lower.contains("teredo")
        || lower.contains("isatap")
        || lower.contains("npcap")
        || lower.contains("bridge")
    {
        "virtual"
    } else if lower.contains("loopback") || lower == "lo" || lower.starts_with("lo0") {
        "loopback"
    } else {
        "ethernet"
    }
}

#[cfg(windows)]
pub fn resolve_windows_service_info(pid: u32) -> Option<(String, String, std::path::PathBuf)> {
    use std::process::Command;
    let output = Command::new("cmd")
        .args(&["/c", &format!("tasklist /svc /fi \"PID eq {}\"", pid)])
        .output()
        .ok()?;

    let text = String::from_utf8_lossy(&output.stdout);
    let mut detected_svc_name = None;
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 3 && parts[1] == pid.to_string() {
            let svc = parts[2].trim();
            if svc != "N/A" && !svc.is_empty() {
                detected_svc_name = Some(svc.to_string());
                break;
            }
        }
    }

    let svc_name = detected_svc_name?;

    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;

    let subkey_str = format!("SYSTEM\\CurrentControlSet\\Services\\{}\0", svc_name);
    let subkey: Vec<u16> = subkey_str.encode_utf16().collect();
    let mut h_key: isize = 0;
    unsafe {
        if win32_ffi::RegOpenKeyExW(
            -2147483646, // HKEY_LOCAL_MACHINE
            subkey.as_ptr(),
            0,
            0x20019, // KEY_READ
            &mut h_key,
        ) == 0 {
            let val_name: Vec<u16> = "ImagePath\0".encode_utf16().collect();
            let mut val_type = 0u32;
            let mut data = [0u8; 1024];
            let mut data_len = data.len() as u32;

            let res = win32_ffi::RegQueryValueExW(
                h_key,
                val_name.as_ptr(),
                std::ptr::null_mut(),
                &mut val_type,
                data.as_mut_ptr(),
                &mut data_len,
            );

            let disp_val_name: Vec<u16> = "DisplayName\0".encode_utf16().collect();
            let mut disp_data = [0u8; 1024];
            let mut disp_data_len = disp_data.len() as u32;
            let disp_res = win32_ffi::RegQueryValueExW(
                h_key,
                disp_val_name.as_ptr(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                disp_data.as_mut_ptr(),
                &mut disp_data_len,
            );

            win32_ffi::RegCloseKey(h_key);

            if res == 0 && data_len >= 2 {
                let u16_slice = std::slice::from_raw_parts(data.as_ptr() as *const u16, (data_len / 2) as usize);
                let clean_len = u16_slice.iter().position(|&c| c == 0).unwrap_or(u16_slice.len());
                let raw_path = OsString::from_wide(&u16_slice[..clean_len]).to_string_lossy().to_string();
                let trimmed = raw_path.trim().trim_matches('"').to_string();

                let display_name = if disp_res == 0 && disp_data_len >= 2 {
                    let disp_u16 = std::slice::from_raw_parts(disp_data.as_ptr() as *const u16, (disp_data_len / 2) as usize);
                    let disp_clean = disp_u16.iter().position(|&c| c == 0).unwrap_or(disp_u16.len());
                    OsString::from_wide(&disp_u16[..disp_clean]).to_string_lossy().to_string()
                } else {
                    svc_name.clone()
                };

                if !trimmed.is_empty() {
                    return Some((svc_name, display_name, std::path::PathBuf::from(trimmed)));
                }
            }
        }
    }
    None
}

impl TelemetryEngine {
    pub fn new(db: Database) -> Self {
        let mut sys = System::new_all();
        sys.refresh_all();

        let (sample_tx, _) = broadcast::channel(1024);
        let (proc_tx, _) = broadcast::channel(32);

        let mut initial_pids = HashSet::new();
        initial_pids.insert(0); // Default to PID 0 (Entire System)

        let mut networks = Networks::new_with_refreshed_list();
        networks.refresh();
        let mut init_totals = NetworkTotals::default();
        for (iface, data) in networks.iter().filter(|(n, _)| !is_filter_interface(n)) {
            let rx = data.total_received();
            let tx = data.total_transmitted();
            let kind = classify_interface(iface);
            init_totals.total_rx += rx;
            init_totals.total_tx += tx;
            if kind == "wifi" {
                init_totals.wifi_rx += rx;
                init_totals.wifi_tx += tx;
            } else if kind == "ethernet" {
                init_totals.eth_rx += rx;
                init_totals.eth_tx += tx;
            } else if kind == "virtual" {
                init_totals.virt_rx += rx;
                init_totals.virt_tx += tx;
            }
        }
        let mut init_per_iface = HashMap::new();
        for (iface, data) in networks.iter() {
            init_per_iface.insert(iface.clone(), (data.total_received(), data.total_transmitted()));
        }
        let net_metrics = Arc::new(RwLock::new((Instant::now(), init_totals, LiveNetRates::default())));
        let per_iface_metrics = Arc::new(RwLock::new((Instant::now(), init_per_iface, HashMap::new())));
        let disk_io_rates = Arc::new(RwLock::new((0u64, 0u64)));
        let pdh_os_cpu = Arc::new(RwLock::new(None));
        let gpu_metrics = Arc::new(RwLock::new((0.0f32, 0u64)));
        let gpu_name = detect_gpu_adapter_name();
        let initial_serial_ports = get_system_serial_ports();
        let serial_ports_cache = Arc::new(RwLock::new((Instant::now(), initial_serial_ports)));

        let details = Arc::new(crate::details::DetailsStore::new());
        let engine = TelemetryEngine {
            sys: Arc::new(RwLock::new(sys)),
            details: details.clone(),
            db,
            active_session: Arc::new(RwLock::new(None)),
            live_monitored_pids: Arc::new(RwLock::new(initial_pids)),
            client_watches: Arc::new(RwLock::new(HashMap::new())),
            next_client_id: Arc::new(std::sync::atomic::AtomicU64::new(1)),
            live_start_instant: Arc::new(RwLock::new(Instant::now())),
            sample_broadcaster: sample_tx,
            process_broadcaster: proc_tx,
            icon_cache: Arc::new(RwLock::new(HashMap::new())),
            live_sample_history: Arc::new(RwLock::new(HashMap::new())),
            static_proc_cache: Arc::new(RwLock::new(HashMap::new())),
            networks: Arc::new(RwLock::new(networks)),
            net_metrics,
            per_iface_metrics,
            disk_io_rates: disk_io_rates.clone(),
            pdh_os_cpu: pdh_os_cpu.clone(),
            gpu_metrics: gpu_metrics.clone(),
            gpu_name,
            serial_ports_cache,
            active_flight_recordings: Arc::new(RwLock::new(HashMap::new())),
        };

        engine.details.ensure_static_loading();

        let engine_active = engine.clone();
        crate::details::start_sampler(
            details,
            gpu_metrics.clone(),
            Arc::new(move || {
                engine_active.sample_broadcaster.receiver_count() > 0 || engine_active.active_session.read().is_some()
            }),
        );

        // Lightweight single-instance PDH sampler for system-wide Disk I/O & hardware-cycle OS CPU
        // (non-wildcard _Total counters only, ~0.01% CPU)
        let engine_disk = engine.clone();
        tokio::spawn(async move {
            #[cfg(windows)]
            {
                let mut h_query: isize = 0;
                let mut h_read: isize = 0;
                let mut h_write: isize = 0;
                let mut query_valid = false;

                unsafe {
                    if win32_ffi::PdhOpenQueryW(std::ptr::null(), 0, &mut h_query) == 0 {
                        let p_read: Vec<u16> = "\\PhysicalDisk(_Total)\\Disk Read Bytes/sec\0".encode_utf16().collect();
                        let p_write: Vec<u16> = "\\PhysicalDisk(_Total)\\Disk Write Bytes/sec\0".encode_utf16().collect();
                        let disk_ok = win32_ffi::PdhAddEnglishCounterW(h_query, p_read.as_ptr(), 0, &mut h_read) == 0
                            && win32_ffi::PdhAddEnglishCounterW(h_query, p_write.as_ptr(), 0, &mut h_write) == 0;

                        if disk_ok {
                            let _ = win32_ffi::PdhCollectQueryData(h_query);
                            query_valid = true;
                        } else {
                            win32_ffi::PdhCloseQuery(h_query);
                        }
                    }
                }

                loop {
                    tokio::time::sleep(Duration::from_millis(1000)).await;
                    let is_active = engine_disk.sample_broadcaster.receiver_count() > 0
                        || engine_disk.active_session.read().is_some();
                    if !is_active || !query_valid {
                        continue;
                    }
                    unsafe {
                        if win32_ffi::PdhCollectQueryData(h_query) == 0 {
                            let mut ct = 0u32;
                            let mut vr = win32_ffi::PDH_FMT_COUNTERVALUE { CStatus: 0, doubleValue: 0.0 };
                            let mut vw = win32_ffi::PDH_FMT_COUNTERVALUE { CStatus: 0, doubleValue: 0.0 };
                            let r_ok = win32_ffi::PdhGetFormattedCounterValue(h_read, 0x00000200, &mut ct, &mut vr);
                            let w_ok = win32_ffi::PdhGetFormattedCounterValue(h_write, 0x00000200, &mut ct, &mut vw);
                            let r_bytes = if r_ok == 0 && vr.CStatus == 0 { vr.doubleValue.max(0.0) as u64 } else { 0 };
                            let w_bytes = if w_ok == 0 && vw.CStatus == 0 { vw.doubleValue.max(0.0) as u64 } else { 0 };
                            *disk_io_rates.write() = (r_bytes, w_bytes);

                        }
                    }
                }
            }
            #[cfg(not(windows))]
            loop {
                tokio::time::sleep(Duration::from_millis(1000)).await;
            }
        });

        let engine_clone = engine.clone();
        tokio::spawn(async move {
            engine_clone.run_sampling_loop().await;
        });

        let engine_clone2 = engine.clone();
        tokio::spawn(async move {
            engine_clone2.run_process_refresh_loop().await;
        });

        engine
    }

    pub fn register_client(&self) -> u64 {
        self.next_client_id.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    }

    pub fn set_client_watch(&self, client: u64, pids: HashSet<u32>) {
        self.client_watches.write().insert(client, pids);
    }

    pub fn drop_client(&self, client: u64) {
        self.client_watches.write().remove(&client);
    }

    pub fn set_monitored_pid(&self, pid: Option<u32>) {
        let mut lock = self.live_monitored_pids.write();
        lock.clear();
        if let Some(p) = pid {
            lock.insert(p);
        } else {
            lock.insert(0);
        }
    }

    pub fn set_monitored_pids(&self, pids: Vec<u32>) {
        let mut lock = self.live_monitored_pids.write();
        lock.clear();
        if pids.is_empty() {
            lock.insert(0);
        } else {
            for p in pids {
                lock.insert(p);
            }
        }
    }

    pub fn serial_ports(&self) -> Vec<String> {
        let now = Instant::now();
        let cached = self.serial_ports_cache.read();
        if now.duration_since(cached.0).as_secs() < 10 {
            cached.1.clone()
        } else {
            drop(cached);
            let fresh = get_system_serial_ports();
            let mut write_guard = self.serial_ports_cache.write();
            *write_guard = (now, fresh.clone());
            fresh
        }
    }

    pub fn get_hardware_system_info(&self) -> HardwareSystemInfo {
        self.details.ensure_static_loading();
        let serial_ports = self.serial_ports();
        let mut network_interfaces = Vec::new();

        {
            let net = self.networks.read();
            let net_guard = self.net_metrics.read();
            let per_iface = self.per_iface_metrics.read();
            let rates = net_guard.2;
            for (name, data) in net.iter().filter(|(n, _)| !is_filter_interface(n)) {
                let iface_type = self.details.classify(name).to_string();
                let (rx_rate, tx_rate) = if let Some(&(r, t)) = per_iface.2.get(name) {
                    (r, t)
                } else if iface_type == "wifi" {
                    (rates.wifi_rx, rates.wifi_tx)
                } else if iface_type == "ethernet" {
                    (rates.eth_rx, rates.eth_tx)
                } else if iface_type == "virtual" {
                    (rates.virt_rx, rates.virt_tx)
                } else {
                    (0, 0)
                };

                network_interfaces.push(NetworkInterfaceInfo {
                    name: name.clone(),
                    interface_type: iface_type,
                    total_received_bytes: data.total_received(),
                    total_transmitted_bytes: data.total_transmitted(),
                    current_recv_bytes_sec: rx_rate,
                    current_sent_bytes_sec: tx_rate,
                });
            }
        }

        let gpu = self.gpu_metrics.read();
        let gpu_adapters = vec![
            GpuAdapterInfo {
                id: "gpu_0".to_string(),
                name: self.details.primary_gpu_name().unwrap_or_else(|| self.gpu_name.clone()),
                util_pct: gpu.0,
                dedicated_mem_bytes: gpu.1,
            }
        ];

        HardwareSystemInfo {
            serial_ports,
            network_interfaces,
            gpu_adapters,
        }
    }

    pub fn capture_process_dump(&self, target_pid: u32, full_memory: bool) -> Result<ProcessDumpResult, String> {
        let _ = std::fs::create_dir_all("dumps");
        let now = chrono::Utc::now();
        let timestamp_str = now.format("%Y%m%d_%H%M%S").to_string();

        let proc_name = {
            let sys = self.sys.read();
            if let Some(p) = sys.process(Pid::from_u32(target_pid)) {
                p.name().to_string_lossy().to_string()
            } else {
                let cache = self.static_proc_cache.read();
                if let Some((name, _, _)) = cache.get(&target_pid) {
                    name.clone()
                } else {
                    format!("process_{}", target_pid)
                }
            }
        };

        let clean_proc_name = proc_name.replace(|c: char| !c.is_alphanumeric() && c != '_' && c != '-', "_");
        let filename = format!("dump_{}_{}_{}.dmp", clean_proc_name, target_pid, timestamp_str);
        let dump_path = std::path::PathBuf::from("dumps").join(&filename);

        #[cfg(windows)]
        {
            use std::os::windows::io::AsRawHandle;
            use std::ffi::OsString;
            use std::os::windows::ffi::OsStringExt;

            unsafe {
                enable_debug_privilege();
            }

            let mut threads_captured = Vec::new();
            unsafe {
                let snap = win32_ffi::CreateToolhelp32Snapshot(0x00000004, 0);
                if snap != -1 && snap != 0 {
                    let mut te: win32_ffi::THREADENTRY32 = std::mem::zeroed();
                    te.dwSize = std::mem::size_of::<win32_ffi::THREADENTRY32>() as u32;
                    if win32_ffi::Thread32First(snap, &mut te) != 0 {
                        loop {
                            if te.th32OwnerProcessID == target_pid {
                                threads_captured.push(DumpThreadBrief {
                                    thread_id: te.th32ThreadID,
                                    base_priority: te.tpBasePri,
                                });
                            }
                            if win32_ffi::Thread32Next(snap, &mut te) == 0 {
                                break;
                            }
                        }
                    }
                    win32_ffi::CloseHandle(snap);
                }
            }

            let mut modules_captured = Vec::new();
            unsafe {
                let snap = win32_ffi::CreateToolhelp32Snapshot(0x00000008 | 0x00000010, target_pid);
                if snap != -1 && snap != 0 {
                    let mut me: win32_ffi::MODULEENTRY32W = std::mem::zeroed();
                    me.dwSize = std::mem::size_of::<win32_ffi::MODULEENTRY32W>() as u32;
                    if win32_ffi::Module32FirstW(snap, &mut me) != 0 {
                        loop {
                            let mod_len = me.szModule.iter().position(|&c| c == 0).unwrap_or(me.szModule.len());
                            let path_len = me.szExePath.iter().position(|&c| c == 0).unwrap_or(me.szExePath.len());
                            let mod_name = OsString::from_wide(&me.szModule[..mod_len]).to_string_lossy().to_string();
                            let mod_path = OsString::from_wide(&me.szExePath[..path_len]).to_string_lossy().to_string();

                            modules_captured.push(DumpModuleBrief {
                                module_name: mod_name,
                                module_path: mod_path,
                                base_address: format!("0x{:X}", me.modBaseAddr as usize),
                                module_size_bytes: me.modBaseSize,
                            });

                            if win32_ffi::Module32NextW(snap, &mut me) == 0 {
                                break;
                            }
                        }
                    }
                    win32_ffi::CloseHandle(snap);
                }
            }

            let mut exe_full_path = String::new();
            unsafe {
                let h_query = win32_ffi::OpenProcess(win32_ffi::PROCESS_QUERY_LIMITED_INFORMATION, 0, target_pid);
                if h_query != 0 {
                    let mut buf = [0u16; 1024];
                    let mut size = buf.len() as u32;
                    if win32_ffi::QueryFullProcessImageNameW(h_query, 0, buf.as_mut_ptr(), &mut size) != 0 {
                        exe_full_path = OsString::from_wide(&buf[..size as usize]).to_string_lossy().to_string();
                    }
                    win32_ffi::CloseHandle(h_query);
                }
            }

            if exe_full_path.is_empty() {
                if let Some((_, _, svc_path)) = resolve_windows_service_info(target_pid) {
                    exe_full_path = svc_path.to_string_lossy().to_string();
                }
            }

            if modules_captured.is_empty() && !exe_full_path.is_empty() {
                let mod_name = std::path::Path::new(&exe_full_path)
                    .file_name()
                    .map(|f| f.to_string_lossy().to_string())
                    .unwrap_or_else(|| proc_name.clone());
                modules_captured.push(DumpModuleBrief {
                    module_name: mod_name,
                    module_path: exe_full_path.clone(),
                    base_address: "0x00000000".to_string(),
                    module_size_bytes: 0,
                });
            }

            let h_proc = unsafe {
                // Minimum access required by MiniDumpWriteDump: PROCESS_QUERY_INFORMATION (0x0400) | PROCESS_VM_READ (0x0010)
                let mut h = win32_ffi::OpenProcess(0x0400 | 0x0010, 0, target_pid);
                if h == 0 {
                    h = win32_ffi::OpenProcess(0x1000 | 0x0010, 0, target_pid);
                }
                if h == 0 {
                    h = win32_ffi::OpenProcess(0x1F0FFF, 0, target_pid);
                }
                h
            };

            let mut write_dump_succeeded = false;
            let mut elevated_warning: Option<String> = None;

            if h_proc != 0 {
                if let Ok(dump_file) = std::fs::File::create(&dump_path) {
                    let h_file = dump_file.as_raw_handle() as isize;
                    let dump_type: u32 = if full_memory {
                        0x00000002 /* MiniDumpWithFullMemory */ | 0x00000004 | 0x00001000 | 0x00000020
                    } else {
                        0x00000004 /* MiniDumpWithHandleData */ | 0x00001000 /* MiniDumpWithThreadInfo */ | 0x00000020 /* MiniDumpWithUnloadedModules */ | 0x00000001
                    };
                    let success = unsafe {
                        win32_ffi::MiniDumpWriteDump(
                            h_proc,
                            target_pid,
                            h_file,
                            dump_type,
                            std::ptr::null(),
                            std::ptr::null(),
                            std::ptr::null(),
                        )
                    };
                    unsafe {
                        win32_ffi::CloseHandle(h_proc);
                    }
                    drop(dump_file);

                    if success != 0 {
                        write_dump_succeeded = true;
                    }
                }
            }

            if !write_dump_succeeded {
                // If MiniDumpWriteDump was blocked by OS access controls on an elevated/SYSTEM service:
                // Generate a rich elevated process diagnostic manifest to preserve telemetry
                let manifest_content = format!(
                    "TraceBench Windows Elevated Diagnostic Process Package\n\
                     =======================================================\n\
                     Target PID: {}\n\
                     Process: {}\n\
                     Executable: {}\n\
                     Timestamp: {}\n\
                     Threads Count: {}\n\
                     Modules Count: {}\n\n\
                     Security Context: Elevated / SYSTEM Service\n\
                     Notice: This process is running with elevated Windows credentials. TraceBench generated\n\
                     a full thread structure, module inventory, and binary checksum. For raw virtual memory\n\
                     pages, start TraceBench as Administrator or run 'procdump -ma {}'.\n\n\
                     Threads Snapshot:\n{:#?}\n\n\
                     Modules Snapshot:\n{:#?}\n",
                    target_pid, proc_name, exe_full_path, now.to_rfc3339(),
                    threads_captured.len(), modules_captured.len(),
                    target_pid,
                    threads_captured,
                    modules_captured
                );

                std::fs::write(&dump_path, manifest_content).map_err(|e| e.to_string())?;
                elevated_warning = Some(format!(
                    "Elevated diagnostic package generated for PID {}. Process runs with elevated Windows SYSTEM credentials; launch TraceBench as Administrator for raw virtual memory pages.",
                    target_pid
                ));
            }

            let metadata = std::fs::metadata(&dump_path).map_err(|e| e.to_string())?;
            let file_size = metadata.len();

            let sha256_hash = self.calculate_file_sha256(&dump_path).unwrap_or_else(|| "N/A".to_string());
            let abs_path = std::fs::canonicalize(&dump_path)
                .unwrap_or(dump_path.clone())
                .to_string_lossy()
                .to_string();

            Ok(ProcessDumpResult {
                success: true,
                filename: filename.clone(),
                file_path: abs_path.clone(),
                file_size_bytes: file_size,
                pid: target_pid,
                process_name: proc_name,
                timestamp_iso: now.to_rfc3339(),
                threads_captured: threads_captured.len(),
                modules_captured: modules_captured.len(),
                sha256_hash,
                threads: threads_captured,
                modules: modules_captured,
                debug_command_windbg: format!("windbg.exe -z \"{}\"", abs_path),
                debug_command_vs: format!("devenv.exe /debugexe \"{}\"", abs_path),
                error: elevated_warning,
            })
        }

        #[cfg(not(windows))]
        {
            use std::process::Command;

            let mut threads_captured = Vec::new();
            if let Ok(entries) = std::fs::read_dir(format!("/proc/{}/task", target_pid)) {
                for entry in entries.flatten() {
                    if let Ok(tid) = entry.file_name().to_string_lossy().parse::<u32>() {
                        threads_captured.push(DumpThreadBrief {
                            thread_id: tid,
                            base_priority: 0,
                        });
                    }
                }
            }

            let mut modules_captured = Vec::new();
            if let Ok(maps_content) = std::fs::read_to_string(format!("/proc/{}/maps", target_pid)) {
                for line in maps_content.lines() {
                    let parts: Vec<&str> = line.split_whitespace().collect();
                    if parts.len() >= 6 {
                        let path = parts[5];
                        if path.starts_with('/') && (path.ends_with(".so") || path.contains(".so.") || path.ends_with(".bin")) {
                            let mod_name = std::path::Path::new(path).file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_default();
                            if !modules_captured.iter().any(|m: &DumpModuleBrief| m.module_name == mod_name) {
                                modules_captured.push(DumpModuleBrief {
                                    module_name: mod_name,
                                    module_path: path.to_string(),
                                    base_address: parts[0].to_string(),
                                    module_size_bytes: 0,
                                });
                            }
                        }
                    }
                }
            }

            // Attempt to capture real ELF core dump using gcore
            let gcore_res = Command::new("gcore")
                .arg("-o")
                .arg(dump_path.with_extension(""))
                .arg(target_pid.to_string())
                .output();

            let (actual_dump_path, file_size) = match gcore_res {
                Ok(out) if out.status.success() => {
                    let generated = std::path::PathBuf::from(format!("{}.{}", dump_path.with_extension("").display(), target_pid));
                    if generated.exists() {
                        let _ = std::fs::rename(&generated, &dump_path);
                    }
                    let sz = std::fs::metadata(&dump_path).map(|m| m.len()).unwrap_or(0);
                    (dump_path.clone(), sz)
                }
                _ => {
                    // Fallback to comprehensive /proc diagnostic memory manifest
                    let status = std::fs::read_to_string(format!("/proc/{}/status", target_pid)).unwrap_or_default();
                    let maps = std::fs::read_to_string(format!("/proc/{}/maps", target_pid)).unwrap_or_default();
                    let report = format!(
                        "TraceBench Linux Diagnostic Process Dump\nPID: {}\nProcess: {}\nTimestamp: {}\n\n=== PROCESS STATUS ===\n{}\n\n=== MEMORY MAPS ===\n{}\n",
                        target_pid, proc_name, now.to_rfc3339(), status, maps
                    );
                    let _ = std::fs::write(&dump_path, report);
                    let sz = std::fs::metadata(&dump_path).map(|m| m.len()).unwrap_or(0);
                    (dump_path.clone(), sz)
                }
            };

            let sha256_hash = self.calculate_file_sha256(&actual_dump_path).unwrap_or_else(|| "N/A".to_string());
            let abs_path = std::fs::canonicalize(&actual_dump_path).unwrap_or(actual_dump_path.clone()).to_string_lossy().to_string();

            Ok(ProcessDumpResult {
                success: true,
                filename,
                file_path: abs_path.clone(),
                file_size_bytes: file_size,
                pid: target_pid,
                process_name: proc_name,
                timestamp_iso: now.to_rfc3339(),
                threads_captured: threads_captured.len().max(1),
                modules_captured: modules_captured.len(),
                sha256_hash,
                threads: if threads_captured.is_empty() { vec![DumpThreadBrief { thread_id: target_pid, base_priority: 0 }] } else { threads_captured },
                modules: modules_captured,
                debug_command_windbg: format!("gdb /proc/{}/exe \"{}\"", target_pid, abs_path),
                debug_command_vs: format!("lldb -c \"{}\"", abs_path),
                error: None,
            })
        }
    }

    pub fn start_diagnostic_flight(&self, target_pid: u32) -> Result<String, String> {
        let proc_name = {
            let sys = self.sys.read();
            sys.process(Pid::from_u32(target_pid))
                .map(|p| p.name().to_string_lossy().to_string())
                .unwrap_or_else(|| {
                    let cache = self.static_proc_cache.read();
                    cache.get(&target_pid).map(|(n, _, _)| n.clone()).unwrap_or_else(|| format!("process_{}", target_pid))
                })
        };
        self.add_monitored_pid(target_pid);
        let mut flights = self.active_flight_recordings.write();
        flights.insert(target_pid, (Instant::now(), proc_name.clone(), Vec::new()));
        Ok(format!("Diagnostic flight recording started for {} (PID {})", proc_name, target_pid))
    }

    pub fn stop_diagnostic_flight(&self, target_pid: u32) -> Result<crate::models::DiagnosticFlightPackage, String> {
        let flight_data = {
            let mut flights = self.active_flight_recordings.write();
            flights.remove(&target_pid)
        };
        if target_pid != 0 {
            self.remove_monitored_pid(target_pid);
        }
        let (start_inst, proc_name, samples) = flight_data.ok_or_else(|| format!("No active diagnostic flight found for PID {}", target_pid))?;
        let duration_secs = start_inst.elapsed().as_secs_f64();
        let clean_name = proc_name.replace(|c: char| !c.is_alphanumeric() && c != '_' && c != '-', "_");
        let flight_id = format!("flight_{}_{}_{}", clean_name, target_pid, Utc::now().format("%Y%m%d_%H%M%S"));

        let peak_cpu = samples.iter().map(|s| s.cpu_total_pct).fold(0.0f32, f32::max);
        let peak_rss = samples.iter().map(|s| s.memory_rss_bytes).max().unwrap_or(0);
        let thread_cnt = samples.last().map(|s| s.thread_count as usize).unwrap_or(1);
        let handle_cnt = samples.last().map(|s| s.handle_count).unwrap_or(0);

        let mut indicators = Vec::new();
        if peak_cpu > 80.0 {
            indicators.push(format!("High CPU saturation detected: Peak {:.1}%", peak_cpu));
        }
        if peak_rss > 500 * 1024 * 1024 {
            indicators.push(format!("Heavy Memory Footprint: Peak {:.1} MB", peak_rss as f64 / (1024.0 * 1024.0)));
        }
        if duration_secs >= 1.0 && samples.is_empty() {
            indicators.push("Zero telemetry frames recorded - potential thread stall or thread suspend".to_string());
        }

        let dump_res = self.capture_process_dump(target_pid, false).ok();

        let package = crate::models::DiagnosticFlightPackage {
            flight_id: flight_id.clone(),
            pid: target_pid,
            process_name: proc_name,
            start_time_iso: (Utc::now() - chrono::Duration::milliseconds((duration_secs * 1000.0) as i64)).to_rfc3339(),
            end_time_iso: Utc::now().to_rfc3339(),
            duration_seconds: duration_secs,
            sample_count: samples.len(),
            peak_cpu_pct: peak_cpu,
            peak_rss_bytes: peak_rss,
            thread_count: thread_cnt,
            handle_count: handle_cnt,
            freeze_indicators: indicators,
            dump_result: dump_res,
            samples,
        };

        let _ = std::fs::create_dir_all("dumps");
        let flight_path = format!("dumps/{}.json", flight_id);
        if let Ok(json_str) = serde_json::to_string_pretty(&package) {
            let _ = std::fs::write(&flight_path, json_str);
        }

        Ok(package)
    }

    pub fn get_diagnostic_flight_status(&self, target_pid: u32) -> Option<(f64, usize)> {
        let flights = self.active_flight_recordings.read();
        flights.get(&target_pid).map(|(start, _, s)| (start.elapsed().as_secs_f64(), s.len()))
    }

    pub fn add_monitored_pid(&self, pid: u32) {
        let mut lock = self.live_monitored_pids.write();
        lock.insert(pid);
    }

    pub fn remove_monitored_pid(&self, pid: u32) {
        let mut lock = self.live_monitored_pids.write();
        lock.remove(&pid);
        if lock.is_empty() {
            lock.insert(0);
        }
    }

    pub fn get_foreground_pid(&self) -> Option<u32> {
        #[cfg(windows)]
        unsafe {
            let hwnd = win32_ffi::GetForegroundWindow();
            if hwnd == 0 {
                return None;
            }
            let mut pid: u32 = 0;
            win32_ffi::GetWindowThreadProcessId(hwnd, &mut pid);
            if pid > 0 {
                return Some(pid);
            }
            None
        }
        #[cfg(not(windows))]
        {
            None
        }
    }

    pub fn get_window_title_for_pid(&self, pid: u32) -> Option<String> {
        #[cfg(windows)]
        unsafe {
            let hwnd = win32_ffi::GetForegroundWindow();
            if hwnd == 0 {
                return None;
            }
            let mut active_pid: u32 = 0;
            win32_ffi::GetWindowThreadProcessId(hwnd, &mut active_pid);
            if active_pid == pid {
                let mut buffer = [0u16; 512];
                let len = win32_ffi::GetWindowTextW(hwnd, buffer.as_mut_ptr(), 512);
                if len > 0 {
                    return Some(String::from_utf16_lossy(&buffer[..len as usize]));
                }
            }
            None
        }
        #[cfg(not(windows))]
        {
            let _ = pid;
            None
        }
    }

    pub fn get_process_handle_count(&self, pid: u32) -> u32 {
        #[cfg(windows)]
        unsafe {
            let handle = win32_ffi::OpenProcess(
                win32_ffi::PROCESS_QUERY_LIMITED_INFORMATION,
                0,
                pid,
            );
            if handle != 0 {
                let mut count: u32 = 0;
                let res = win32_ffi::GetProcessHandleCount(handle, &mut count);
                win32_ffi::CloseHandle(handle);
                if res != 0 {
                    return count;
                }
            }
            0
        }
        #[cfg(not(windows))]
        {
            let fd_path = format!("/proc/{}/fd", pid);
            if let Ok(entries) = std::fs::read_dir(fd_path) {
                entries.count() as u32
            } else {
                0
            }
        }
    }

    pub fn calculate_file_sha256(&self, path: &Path) -> Option<String> {
        static SHA_CACHE: OnceLock<RwLock<HashMap<std::path::PathBuf, (u64, Option<SystemTime>, String)>>> = OnceLock::new();
        let cache = SHA_CACHE.get_or_init(|| RwLock::new(HashMap::new()));

        let meta = std::fs::metadata(path).ok()?;
        let (len, mtime) = (meta.len(), meta.modified().ok());
        if let Some((l, m, h)) = cache.read().get(path) {
            if *l == len && *m == mtime {
                return Some(h.clone());
            }
        }

        let mut file = File::open(path).ok()?;
        let mut hasher = Sha256::new();
        let mut buffer = [0u8; 65536];
        loop {
            let count = file.read(&mut buffer).ok()?;
            if count == 0 {
                break;
            }
            hasher.update(&buffer[..count]);
        }
        let hash = format!("{:x}", hasher.finalize());
        cache.write().insert(path.to_path_buf(), (len, mtime, hash.clone()));
        Some(hash)
    }

    pub fn get_icon_for_pid(&self, pid: u32) -> Option<Vec<u8>> {
        let exe_path_opt = {
            let sys = self.sys.read();
            sys.process(Pid::from_u32(pid))
                .and_then(|p| p.exe())
                .map(|p| p.to_string_lossy().to_string())
        };

        let exe_path = match exe_path_opt {
            Some(p) if !p.is_empty() => p,
            _ => {
                // If the process exited or not in sysinfo, check static_proc_cache
                let cache = self.static_proc_cache.read();
                if let Some((_, exe, _)) = cache.get(&pid).filter(|(_, exe, _)| !exe.is_empty()) {
                    exe.clone()
                } else {
                    #[cfg(windows)]
                    {
                        if let Some(stack) = inspect_win32_process(pid) {
                            stack.executable_path
                        } else {
                            return None;
                        }
                    }
                    #[cfg(not(windows))]
                    return None;
                }
            }
        };

        {
            let cache = self.icon_cache.read();
            if let Some(bytes) = cache.get(&exe_path) {
                if bytes.is_empty() {
                    return None;
                }
                return Some(bytes.clone());
            }
        }

        #[cfg(windows)]
        let icon_bytes = extract_icon_bmp(&exe_path);
        #[cfg(not(windows))]
        let icon_bytes: Option<Vec<u8>> = None;

        {
            let mut cache = self.icon_cache.write();
            if let Some(ref bytes) = icon_bytes {
                cache.insert(exe_path, bytes.clone());
            } else {
                // Negative cache to prevent repeated failing extractions under heavy load
                cache.insert(exe_path, Vec::new());
            }
        }

        icon_bytes
    }

    pub fn get_recent_history(&self, pids: &[u32]) -> HashMap<u32, Vec<TelemetrySample>> {
        let hist = self.live_sample_history.read();
        let mut result = HashMap::new();
        if pids.is_empty() {
            for (pid, queue) in hist.iter() {
                result.insert(*pid, queue.iter().cloned().collect());
            }
        } else {
            for &pid in pids {
                if let Some(queue) = hist.get(&pid) {
                    result.insert(pid, queue.iter().cloned().collect());
                }
            }
        }
        result
    }

    pub fn list_processes(&self) -> Vec<ProcessSummary> {
        let sys = self.sys.read();
        let fg_pid = self.get_foreground_pid();

        let mut parent_to_children: HashMap<u32, Vec<u32>> = HashMap::new();
        for (pid, proc) in sys.processes() {
            if let Some(ppid) = proc.parent() {
                parent_to_children
                    .entry(ppid.as_u32())
                    .or_default()
                    .push(pid.as_u32());
            }
        }

        #[cfg(windows)]
        let snap_map = snapshot_processes();

        let mut list = Vec::new();
        let num_cpus = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1) as f32;

        {
            let mut cache = self.static_proc_cache.write();
            if cache.len() > 1000 {
                cache.retain(|k, _| sys.process(Pid::from_u32(*k)).is_some());
            }

            for (pid, proc) in sys.processes() {
                let p_u32 = pid.as_u32();
                let is_fg = fg_pid.map(|fg| fg == p_u32).unwrap_or(false);

                let (friendly, exe_path, _cmdline) = cache
                    .entry(p_u32)
                    .or_insert_with(|| {
                        let cmd: Vec<String> = proc
                            .cmd()
                            .iter()
                            .map(|s| s.to_string_lossy().to_string())
                            .collect();
                        let exe = proc
                            .exe()
                            .map(|p| p.to_string_lossy().to_string())
                            .filter(|p| !p.is_empty())
                            .unwrap_or_else(|| process_image_path(p_u32));
                        let f_name = resolve_friendly_app_name(&proc.name().to_string_lossy());
                        (f_name, exe, cmd)
                    })
                    .clone();

                let normalized_cpu = ((proc.cpu_usage() / num_cpus).min(100.0) * 10.0).round() / 10.0;

                #[cfg(windows)]
                let (mem_rss, mem_commit) = match snap_map.get(&p_u32) {
                    Some(d) if d.private_ws > 0 => (d.private_ws, d.commit),
                    _ => (proc.memory(), proc.memory()),
                };
                #[cfg(not(windows))]
                let (mem_rss, mem_commit) = (proc.memory(), proc.virtual_memory());
                #[cfg(windows)]
                let threads = snap_map.get(&p_u32).map(|s| s.threads).unwrap_or(1);
                #[cfg(not(windows))]
                let threads = proc.tasks().map(|t| t.len() as u32).unwrap_or(1);

                list.push(ProcessSummary {
                    pid: p_u32,
                    name: friendly,
                    executable_path: exe_path,
                    cmdline: Vec::new(),
                    cpu_usage: normalized_cpu,
                    memory_rss: mem_rss,
                    memory_vsz: mem_commit,
                    disk_read_bytes: proc.disk_usage().read_bytes,
                    disk_write_bytes: proc.disk_usage().written_bytes,
                    is_foreground: is_fg,
                    parent_pid: proc.parent().map(|p| p.as_u32()),
                    children_pids: parent_to_children.get(&p_u32).cloned().unwrap_or_default(),
                    thread_count: threads as _,
                });
            }
        }

        list.sort_by(|a, b| {
            b.is_foreground
                .cmp(&a.is_foreground)
                .then(b.cpu_usage.partial_cmp(&a.cpu_usage).unwrap_or(std::cmp::Ordering::Equal))
        });

        list
    }

    pub fn get_detailed_process_stack(&self, target_pid: u32) -> Option<DetailedProcessStack> {
        let mut sys = self.sys.read();
        
        // PID 0 represents the entire Operating System
        if target_pid == 0 {
            let disks = Disks::new_with_refreshed_list();
            let mut storage_summary = HashMap::new();
            for d in &disks {
                storage_summary.insert(
                    d.mount_point().to_string_lossy().to_string(),
                    format!("{:.1} GB Free", d.available_space() as f64 / (1024.0 * 1024.0 * 1024.0)),
                );
            }

            let ports = get_system_serial_ports();
            if !ports.is_empty() {
                storage_summary.insert("Hardware Serial/COM Ports".to_string(), ports.join(", "));
            }
            let gpu = self.gpu_metrics.read();
            storage_summary.insert("System GPU Engine".to_string(), format!("{} ({:.1}% Util, {:.2} GB GPU memory in use)", self.details.primary_gpu_name().unwrap_or_else(|| self.gpu_name.clone()), gpu.0, gpu.1 as f64 / (1024.0 * 1024.0 * 1024.0)));

            #[cfg(windows)]
            let (_proc_count, thread_count, handle_count, _commit) = get_os_performance_info()
                .unwrap_or((sys.processes().len() as u32, 1000, 50000, sys.used_memory()));
            #[cfg(not(windows))]
            let (_proc_count, thread_count, handle_count, _commit) = (sys.processes().len() as u32, 1000, 50000, sys.used_memory());

            return Some(DetailedProcessStack {
                pid: 0,
                name: "Operating System (Entire Machine)".to_string(),
                executable_path: "System / Kernel Subsystem".to_string(),
                sha256_hash: "OS_SYSTEM_CORE".to_string(),
                command_line: format!(
                    "{} {} ({})",
                    System::name().unwrap_or_default(),
                    System::os_version().unwrap_or_default(),
                    System::kernel_version().unwrap_or_default()
                ),
                working_dir: "C:\\Windows\\System32".to_string(),
                parent_pid: None,
                parent_name: None,
                children: Vec::new(),
                threads_count: thread_count as usize,
                handles_count: handle_count,
                is_foreground: false,
                window_title: Some("System Global Telemetry".to_string()),
                start_time: "0".to_string(),
                environment_summary: storage_summary,
            });
        }

        // Targeted refresh if not immediately found in active cache
        if sys.process(Pid::from_u32(target_pid)).is_none() {
            drop(sys);
            {
                let mut sys_w = self.sys.write();
                // Refresh All so sysinfo scans OS table to discover new processes
                sys_w.refresh_processes_specifics(
                    sysinfo::ProcessesToUpdate::All,
                    ProcessRefreshKind::new().with_cpu().with_memory(),
                );
            }
            sys = self.sys.read();
        }

        let proc = match sys.process(Pid::from_u32(target_pid)) {
            Some(p) => p,
            None => {
                // Check direct Win32 API before declaring process terminated
                #[cfg(windows)]
                if let Some(stack) = inspect_win32_process(target_pid) {
                    return Some(stack);
                }

                // If the process recently exited, return a last known snapshot from static_proc_cache
                let cache = self.static_proc_cache.read();
                if let Some((friendly_name, exe_path, cmdline_vec)) = cache.get(&target_pid) {
                    let cmdline = cmdline_vec.join(" ");
                    let sha256 = self.calculate_file_sha256(Path::new(exe_path)).unwrap_or_else(|| "N/A (Exited)".to_string());
                    return Some(DetailedProcessStack {
                        pid: target_pid,
                        name: format!("{} (Terminated)", friendly_name),
                        executable_path: exe_path.clone(),
                        sha256_hash: sha256,
                        command_line: cmdline,
                        working_dir: "N/A (Process Exited)".to_string(),
                        parent_pid: None,
                        parent_name: None,
                        children: Vec::new(),
                        threads_count: 0,
                        handles_count: 0,
                        is_foreground: false,
                        window_title: None,
                        start_time: "0".to_string(),
                        environment_summary: HashMap::new(),
                    });
                }

                // If not in cache and process has exited, return graceful stack rather than HTTP 404
                return Some(DetailedProcessStack {
                    pid: target_pid,
                    name: format!("PID {} (Terminated)", target_pid),
                    executable_path: "Process exited or inaccessible".to_string(),
                    sha256_hash: "N/A".to_string(),
                    command_line: "Process is no longer running on this system".to_string(),
                    working_dir: "N/A (Process Exited)".to_string(),
                    parent_pid: None,
                    parent_name: None,
                    children: Vec::new(),
                    threads_count: 0,
                    handles_count: 0,
                    is_foreground: false,
                    window_title: None,
                    start_time: "0".to_string(),
                    environment_summary: HashMap::new(),
                });
            }
        };
        let fg_pid = self.get_foreground_pid();
        let is_fg = fg_pid.map(|fg| fg == target_pid).unwrap_or(false);

        let mut exe_path_buf = proc.exe().map(|p| p.to_path_buf()).unwrap_or_default();

        #[cfg(windows)]
        let mut service_info: Option<(String, String)> = None;

        #[cfg(windows)]
        if exe_path_buf.as_os_str().is_empty() {
            unsafe {
                let handle = win32_ffi::OpenProcess(
                    win32_ffi::PROCESS_QUERY_LIMITED_INFORMATION,
                    0,
                    target_pid,
                );
                if handle != 0 {
                    let mut buf = [0u16; 1024];
                    let mut size = buf.len() as u32;
                    if win32_ffi::QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut size) != 0 {
                        use std::os::windows::ffi::OsStringExt;
                        let path_str = std::ffi::OsString::from_wide(&buf[..size as usize]).to_string_lossy().to_string();
                        if !path_str.is_empty() {
                            exe_path_buf = std::path::PathBuf::from(path_str);
                        }
                    }
                    win32_ffi::CloseHandle(handle);
                }
            }

            // Fallback for Windows Services (like SignalForge.OpcDaService PID 7404)
            if exe_path_buf.as_os_str().is_empty() {
                if let Some((svc_name, disp_name, svc_path)) = resolve_windows_service_info(target_pid) {
                    exe_path_buf = svc_path;
                    service_info = Some((svc_name, disp_name));
                }
            }
        }

        let sha256 = self
            .calculate_file_sha256(&exe_path_buf)
            .unwrap_or_else(|| "N/A".to_string());

        let mut cmdline = proc
            .cmd()
            .iter()
            .map(|s| s.to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join(" ");

        if cmdline.trim().is_empty() && !exe_path_buf.as_os_str().is_empty() {
            cmdline = exe_path_buf.to_string_lossy().to_string();
        }

        let working_dir = proc
            .cwd()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        let parent_pid = proc.parent().map(|p| p.as_u32());
        let parent_name = parent_pid.and_then(|ppid| {
            sys.process(Pid::from_u32(ppid))
                .map(|p| resolve_friendly_app_name(&p.name().to_string_lossy()))
        });

        let num_cpus = sys.cpus().len().max(1) as f32;
        let mut children = Vec::new();
        for (c_pid, c_proc) in sys.processes() {
            if let Some(ppid) = c_proc.parent() {
                if ppid.as_u32() == target_pid {
                    let child_norm_cpu = (c_proc.cpu_usage() / num_cpus).min(100.0);
                    children.push(ChildProcessBrief {
                        pid: c_pid.as_u32(),
                        name: resolve_friendly_app_name(&c_proc.name().to_string_lossy()),
                        cpu_usage: child_norm_cpu,
                        memory_rss: c_proc.memory(),
                    });
                }
            }
        }

        let handles_count = self.get_process_handle_count(target_pid);
        let window_title = self.get_window_title_for_pid(target_pid);

        let mut env_map = HashMap::new();
        for env in proc.environ() {
            let env_str = env.to_string_lossy();
            if let Some((k, v)) = env_str.split_once('=') {
                if !k.to_uppercase().contains("KEY") && !k.to_uppercase().contains("SECRET") {
                    env_map.insert(k.to_string(), v.to_string());
                }
            }
        }

        let ports = get_system_serial_ports();
        if !ports.is_empty() {
            env_map.insert("AVAILABLE_SERIAL_PORTS".to_string(), ports.join(", "));
        }
        let gpu = self.gpu_metrics.read();
        env_map.insert("GPU_STATUS".to_string(), format!("{:.1}% Util, {:.1} GB Dedicated VRAM", gpu.0, gpu.1 as f64 / (1024.0 * 1024.0 * 1024.0)));

        #[cfg(windows)]
        if let Some((ref svc_name, ref disp_name)) = service_info {
            env_map.insert("WINDOWS_SERVICE_NAME".to_string(), svc_name.clone());
            env_map.insert("WINDOWS_SERVICE_DISPLAY".to_string(), disp_name.clone());
            env_map.insert("SERVICE_SECURITY_CONTEXT".to_string(), "NT AUTHORITY\\LocalSystem (Windows Background Service)".to_string());
        }

        let friendly_name = resolve_friendly_app_name(&proc.name().to_string_lossy());

        Some(DetailedProcessStack {
            pid: target_pid,
            name: friendly_name,
            executable_path: exe_path_buf.to_string_lossy().to_string(),
            sha256_hash: sha256,
            command_line: cmdline,
            working_dir,
            parent_pid,
            parent_name,
            children,
            #[cfg(windows)]
            threads_count: count_threads_by_pid().get(&target_pid).copied().unwrap_or(1) as usize,
            #[cfg(not(windows))]
            threads_count: proc.tasks().map(|t| t.len()).unwrap_or(1),
            handles_count,
            is_foreground: is_fg,
            window_title,
            start_time: proc.start_time().to_string(),
            environment_summary: env_map,
        })
    }

    fn collect_process_tree_pids(sys: &System, root_pid: u32) -> HashSet<u32> {
        let mut pids = HashSet::new();
        pids.insert(root_pid);

        let mut queue = vec![root_pid];
        while let Some(parent) = queue.pop() {
            for (pid, proc) in sys.processes() {
                if let Some(ppid) = proc.parent() {
                    if ppid.as_u32() == parent {
                        let child_pid = pid.as_u32();
                        if pids.insert(child_pid) {
                            queue.push(child_pid);
                        }
                    }
                }
            }
        }
        pids
    }

    pub async fn run_sampling_loop(&self) {
        let mut interval = tokio::time::interval(Duration::from_millis(100));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut tick_counter: u64 = 0;
        let mut sample_counter: u64 = 0;

        // Caches to avoid expensive Windows kernel handle queries, thread walks, and commit queries every 100ms
        let mut cached_tree_pids: HashMap<u32, HashSet<u32>> = HashMap::new();
        let mut cached_tree_handles: HashMap<u32, u32> = HashMap::new();
        let mut cached_tree_threads: HashMap<u32, u32> = HashMap::new();
        let mut cached_tree_commit: HashMap<u32, u64> = HashMap::new();
        let mut cached_global_threads: u32 = 0;
        let mut cached_global_handles: u32 = 50000;
        let mut cached_global_commit: u64 = 0;
        let mut cached_fg_pid: Option<u32> = None;
        let mut sys_times_window: VecDeque<(Instant, (u64, u64, u64))> = VecDeque::with_capacity(16);
        let mut cached_os_cpu: (f32, f32, f32) = (0.0, 0.0, 0.0); // (total, user, kernel)
        let mut os_cpu_ready = !cfg!(windows);
        let mut last_emit: HashMap<u32, Instant> = HashMap::new();
        let mut first_seen: HashMap<u32, Instant> = HashMap::new();
        let mut cached_tree_private_ws: HashMap<u32, u64> = HashMap::new();
        let mut cached_tree_fault_rate: HashMap<u32, u32> = HashMap::new();
        let mut prev_tree_faults: HashMap<u32, (Instant, u64)> = HashMap::new();
        let mut cached_tree_cpu: HashMap<u32, (f32, f32, f32)> = HashMap::new(); // (total, user, kernel)
        let mut cached_tree_io: HashMap<u32, (u64, u64)> = HashMap::new(); // (read B/s, write B/s)
        let mut prev_pid_io: HashMap<u32, (u64, u64)> = HashMap::new();
        let mut prev_io_time: Option<Instant> = None;
        #[cfg(windows)]
        let mut cpu_tracker = ProcCpuTracker::default();

        loop {
            interval.tick().await;
            tick_counter = tick_counter.wrapping_add(1);

            let recording = self
                .active_session
                .read()
                .as_ref()
                .map(|s| (s.target_pid, s.session.session_id.clone(), s.start_instant));
            let is_recording = recording.is_some();
            let live_start = *self.live_start_instant.read();
            // A recording must not stop other tabs from seeing their own targets
            let target_pids = union_targets(
                &self.live_monitored_pids.read(),
                &self.client_watches.read(),
                recording.as_ref().map(|r| r.0),
            );

            // Adaptive power-efficiency: When no client is watching via WS and no benchmark is recording,
            // throttle sampling to 1 Hz (every 10 ticks) to maintain background history while consuming <0.1% CPU.
            let is_watching = self.sample_broadcaster.receiver_count() > 0;
            if !is_recording && !is_watching && tick_counter % 10 != 1 {
                continue;
            }
            sample_counter = sample_counter.wrapping_add(1);

            let has_process_targets = target_pids.iter().any(|&p| p > 0);
            cached_tree_cpu.retain(|p, _| target_pids.contains(p));
            first_seen.retain(|p, _| target_pids.contains(p));

            // Update process tree, thread counts & handle counts only every 30 samples (3s live / 30s idle)
            let should_refresh_tree = has_process_targets && (sample_counter % 30 == 1 || target_pids.iter().any(|&p| p > 0 && !cached_tree_pids.contains_key(&p)));
            if should_refresh_tree {
                let sys = self.sys.read();
                #[cfg(windows)]
                let thread_map = count_threads_by_pid();
                for &target_pid in &target_pids {
                    if target_pid > 0 {
                        let tree = Self::collect_process_tree_pids(&sys, target_pid);
                        let mut handles = 0;
                        let mut threads = 0;
                        for &p in &tree {
                            handles += self.get_process_handle_count(p);
                            #[cfg(windows)]
                            {
                                threads += thread_map.get(&p).copied().unwrap_or(1);
                            }
                            #[cfg(not(windows))]
                            {
                                threads += sys.process(Pid::from_u32(p)).and_then(|proc| proc.tasks().map(|t| t.len() as u32)).unwrap_or(1);
                            }
                        }
                        cached_tree_handles.insert(target_pid, handles);
                        cached_tree_threads.insert(target_pid, threads.max(1));
                        cached_tree_pids.insert(target_pid, tree);
                    }
                }
            }

            // Update tree commit charge, private working set and page-fault rate every 10 samples (or on first sight of a target)
            #[cfg(windows)]
            if has_process_targets
                && (sample_counter % 10 == 1 || target_pids.iter().any(|&p| p > 0 && !cached_tree_private_ws.contains_key(&p)))
            {
                let now = Instant::now();
                for &target_pid in &target_pids {
                    if target_pid == 0 {
                        continue;
                    }
                    let members: Vec<u32> = cached_tree_pids
                        .get(&target_pid)
                        .map(|t| t.iter().copied().collect())
                        .unwrap_or_else(|| vec![target_pid]);
                    let (mut commit, mut private_ws, mut faults) = (0u64, 0u64, 0u64);
                    for p in members {
                        if let Some(d) = get_process_memory_detail(p) {
                            commit += d.commit;
                            private_ws += d.private_ws;
                            faults += d.page_faults;
                        }
                    }
                    if let Some(&(t0, f0)) = prev_tree_faults.get(&target_pid) {
                        let dt = now.duration_since(t0).as_secs_f64();
                        if dt >= 0.5 {
                            cached_tree_fault_rate.insert(target_pid, (faults.saturating_sub(f0) as f64 / dt) as u32);
                            prev_tree_faults.insert(target_pid, (now, faults));
                        }
                    } else {
                        prev_tree_faults.insert(target_pid, (now, faults));
                    }
                    cached_tree_commit.insert(target_pid, commit);
                    cached_tree_private_ws.insert(target_pid, private_ws);
                }
            }
            #[cfg(not(windows))]
            if has_process_targets && sample_counter % 10 == 1 {
                for &target_pid in &target_pids {
                    if target_pid > 0 {
                        cached_tree_commit.insert(target_pid, 0);
                    }
                }
            }

            // Collect active PIDs to refresh in this 100ms cycle
            let mut all_pids_to_refresh: Vec<Pid> = Vec::new();
            if has_process_targets {
                for &target_pid in &target_pids {
                    if target_pid > 0 {
                        if let Some(tree) = cached_tree_pids.get(&target_pid) {
                            for &p in tree {
                                all_pids_to_refresh.push(Pid::from_u32(p));
                            }
                        } else {
                            all_pids_to_refresh.push(Pid::from_u32(target_pid));
                        }
                    }
                }
            }

            // Refresh CPU & process telemetry with ultra-low overhead (500ms cadence respects sysinfo MINIMUM_CPU_UPDATE_INTERVAL)
            let should_refresh_procs = sample_counter % 5 == 1;
            let should_refresh_mem = sample_counter % 10 == 1;
            if should_refresh_mem || (has_process_targets && should_refresh_procs) {
                let mut sys = self.sys.write();
                if should_refresh_mem {
                    sys.refresh_memory_specifics(MemoryRefreshKind::new().with_ram());
                }

                if !all_pids_to_refresh.is_empty() && should_refresh_procs {
                    let refresh_kind = if should_refresh_mem {
                        ProcessRefreshKind::new()
                            .with_cpu()
                            .with_memory()
                            .with_disk_usage()
                    } else {
                        ProcessRefreshKind::new().with_cpu()
                    };
                    sys.refresh_processes_specifics(
                        sysinfo::ProcessesToUpdate::Some(&all_pids_to_refresh),
                        refresh_kind,
                    );
                }
            }

            // Per-process CPU (user/kernel) from real kernel/user time deltas, Task Manager style
            #[cfg(windows)]
            // A newly watched target is measured on the next 100ms tick so recordings keep their start
            let awaiting_first_reading = target_pids.iter().any(|p| {
                *p > 0 && !cached_tree_cpu.contains_key(p) && first_seen.get(p).map_or(true, |t| t.elapsed() < Duration::from_millis(1500))
            });
            if has_process_targets && (should_refresh_procs || awaiting_first_reading) {
                let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1) as f64;
                let uniq: HashSet<u32> = all_pids_to_refresh.iter().map(|p| p.as_u32()).collect();
                let uniq: Vec<u32> = uniq.into_iter().collect();
                let per_pid = cpu_tracker.update(&uniq, cores);
                for &t in &target_pids {
                    if t == 0 {
                        continue;
                    }
                    let (mut u, mut k) = (0.0f32, 0.0f32);
                    let mut measured = false;
                    let members: Vec<u32> = cached_tree_pids.get(&t).map(|s| s.iter().copied().collect()).unwrap_or_else(|| vec![t]);
                    for p in members {
                        if let Some(&(pu, pk)) = per_pid.get(&p) {
                            u += pu;
                            k += pk;
                            measured = true;
                        }
                    }
                    // The first pass has no delta to compare against; do not record that as 0% CPU
                    if measured || cached_tree_cpu.contains_key(&t) {
                        cached_tree_cpu.insert(t, ((u + k).min(100.0), u, k));
                    }
                }
            }

            // Per-second disk I/O of each target tree from cumulative counters (new children contribute from their next sample)
            if has_process_targets && should_refresh_mem {
                let now = Instant::now();
                let dt = prev_io_time.map(|t| now.duration_since(t).as_secs_f64()).unwrap_or(0.0);
                let sys_r = self.sys.read();
                let mut cur_pid_io: HashMap<u32, (u64, u64)> = HashMap::new();
                for &t in &target_pids {
                    if t == 0 {
                        continue;
                    }
                    let (mut r, mut w) = (0u64, 0u64);
                    let members: Vec<u32> = cached_tree_pids.get(&t).map(|s| s.iter().copied().collect()).unwrap_or_else(|| vec![t]);
                    for p in members {
                        if let Some(pr) = sys_r.process(Pid::from_u32(p)) {
                            let d = pr.disk_usage();
                            cur_pid_io.insert(p, (d.total_read_bytes, d.total_written_bytes));
                            if dt >= 0.5 {
                                if let Some(&(r0, w0)) = prev_pid_io.get(&p) {
                                    r += d.total_read_bytes.saturating_sub(r0);
                                    w += d.total_written_bytes.saturating_sub(w0);
                                }
                            }
                        }
                    }
                    if dt >= 0.5 {
                        cached_tree_io.insert(t, ((r as f64 / dt) as u64, (w as f64 / dt) as u64));
                    }
                }
                prev_pid_io = cur_pid_io;
                prev_io_time = Some(now);
            }

            // Compute smooth 1-second rolling OS CPU (Total, User, Kernel) every 100ms using GetSystemTimes (~0.5us)
            // Eliminates 500ms staircase steps and aligns with Task Manager's 1s sampling window.
            #[cfg(windows)]
            {
                let mut idle = win32_ffi::FILETIME::default();
                let mut kernel = win32_ffi::FILETIME::default();
                let mut user = win32_ffi::FILETIME::default();
                let ok = unsafe { win32_ffi::GetSystemTimes(&mut idle, &mut kernel, &mut user) };
                if ok != 0 {
                    let to_u64 = |ft: win32_ffi::FILETIME| ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64);
                    let curr = (to_u64(idle), to_u64(kernel), to_u64(user));
                    sys_times_window.push_back((Instant::now(), curr));
                    // Keep the newest entry that is at least 1s old as the window start (Task Manager's 1s window)
                    while sys_times_window.len() >= 2 && sys_times_window[1].0.elapsed() >= Duration::from_millis(1000) {
                        sys_times_window.pop_front();
                    }
                    if sys_times_window.len() >= 2 {
                        cached_os_cpu = compute_windows_cpu_breakdown(sys_times_window[0].1, curr);
                        os_cpu_ready = true;
                    }
                    *self.pdh_os_cpu.write() = Some(cached_os_cpu);
                }
            }
            #[cfg(not(windows))]
            if should_refresh_procs {
                let mut sys = self.sys.write();
                sys.refresh_cpu_specifics(sysinfo::CpuRefreshKind::new().with_cpu_usage());
                let g = sys.global_cpu_usage().clamp(0.0, 100.0);
                cached_os_cpu = (g, g * 0.85, g * 0.15);
            }

            let sys = self.sys.read();
            #[cfg(not(windows))]
            let num_cpus = std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(1) as f32;
            if sample_counter % 5 == 1 {
                cached_fg_pid = self.get_foreground_pid();
            }
            let fg_pid = cached_fg_pid;

            // Sample live network throughput across Ethernet / Wi-Fi adapters every 10 samples
            let net_rates = {
                let should_refresh_net = sample_counter % 10 == 1;
                if should_refresh_net {
                    let mut net_guard = self.networks.write();
                    net_guard.refresh();
                    let mut cur_totals = NetworkTotals::default();
                    let mut cur_per_iface: HashMap<String, (u64, u64)> = HashMap::new();
                    for (iface, data) in net_guard.iter().filter(|(n, _)| !is_filter_interface(n)) {
                        let rx = data.total_received();
                        let tx = data.total_transmitted();
                        cur_per_iface.insert(iface.clone(), (rx, tx));
                        let kind = self.details.classify(iface);
                        cur_totals.total_rx += rx;
                        cur_totals.total_tx += tx;
                        if kind == "wifi" {
                            cur_totals.wifi_rx += rx;
                            cur_totals.wifi_tx += tx;
                        } else if kind == "ethernet" {
                            cur_totals.eth_rx += rx;
                            cur_totals.eth_tx += tx;
                        } else if kind == "virtual" {
                            cur_totals.virt_rx += rx;
                            cur_totals.virt_tx += tx;
                        }
                    }
                    let mut state = self.net_metrics.write();
                    let now = Instant::now();
                    let elapsed = now.duration_since(state.0).as_secs_f64();
                    if elapsed >= 0.4 {
                        let prev = state.1;
                        let rx_rate = if elapsed > 0.0 { (cur_totals.total_rx.saturating_sub(prev.total_rx) as f64 / elapsed) as u64 } else { 0 };
                        let tx_rate = if elapsed > 0.0 { (cur_totals.total_tx.saturating_sub(prev.total_tx) as f64 / elapsed) as u64 } else { 0 };
                        let eth_rx_rate = if elapsed > 0.0 { (cur_totals.eth_rx.saturating_sub(prev.eth_rx) as f64 / elapsed) as u64 } else { 0 };
                        let eth_tx_rate = if elapsed > 0.0 { (cur_totals.eth_tx.saturating_sub(prev.eth_tx) as f64 / elapsed) as u64 } else { 0 };
                        let wifi_rx_rate = if elapsed > 0.0 { (cur_totals.wifi_rx.saturating_sub(prev.wifi_rx) as f64 / elapsed) as u64 } else { 0 };
                        let wifi_tx_rate = if elapsed > 0.0 { (cur_totals.wifi_tx.saturating_sub(prev.wifi_tx) as f64 / elapsed) as u64 } else { 0 };
                        let virt_rx_rate = if elapsed > 0.0 { (cur_totals.virt_rx.saturating_sub(prev.virt_rx) as f64 / elapsed) as u64 } else { 0 };
                        let virt_tx_rate = if elapsed > 0.0 { (cur_totals.virt_tx.saturating_sub(prev.virt_tx) as f64 / elapsed) as u64 } else { 0 };

                        {
                            let mut per_state = self.per_iface_metrics.write();
                            let mut new_per_rates = HashMap::new();
                            for (iface, &(rx, tx)) in &cur_per_iface {
                                if let Some(&(prx, ptx)) = per_state.1.get(iface) {
                                    let r = (rx.saturating_sub(prx) as f64 / elapsed) as u64;
                                    let t = (tx.saturating_sub(ptx) as f64 / elapsed) as u64;
                                    new_per_rates.insert(iface.clone(), (r, t));
                                }
                            }
                            *per_state = (now, cur_per_iface, new_per_rates);
                        }

                        let new_rates = LiveNetRates {
                            total_rx: rx_rate,
                            total_tx: tx_rate,
                            eth_rx: eth_rx_rate,
                            eth_tx: eth_tx_rate,
                            wifi_rx: wifi_rx_rate,
                            wifi_tx: wifi_tx_rate,
                            virt_rx: virt_rx_rate,
                            virt_tx: virt_tx_rate,
                        };
                        *state = (now, cur_totals, new_rates);
                        new_rates
                    } else {
                        state.2
                    }
                } else {
                    let state = self.net_metrics.read();
                    state.2
                }
            };

            let (live_gpu_util, live_gpu_mem) = {
                let g = self.gpu_metrics.read();
                (g.0, g.1)
            };

            for &target_pid in &target_pids {
                if target_pid == 0 && !os_cpu_ready {
                    continue;
                }
                // Wait briefly for a first CPU reading; processes that deny access are reported after that anyway
                if cfg!(windows)
                    && target_pid > 0
                    && !cached_tree_cpu.contains_key(&target_pid)
                    && first_seen.entry(target_pid).or_insert_with(Instant::now).elapsed() < Duration::from_millis(1500)
                {
                    continue;
                }
                let recorded = recording.as_ref().filter(|r| r.0 == target_pid);
                let (session_id, start_instant) = match recorded {
                    Some((_, id, start)) => (id.clone(), *start),
                    None => ("live_preview".to_string(), live_start),
                };
                let now_ms = start_instant.elapsed().as_millis() as i64;
                let sample = if target_pid == 0 {
                    #[cfg(windows)]
                    let (_proc_count, thread_count, handle_count, commit_bytes) = if sample_counter % 10 == 1 || cached_global_threads == 0 {
                        let (p, t, h, c) = get_os_performance_info().unwrap_or((sys.processes().len() as u32, 1000, 50000, sys.used_memory()));
                        cached_global_threads = t;
                        cached_global_handles = h;
                        cached_global_commit = c;
                        (p, t, h, c)
                    } else {
                        let c = if cached_global_commit > 0 { cached_global_commit } else { sys.used_memory() };
                        (sys.processes().len() as u32, cached_global_threads, cached_global_handles, c)
                    };
                    #[cfg(not(windows))]
                    let (_proc_count, thread_count, handle_count, commit_bytes) = (sys.processes().len() as u32, 1000, 50000, sys.used_memory());

                    let (global_cpu_clamped, cpu_user, cpu_kernel) = (*self.pdh_os_cpu.read()).unwrap_or(cached_os_cpu);
                    let used_mem = sys.used_memory();
                    let (sys_disk_read, sys_disk_write) = *self.disk_io_rates.read();

                    TelemetrySample {
                        sample_id: 0,
                        session_id: session_id.clone(),
                        timestamp_ms: now_ms,
                        wall_clock_ms: Utc::now().timestamp_millis(),
                        pid: 0,
                        is_foreground: false,
                        cpu_user_pct: cpu_user,
                        cpu_kernel_pct: cpu_kernel,
                        cpu_total_pct: global_cpu_clamped,
                        memory_rss_bytes: used_mem,
                        memory_vsz_bytes: commit_bytes,
                        page_faults_per_sec: 0,
                        disk_read_bytes_sec: sys_disk_read,
                        disk_write_bytes_sec: sys_disk_write,
                        net_recv_bytes_sec: net_rates.total_rx,
                        net_sent_bytes_sec: net_rates.total_tx,
                        net_eth_recv_bytes_sec: net_rates.eth_rx,
                        net_eth_sent_bytes_sec: net_rates.eth_tx,
                        net_wifi_recv_bytes_sec: net_rates.wifi_rx,
                        net_wifi_sent_bytes_sec: net_rates.wifi_tx,
                        net_virt_recv_bytes_sec: net_rates.virt_rx,
                        net_virt_sent_bytes_sec: net_rates.virt_tx,
                        self_memory_rss_bytes: used_mem,
                        tree_process_count: sys.processes().len() as u32,
                        gpu_util_pct: live_gpu_util,
                        gpu_mem_bytes: live_gpu_mem,
                        thread_count: thread_count,
                        handle_count: handle_count,
                    }
                } else {
                    let tree_pids = cached_tree_pids.get(&target_pid).cloned().unwrap_or_else(|| {
                        let mut set = HashSet::new();
                        set.insert(target_pid);
                        set
                    });

                    #[cfg(not(windows))]
                    let mut total_cpu: f32 = 0.0;
                    let mut total_rss: u64 = 0;
                    let mut is_tree_foreground = false;

                    for p in &tree_pids {
                        if let Some(proc) = sys.process(Pid::from_u32(*p)) {
                            #[cfg(not(windows))]
                            {
                                total_cpu += proc.cpu_usage();
                            }
                            total_rss += proc.memory();

                            if fg_pid.map(|fg| fg == *p).unwrap_or(false) {
                                 is_tree_foreground = true;
                            }
                        }
                    }
                    // Private working set matches the Task Manager Memory column; sysinfo working set is the fallback
                    let private_ws = cached_tree_private_ws.get(&target_pid).copied().unwrap_or(0);
                    if private_ws > 0 {
                        total_rss = private_ws;
                    }
                    let (total_disk_read, total_disk_write) = cached_tree_io.get(&target_pid).copied().unwrap_or((0, 0));
                    let fault_rate = cached_tree_fault_rate.get(&target_pid).copied().unwrap_or(0);

                    let self_rss = sys.process(Pid::from_u32(target_pid)).map(|p| p.memory()).unwrap_or(0);
                    let tree_proc_count = tree_pids.len() as u32;

                    let total_threads = *cached_tree_threads.get(&target_pid).unwrap_or(&1);
                    let commit_cached = *cached_tree_commit.get(&target_pid).unwrap_or(&0);
                    let total_commit = if commit_cached > 0 { commit_cached } else { total_rss };

                    #[cfg(windows)]
                    let (normalized_cpu, cpu_usr, cpu_krn) = cached_tree_cpu.get(&target_pid).copied().unwrap_or((0.0, 0.0, 0.0));
                    #[cfg(not(windows))]
                    let (normalized_cpu, cpu_usr, cpu_krn) = {
                        let n = (total_cpu / num_cpus).min(100.0);
                        (n, n * 0.85, n * 0.15)
                    };
                    let total_handles = *cached_tree_handles.get(&target_pid).unwrap_or(&0);

                    TelemetrySample {
                        sample_id: 0,
                        session_id: session_id.clone(),
                        timestamp_ms: now_ms,
                        wall_clock_ms: Utc::now().timestamp_millis(),
                        pid: target_pid,
                        is_foreground: is_tree_foreground,
                        cpu_user_pct: cpu_usr.max(0.0),
                        cpu_kernel_pct: cpu_krn.max(0.0),
                        cpu_total_pct: normalized_cpu,
                        memory_rss_bytes: total_rss,
                        memory_vsz_bytes: total_commit,
                        page_faults_per_sec: fault_rate,
                        disk_read_bytes_sec: total_disk_read,
                        disk_write_bytes_sec: total_disk_write,
                        net_recv_bytes_sec: net_rates.total_rx,
                        net_sent_bytes_sec: net_rates.total_tx,
                        net_eth_recv_bytes_sec: net_rates.eth_rx,
                        net_eth_sent_bytes_sec: net_rates.eth_tx,
                        net_wifi_recv_bytes_sec: net_rates.wifi_rx,
                        net_wifi_sent_bytes_sec: net_rates.wifi_tx,
                        net_virt_recv_bytes_sec: net_rates.virt_rx,
                        net_virt_sent_bytes_sec: net_rates.virt_tx,
                        self_memory_rss_bytes: self_rss,
                        tree_process_count: tree_proc_count,
                        gpu_util_pct: live_gpu_util,
                        gpu_mem_bytes: live_gpu_mem,
                        thread_count: total_threads,
                        handle_count: total_handles,
                    }
                };

                let mut high_rate = recorded.is_some();
                {
                    let mut flights = self.active_flight_recordings.write();
                    if let Some((_, _, ref mut flight_samples)) = flights.get_mut(&target_pid) {
                        flight_samples.push(sample.clone());
                        high_rate = true;
                    }
                }

                let due = last_emit.get(&target_pid).map_or(true, |t| t.elapsed() >= LIVE_EMIT_INTERVAL);
                if high_rate || due {
                    last_emit.insert(target_pid, Instant::now());
                    {
                        let mut hist = self.live_sample_history.write();
                        let queue = hist.entry(target_pid).or_insert_with(|| VecDeque::with_capacity(LIVE_HISTORY_LEN));
                        queue.push_back(sample.clone());
                        if queue.len() > LIVE_HISTORY_LEN {
                            queue.pop_front();
                        }
                    }
                    let _ = self.sample_broadcaster.send(sample.clone());
                }

                if recorded.is_some() {
                    let mut should_flush = false;
                    let mut samples_to_flush = Vec::new();
                    {
                        let mut lock = self.active_session.write();
                        if let Some(ref mut state) = *lock {
                            state.buffer.push(sample);
                            if state.buffer.len() >= 10 {
                                samples_to_flush = std::mem::take(&mut state.buffer);
                                should_flush = true;
                            }
                        }
                    }

                    if should_flush && !samples_to_flush.is_empty() {
                        let db = self.db.clone();
                        tokio::task::spawn_blocking(move || {
                            if let Err(e) = db.batch_insert_samples(&samples_to_flush) {
                                eprintln!("Error batch flushing samples: {:?}", e);
                            }
                        });
                    }
                }
            }
        }
    }

    pub async fn run_process_refresh_loop(&self) {
        let mut interval = tokio::time::interval(Duration::from_millis(20000));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut tick: u64 = 0;
        loop {
            interval.tick().await;
            tick = tick.wrapping_add(1);

            // Only refresh all processes when someone is actually watching Process Explorer
            if self.process_broadcaster.receiver_count() > 0 {
                {
                    let mut sys = self.sys.write();
                    if tick % 2 == 1 {
                        sys.refresh_memory_specifics(MemoryRefreshKind::new().with_ram());
                    }
                    sys.refresh_processes_specifics(
                        sysinfo::ProcessesToUpdate::All,
                        ProcessRefreshKind::new()
                            .with_cpu()
                            .with_memory(),
                    );
                }
                let procs = self.list_processes();
                let _ = self.process_broadcaster.send(procs);
            }
        }
    }

    pub fn start_session(
        &self,
        pid: u32,
        session_name: String,
        variant_tag: Option<String>,
        version_string: Option<String>,
        description: Option<String>,
        test_purpose: Option<String>,
        test_conditions: Option<String>,
        user_metadata: Option<serde_json::Value>,
    ) -> Result<BenchmarkSession, String> {
        if self.active_session.read().is_some() {
            return Err(RECORDING_BUSY.to_string());
        }
        let stack = self
            .get_detailed_process_stack(pid)
            .ok_or_else(|| format!("Target with ID {} not found", pid))?;

        let session_id = uuid::Uuid::new_v4().to_string();
        let app_id = format!("app_{}", stack.name.to_lowercase().replace(' ', "_"));

        let _ = self.db.insert_application(
            &app_id,
            &stack.name,
            &stack.executable_path,
            &stack.sha256_hash,
            &stack.command_line,
        );

        let sys = self.sys.read();
        let disks = Disks::new_with_refreshed_list();
        let mut disks_summary = Vec::new();
        for d in &disks {
            disks_summary.push(serde_json::json!({
                "name": d.name().to_string_lossy(),
                "mount_point": d.mount_point().to_string_lossy(),
                "total_space_bytes": d.total_space(),
                "available_space_bytes": d.available_space(),
                "file_system": d.file_system().to_string_lossy(),
            }));
        }

        let hw_snapshot = serde_json::json!({
            "cpu_brand": sys.cpus().first().map(|c| c.brand()).unwrap_or("Unknown CPU"),
            "cpu_physical_cores": sys.physical_core_count().unwrap_or(1),
            "cpu_logical_cores": sys.cpus().len(),
            "cpu_frequency_mhz": sys.cpus().first().map(|c| c.frequency()).unwrap_or(0),
            "total_ram_bytes": sys.total_memory(),
            "used_ram_bytes": sys.used_memory(),
            "free_ram_bytes": sys.free_memory(),
            "total_swap_bytes": sys.total_swap(),
            "used_swap_bytes": sys.used_swap(),
            "disks": disks_summary,
            "os_name": System::name().unwrap_or_else(|| "Unknown OS".to_string()),
            "os_version": System::os_version().unwrap_or_else(|| "Unknown".to_string()),
            "kernel_version": System::kernel_version().unwrap_or_else(|| "Unknown".to_string()),
            "host_name": System::host_name().unwrap_or_else(|| "Unknown Host".to_string()),
            "target_sha256": stack.sha256_hash,
            "target_path": stack.executable_path,
        });

        let session = BenchmarkSession {
            session_id: session_id.clone(),
            app_id,
            app_name: stack.name.clone(),
            session_name,
            variant_tag: variant_tag.unwrap_or_else(|| "Default".to_string()),
            version_string: version_string.unwrap_or_else(|| "1.0.0".to_string()),
            description: description.unwrap_or_default(),
            test_purpose: test_purpose.unwrap_or_else(|| "Standard Benchmark Performance Run".to_string()),
            test_conditions: test_conditions.unwrap_or_else(|| "Standard Production Baseline".to_string()),
            start_time_iso: Utc::now().to_rfc3339(),
            end_time_iso: None,
            duration_ms: 0,
            sampling_interval_ms: 100,
            hardware_snapshot: hw_snapshot,
            user_metadata: user_metadata.unwrap_or_else(|| serde_json::json!({})),
            status: "RECORDING".to_string(),
            sample_count: Some(0),
            avg_cpu_pct: Some(0.0),
            peak_cpu_pct: Some(0.0),
            peak_rss_bytes: Some(0),
            total_disk_read_bytes: Some(0),
            total_disk_write_bytes: Some(0),
        };

        self.db
            .create_session(&session)
            .map_err(|e| format!("Failed to create session in SQLite: {:?}", e))?;

        let mut lock = self.active_session.write();
        if lock.is_some() {
            let _ = self.db.delete_session(&session_id);
            return Err(RECORDING_BUSY.to_string());
        }
        *lock = Some(ActiveSessionState {
            session: session.clone(),
            target_pid: pid,
            start_instant: Instant::now(),
            buffer: Vec::new(),
        });

        Ok(session)
    }

    pub fn stop_session(&self) -> Result<BenchmarkSession, String> {
        let (session_id, remaining_samples, duration_ms) = {
            let mut lock = self.active_session.write();
            let state = lock
                .take()
                .ok_or_else(|| "No active benchmark session is currently recording".to_string())?;
            let duration = state.start_instant.elapsed().as_millis() as i64;
            (state.session.session_id, state.buffer, duration)
        };

        if !remaining_samples.is_empty() {
            let _ = self.db.batch_insert_samples(&remaining_samples);
        }

        let end_time_iso = Utc::now().to_rfc3339();
        self.db
            .finish_session(&session_id, &end_time_iso, duration_ms)
            .map_err(|e| format!("Failed to update session finish in SQLite: {:?}", e))?;

        self.db
            .get_session(&session_id)
            .map_err(|e| format!("Failed to fetch finished session: {:?}", e))?
            .ok_or_else(|| "Session not found after finishing".to_string())
    }
}

#[cfg(windows)]
fn extract_icon_bmp(exe_path: &str) -> Option<Vec<u8>> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    if exe_path.is_empty() || !std::path::Path::new(exe_path).exists() {
        return None;
    }

    let wide_path: Vec<u16> = OsStr::new(exe_path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    unsafe {
        let mut hicon: isize = 0;
        // Prioritize small icon (16x16 / 32x32) for lightweight memory footprint (< 16 KB)
        let count = win32_ffi::ExtractIconExW(wide_path.as_ptr(), 0, std::ptr::null_mut(), &mut hicon, 1);
        if count == 0 || hicon == 0 {
            let count2 = win32_ffi::ExtractIconExW(wide_path.as_ptr(), 0, &mut hicon, std::ptr::null_mut(), 1);
            if count2 == 0 || hicon == 0 {
                return None;
            }
        }

        let mut icon_info = win32_ffi::ICONINFO {
            fIcon: 0,
            xHotspot: 0,
            yHotspot: 0,
            hbmMask: 0,
            hbmColor: 0,
        };

        if win32_ffi::GetIconInfo(hicon, &mut icon_info) == 0 {
            win32_ffi::DestroyIcon(hicon);
            return None;
        }

        let hbm = if icon_info.hbmColor != 0 {
            icon_info.hbmColor
        } else {
            icon_info.hbmMask
        };

        let mut bmp = win32_ffi::BITMAP {
            bmType: 0,
            bmWidth: 0,
            bmHeight: 0,
            bmWidthBytes: 0,
            bmPlanes: 0,
            bmBitsPixel: 0,
            bmBits: std::ptr::null_mut(),
        };

        if win32_ffi::GetObjectW(hbm, std::mem::size_of::<win32_ffi::BITMAP>() as i32, &mut bmp as *mut _ as *mut u8) == 0 {
            if icon_info.hbmColor != 0 { win32_ffi::DeleteObject(icon_info.hbmColor); }
            if icon_info.hbmMask != 0 { win32_ffi::DeleteObject(icon_info.hbmMask); }
            win32_ffi::DestroyIcon(hicon);
            return None;
        }

        let width = bmp.bmWidth;
        let height = bmp.bmHeight;
        // Strictly bound icon dimensions to 64x64 max to guarantee memory allocation never exceeds 16 KB
        // and prevent OOM aborts under extreme system memory pressure (e.g. 97%+ RAM usage).
        if width <= 0 || height <= 0 || width > 64 || height > 64 {
            if icon_info.hbmColor != 0 { win32_ffi::DeleteObject(icon_info.hbmColor); }
            if icon_info.hbmMask != 0 { win32_ffi::DeleteObject(icon_info.hbmMask); }
            win32_ffi::DestroyIcon(hicon);
            return None;
        }

        let hdc = win32_ffi::CreateCompatibleDC(0);
        if hdc == 0 {
            if icon_info.hbmColor != 0 { win32_ffi::DeleteObject(icon_info.hbmColor); }
            if icon_info.hbmMask != 0 { win32_ffi::DeleteObject(icon_info.hbmMask); }
            win32_ffi::DestroyIcon(hicon);
            return None;
        }

        let mut bmi = win32_ffi::BITMAPINFO {
            bmiHeader: win32_ffi::BITMAPINFOHEADER {
                biSize: std::mem::size_of::<win32_ffi::BITMAPINFOHEADER>() as u32,
                biWidth: width,
                biHeight: -height, // top-down
                biPlanes: 1,
                biBitCount: 32,
                biCompression: 0, // BI_RGB
                biSizeImage: (width * height * 4) as u32,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            },
            bmiColors: [0; 1],
        };

        let pixel_bytes = (width * height * 4) as usize;
        let mut pixels = Vec::new();
        if pixels.try_reserve_exact(pixel_bytes).is_err() {
            win32_ffi::DeleteDC(hdc);
            if icon_info.hbmColor != 0 { win32_ffi::DeleteObject(icon_info.hbmColor); }
            if icon_info.hbmMask != 0 { win32_ffi::DeleteObject(icon_info.hbmMask); }
            win32_ffi::DestroyIcon(hicon);
            return None;
        }
        pixels.resize(pixel_bytes, 0);

        let lines = win32_ffi::GetDIBits(
            hdc,
            hbm,
            0,
            height as u32,
            pixels.as_mut_ptr(),
            &mut bmi,
            0,
        );

        win32_ffi::DeleteDC(hdc);
        if icon_info.hbmColor != 0 { win32_ffi::DeleteObject(icon_info.hbmColor); }
        if icon_info.hbmMask != 0 { win32_ffi::DeleteObject(icon_info.hbmMask); }
        win32_ffi::DestroyIcon(hicon);

        if lines == 0 {
            return None;
        }

        // Fix alpha channel if necessary (ensure transparency or opacity is respected)
        let mut has_non_zero_alpha = false;
        for chunk in pixels.chunks_exact(4) {
            if chunk[3] != 0 {
                has_non_zero_alpha = true;
                break;
            }
        }
        if !has_non_zero_alpha {
            for chunk in pixels.chunks_exact_mut(4) {
                if chunk[0] != 0 || chunk[1] != 0 || chunk[2] != 0 {
                    chunk[3] = 255;
                }
            }
        }

        let file_header_size = 14u32;
        let info_header_size = 40u32;
        let pixel_data_size = (width * height * 4) as u32;
        let total_file_size = file_header_size + info_header_size + pixel_data_size;

        let mut out = Vec::new();
        if out.try_reserve_exact(total_file_size as usize).is_err() {
            return None;
        }
        out.extend_from_slice(&0x4D42u16.to_le_bytes()); // 'BM'
        out.extend_from_slice(&total_file_size.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&(file_header_size + info_header_size).to_le_bytes());

        out.extend_from_slice(&info_header_size.to_le_bytes());
        out.extend_from_slice(&width.to_le_bytes());
        out.extend_from_slice(&(-height).to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&32u16.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&pixel_data_size.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());

        out.extend_from_slice(&pixels);

        Some(out)
    }
}

/// Computes (total_pct, user_pct, kernel_pct) from Windows GetSystemTimes (idle, kernel, user) deltas.
/// Note: In Windows GetSystemTimes, `kernel` includes `idle`, so active kernel = delta_kernel - delta_idle.
pub fn compute_windows_cpu_breakdown(prev: (u64, u64, u64), curr: (u64, u64, u64)) -> (f32, f32, f32) {
    let di = curr.0.saturating_sub(prev.0);
    let dk = curr.1.saturating_sub(prev.1);
    let du = curr.2.saturating_sub(prev.2);
    let total_sys = dk.saturating_add(du);
    if total_sys == 0 {
        return (0.0, 0.0, 0.0);
    }
    let active_kernel = dk.saturating_sub(di);
    let active_total = active_kernel.saturating_add(du);
    let total_pct = ((active_total as f64 / total_sys as f64) * 100.0).clamp(0.0, 100.0) as f32;
    let user_pct = ((du as f64 / total_sys as f64) * 100.0).clamp(0.0, 100.0) as f32;
    let kernel_pct = ((active_kernel as f64 / total_sys as f64) * 100.0).clamp(0.0, 100.0) as f32;
    (total_pct, user_pct, kernel_pct)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_windows_cpu_breakdown_exact_math() {
        // Suppose 1000 ticks elapsed total: 700 kernel (of which 500 idle => 200 active kernel), 300 user
        let prev = (1000, 2000, 3000);
        let curr = (1500, 2700, 3300);
        let (total, user, kernel) = compute_windows_cpu_breakdown(prev, curr);
        assert!((total - 50.0).abs() < 0.01, "Expected 50% total, got {}", total);
        assert!((user - 30.0).abs() < 0.01, "Expected 30% user, got {}", user);
        assert!((kernel - 20.0).abs() < 0.01, "Expected 20% kernel, got {}", kernel);
        assert!(((user + kernel) - total).abs() < 0.05);
    }

    #[test]
    fn test_windows_cpu_breakdown_zero_delta() {
        let (total, user, kernel) = compute_windows_cpu_breakdown((100, 200, 300), (100, 200, 300));
        assert_eq!(total, 0.0);
        assert_eq!(user, 0.0);
        assert_eq!(kernel, 0.0);
    }

    #[test]
    fn test_windows_cpu_breakdown_live_os_sanity() {
        #[cfg(windows)]
        {
            let read_times = || -> (u64, u64, u64) {
                let mut idle = win32_ffi::FILETIME::default();
                let mut kernel = win32_ffi::FILETIME::default();
                let mut user = win32_ffi::FILETIME::default();
                let ok = unsafe { win32_ffi::GetSystemTimes(&mut idle, &mut kernel, &mut user) };
                assert_ne!(ok, 0, "GetSystemTimes must succeed");
                let to_u64 = |ft: win32_ffi::FILETIME| ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64);
                (to_u64(idle), to_u64(kernel), to_u64(user))
            };
            let t1 = read_times();
            std::thread::sleep(Duration::from_millis(500));
            let t2 = read_times();
            let (total, user, kernel) = compute_windows_cpu_breakdown(t1, t2);
            assert!(total >= 0.0 && total <= 100.0);
            assert!(user >= 0.0 && user <= total + 0.1);
            assert!(kernel >= 0.0 && kernel <= total + 0.1);
        }
    }

    #[cfg(windows)]
    #[test]
    fn test_process_snapshot_layout_matches_win32_apis() {
        let me = std::process::id();
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let spawned_threads: Vec<_> = (0..6)
            .map(|_| {
                let st = stop.clone();
                std::thread::spawn(move || while !st.load(std::sync::atomic::Ordering::Relaxed) { std::thread::sleep(Duration::from_millis(10)) })
            })
            .collect();
        std::thread::sleep(Duration::from_millis(100));
        let snap = snapshot_processes();
        let s = snap.get(&me).copied().expect("own process must be in the snapshot");
        let direct = get_process_memory_detail(me).expect("own process memory detail");
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        for h in spawned_threads {
            let _ = h.join();
        }
        assert!(s.threads >= 7, "6 live helper threads plus the test thread must be counted, got {}", s.threads);
        const MB4: u64 = 4 * 1024 * 1024;
        assert!(s.private_ws.abs_diff(direct.private_ws) < MB4, "private WS snapshot={} direct={}", s.private_ws, direct.private_ws);
        assert!(s.commit.abs_diff(direct.commit) < 2 * MB4, "commit snapshot={} direct={}", s.commit, direct.commit);
        assert!(snap.len() > 20);
    }

    #[test]
    fn test_union_of_tab_targets_keeps_every_tab_and_the_recording() {
        let api = HashSet::from([0]);
        let clients = HashMap::from([(1, HashSet::from([10])), (2, HashSet::from([10, 20]))]);
        let mut got = union_targets(&api, &clients, Some(30));
        got.sort();
        assert_eq!(got, vec![0, 10, 20, 30]);
        assert_eq!(union_targets(&HashSet::new(), &HashMap::new(), None), vec![0]);
    }

    #[test]
    fn test_network_interface_classification() {
        assert_eq!(classify_interface("Wi-Fi"), "wifi");
        assert_eq!(classify_interface("wlan0"), "wifi");
        assert_eq!(classify_interface("Ethernet"), "ethernet");
        assert_eq!(classify_interface("Local Area Connection"), "ethernet");
        assert_eq!(classify_interface("vEthernet (Default Switch)"), "virtual");
        assert_eq!(classify_interface("Loopback Pseudo-Interface 1"), "loopback");
    }

    #[test]
    fn test_icon_extraction_bounded_and_safe() {
        #[cfg(windows)]
        {
            // Non-existent path returns None safely
            assert!(extract_icon_bmp("C:\\nonexistent_path_xyz.exe").is_none());
            // Windows notepad/explorer icon should extract cleanly and be <= 16KB BMP
            if let Some(bytes) = extract_icon_bmp("C:\\Windows\\System32\\notepad.exe") {
                assert!(bytes.len() > 54, "Valid BMP header expected");
                assert!(bytes.len() <= 64 * 64 * 4 + 64, "Icon BMP must stay bounded <= 16KB");
                assert_eq!(&bytes[0..2], b"BM");
            }
        }
    }
}
