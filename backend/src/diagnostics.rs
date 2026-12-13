//! Crash capture (attach as debugger, dump on unhandled exception) and memory snapshots for leak hunting.
use chrono::Utc;
use parking_lot::Mutex;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};

#[derive(Serialize, Clone, Default)]
pub struct StackFrame {
    pub address: String,
    pub module: String,
    pub module_offset: String,
    pub symbol: String,
}

#[derive(Serialize, Clone, Default)]
pub struct CrashReport {
    pub time_iso: String,
    pub exception_code: String,
    pub exception_name: String,
    /// What the faulting instruction was doing, for access violations.
    pub detail: String,
    pub thread_id: u32,
    pub location: StackFrame,
    pub stack: Vec<StackFrame>,
    pub dump_file: String,
    pub dump_path: String,
}

#[derive(Serialize, Clone, Default)]
pub struct CrashWatch {
    /// "watching", "crashed", "exited", "stopped" or "failed"
    pub state: String,
    pub message: String,
    pub exit_code: Option<u32>,
    pub report: Option<CrashReport>,
}

#[derive(Serialize, Clone, Default)]
pub struct MemorySnapshot {
    pub time_iso: String,
    pub pid: u32,
    pub private_bytes: u64,
    pub working_set_bytes: u64,
    /// Committed private regions: heaps, stacks and other allocations. Leaks usually grow here.
    pub private_committed_bytes: u64,
    pub image_committed_bytes: u64,
    pub mapped_committed_bytes: u64,
    pub private_regions: u32,
    pub threads: u32,
    pub handles: u32,
    pub gdi_objects: u32,
    pub user_objects: u32,
}

pub fn exception_name(code: u32) -> &'static str {
    match code {
        0xC000_0005 => "Access violation",
        0xC000_00FD => "Stack overflow",
        0xC000_0409 => "Fail fast (stack buffer check or abort)",
        0xC000_0374 => "Heap corruption",
        0xC000_001D => "Illegal instruction",
        0xC000_0094 => "Integer divide by zero",
        0xC000_0096 => "Privileged instruction",
        0xE06D_7363 => "Unhandled C++ exception",
        0xE043_4352 => "Unhandled .NET exception",
        0x8000_0003 => "Breakpoint",
        _ => "Unhandled exception",
    }
}

fn access_detail(code: u32, parameters: &[u64]) -> String {
    if code != 0xC000_0005 || parameters.len() < 2 {
        return String::new();
    }
    let verb = match parameters[0] {
        0 => "reading",
        1 => "writing",
        8 => "executing",
        _ => "accessing",
    };
    let null = if parameters[1] < 0x10000 { " (null pointer)" } else { "" };
    format!("Failed {} address 0x{:X}{}", verb, parameters[1], null)
}

struct Watch {
    status: Arc<Mutex<CrashWatch>>,
    stop: Arc<AtomicBool>,
}

fn watches() -> &'static Mutex<HashMap<u32, Watch>> {
    static WATCHES: OnceLock<Mutex<HashMap<u32, Watch>>> = OnceLock::new();
    WATCHES.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn crash_watch_status(pid: u32) -> Option<CrashWatch> {
    watches().lock().get(&pid).map(|w| w.status.lock().clone())
}

pub fn stop_crash_watch(pid: u32) -> Option<CrashWatch> {
    let map = watches().lock();
    let watch = map.get(&pid)?;
    watch.stop.store(true, Ordering::SeqCst);
    let mut status = watch.status.lock();
    if status.state == "watching" {
        status.state = "stopped".into();
        status.message = "Stopped watching. The process was left running.".into();
    }
    Some(status.clone())
}

/// Attaches to `pid` as a debugger on a dedicated thread. Returns once the attach succeeded or failed.
pub fn start_crash_watch(pid: u32) -> Result<CrashWatch, String> {
    if pid == 0 || pid == std::process::id() {
        return Err("Choose a process other than TraceBench itself.".into());
    }
    let mut map = watches().lock();
    if map.get(&pid).is_some_and(|w| w.status.lock().state == "watching") {
        return Err("This process is already being watched.".into());
    }
    let status = Arc::new(Mutex::new(CrashWatch {
        state: "watching".into(),
        message: "Attached. A dump is written if the process hits an unhandled exception.".into(),
        ..Default::default()
    }));
    let stop = Arc::new(AtomicBool::new(false));
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    imp::spawn_watcher(pid, status.clone(), stop.clone(), ready_tx)?;
    ready_rx.recv_timeout(std::time::Duration::from_secs(10)).map_err(|_| "Timed out attaching to the process".to_string())??;
    let now = status.lock().clone();
    map.insert(pid, Watch { status, stop });
    Ok(now)
}

pub fn memory_snapshot(pid: u32) -> Result<MemorySnapshot, String> {
    let mut snapshot = imp::memory_snapshot(pid)?;
    snapshot.pid = pid;
    snapshot.time_iso = Utc::now().to_rfc3339();
    Ok(snapshot)
}

#[cfg(not(windows))]
mod imp {
    use super::*;

    pub fn spawn_watcher(_: u32, _: Arc<Mutex<CrashWatch>>, _: Arc<AtomicBool>, _: std::sync::mpsc::Sender<Result<(), String>>) -> Result<(), String> {
        Err("Crash capture is only available on Windows.".into())
    }

    pub fn memory_snapshot(_: u32) -> Result<MemorySnapshot, String> {
        Err("Memory snapshots are only available on Windows.".into())
    }
}

#[cfg(windows)]
#[allow(non_snake_case)]
mod imp {
    use super::*;
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> isize;
        fn OpenThread(access: u32, inherit: i32, tid: u32) -> isize;
        fn CloseHandle(h: isize) -> i32;
        fn DebugActiveProcess(pid: u32) -> i32;
        fn DebugActiveProcessStop(pid: u32) -> i32;
        fn DebugSetProcessKillOnExit(kill: i32) -> i32;
        fn WaitForDebugEvent(event: *mut DebugEvent, ms: u32) -> i32;
        fn ContinueDebugEvent(pid: u32, tid: u32, status: u32) -> i32;
        fn GetThreadContext(thread: isize, context: *mut Context) -> i32;
        fn GetLastError() -> u32;
        fn VirtualQueryEx(process: isize, address: usize, info: *mut MemoryBasicInformation, len: usize) -> usize;
        fn GetProcessHandleCount(process: isize, count: *mut u32) -> i32;
        fn K32GetProcessMemoryInfo(process: isize, counters: *mut MemoryCounters, cb: u32) -> i32;
        fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> isize;
        fn Module32FirstW(snapshot: isize, entry: *mut ModuleEntry) -> i32;
        fn Module32NextW(snapshot: isize, entry: *mut ModuleEntry) -> i32;
        fn Thread32First(snapshot: isize, entry: *mut ThreadEntry) -> i32;
        fn Thread32Next(snapshot: isize, entry: *mut ThreadEntry) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetGuiResources(process: isize, flags: u32) -> u32;
    }

    #[link(name = "dbghelp")]
    extern "system" {
        fn MiniDumpWriteDump(process: isize, pid: u32, file: isize, kind: u32, exception: *const c_void, user: *const c_void, callback: *const c_void) -> i32;
        fn SymSetOptions(options: u32) -> u32;
        fn SymInitializeW(process: isize, path: *const u16, invade: i32) -> i32;
        fn SymCleanup(process: isize) -> i32;
        fn SymFromAddr(process: isize, address: u64, displacement: *mut u64, symbol: *mut u8) -> i32;
        fn SymFunctionTableAccess64(process: isize, address: u64) -> *mut c_void;
        fn SymGetModuleBase64(process: isize, address: u64) -> u64;
        fn StackWalk64(
            machine: u32,
            process: isize,
            thread: isize,
            frame: *mut u8,
            context: *mut Context,
            read_memory: *const c_void,
            function_table: unsafe extern "system" fn(isize, u64) -> *mut c_void,
            module_base: unsafe extern "system" fn(isize, u64) -> u64,
            translate: *const c_void,
        ) -> i32;
    }

    /// DEBUG_EVENT (x64): three u32 ids, then an 8-byte aligned union of 160 bytes.
    #[repr(C)]
    struct DebugEvent {
        code: u32,
        pid: u32,
        tid: u32,
        _pad: u32,
        data: [u64; 20],
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct ExceptionRecord {
        code: u32,
        flags: u32,
        record: usize,
        address: usize,
        parameter_count: u32,
        _pad: u32,
        parameters: [u64; 15],
    }

    #[repr(C, align(16))]
    struct Context {
        bytes: [u8; 1232],
    }

    impl Context {
        fn register(&self, offset: usize) -> u64 {
            u64::from_le_bytes(self.bytes[offset..offset + 8].try_into().unwrap_or_default())
        }
    }

    #[repr(C)]
    struct ExceptionPointers {
        record: *const ExceptionRecord,
        context: *const Context,
    }

    #[repr(C, packed(4))]
    struct ExceptionInformation {
        thread_id: u32,
        pointers: *const ExceptionPointers,
        client_pointers: i32,
    }

    #[repr(C)]
    struct MemoryBasicInformation {
        base: usize,
        allocation_base: usize,
        allocation_protect: u32,
        partition: u16,
        region_size: usize,
        state: u32,
        protect: u32,
        kind: u32,
    }

    #[repr(C)]
    struct MemoryCounters {
        cb: u32,
        page_fault_count: u32,
        peak_working_set: usize,
        working_set: usize,
        quota: [usize; 4],
        pagefile: usize,
        peak_pagefile: usize,
        private_usage: usize,
    }

    #[repr(C)]
    struct ModuleEntry {
        size: u32,
        module_id: u32,
        pid: u32,
        usage: u32,
        process_usage: u32,
        base: *mut u8,
        base_size: u32,
        handle: isize,
        name: [u16; 256],
        path: [u16; 260],
    }

    #[repr(C)]
    struct ThreadEntry {
        size: u32,
        usage: u32,
        thread_id: u32,
        owner: u32,
        base_priority: i32,
        delta_priority: i32,
        flags: u32,
    }

    struct Handle(isize);
    impl Drop for Handle {
        fn drop(&mut self) {
            if self.0 != 0 && self.0 != -1 {
                unsafe { CloseHandle(self.0) };
            }
        }
    }

    const DBG_CONTINUE: u32 = 0x0001_0002;
    const DBG_EXCEPTION_NOT_HANDLED: u32 = 0x8001_0001;

    fn modules(pid: u32) -> Vec<(u64, u64, String)> {
        let mut out = Vec::new();
        unsafe {
            let snap = Handle(CreateToolhelp32Snapshot(0x8 | 0x10, pid));
            if snap.0 == -1 {
                return out;
            }
            let mut entry: ModuleEntry = std::mem::zeroed();
            entry.size = std::mem::size_of::<ModuleEntry>() as u32;
            let mut ok = Module32FirstW(snap.0, &mut entry);
            while ok != 0 {
                let len = entry.name.iter().position(|&c| c == 0).unwrap_or(entry.name.len());
                out.push((entry.base as u64, entry.base_size as u64, String::from_utf16_lossy(&entry.name[..len])));
                ok = Module32NextW(snap.0, &mut entry);
            }
        }
        out
    }

    fn describe(process: isize, modules: &[(u64, u64, String)], address: u64) -> StackFrame {
        let (module, module_offset) = modules
            .iter()
            .find(|(base, size, _)| address >= *base && address < base + size)
            .map(|(base, _, name)| (name.clone(), format!("+0x{:X}", address - base)))
            .unwrap_or_else(|| ("unknown module".into(), String::new()));
        // SYMBOL_INFO: SizeOfStruct at 0, NameLen at 76, MaxNameLen at 80, Name at 84
        let mut symbol_info = [0u64; 75];
        let bytes = symbol_info.as_mut_ptr() as *mut u8;
        let mut displacement = 0u64;
        let symbol = unsafe {
            std::ptr::write(bytes as *mut u32, 88);
            std::ptr::write(bytes.add(80) as *mut u32, 500);
            if SymFromAddr(process, address, &mut displacement, bytes) != 0 {
                let len = (std::ptr::read(bytes.add(76) as *const u32) as usize).min(499);
                let name = String::from_utf8_lossy(std::slice::from_raw_parts(bytes.add(84), len)).to_string();
                // Without a PDB, dbghelp names the nearest export; far from it that is a different function
                let exported_only = std::ptr::read(bytes.add(40) as *const u32) & 0x200 != 0;
                if exported_only && displacement > 0x400 {
                    String::new()
                } else {
                    format!("{}+0x{:X}", name, displacement)
                }
            } else {
                String::new()
            }
        };
        StackFrame { address: format!("0x{:X}", address), module, module_offset, symbol }
    }

    /// Walks the faulting thread while the process is stopped at the exception.
    fn walk_stack(process: isize, thread: isize, context: &Context, modules: &[(u64, u64, String)]) -> Vec<StackFrame> {
        let mut working = Context { bytes: context.bytes };
        // STACKFRAME64: AddrPC at 0, AddrFrame at 32, AddrStack at 48; each is {offset u64, segment u16, mode u32}
        let mut frame = [0u64; 64];
        let bytes = frame.as_mut_ptr() as *mut u8;
        let mut out = Vec::new();
        unsafe {
            for (offset, value) in [(0usize, context.register(0xF8)), (32, context.register(0xA0)), (48, context.register(0x98))] {
                std::ptr::write(bytes.add(offset) as *mut u64, value);
                std::ptr::write(bytes.add(offset + 12) as *mut u32, 3); // AddrModeFlat
            }
            while out.len() < 48 {
                let ok = StackWalk64(0x8664, process, thread, bytes, &mut working, std::ptr::null(), SymFunctionTableAccess64, SymGetModuleBase64, std::ptr::null());
                let pc = std::ptr::read(bytes as *const u64);
                if ok == 0 || pc == 0 {
                    break;
                }
                out.push(describe(process, modules, pc));
            }
        }
        out
    }

    fn capture(pid: u32, tid: u32, process: isize, record: &ExceptionRecord) -> CrashReport {
        let thread = Handle(unsafe { OpenThread(0x001F_FFFF, 0, tid) });
        let mut context = Context { bytes: [0; 1232] };
        context.bytes[0x30..0x34].copy_from_slice(&0x0010_000Bu32.to_le_bytes()); // CONTEXT_AMD64 | CONTEXT_FULL
        unsafe { GetThreadContext(thread.0, &mut context) };

        let modules = modules(pid);
        unsafe {
            SymSetOptions(0x2 | 0x4); // undecorated names, deferred loads
            SymInitializeW(process, std::ptr::null(), 1);
        }
        let location = describe(process, &modules, record.address as u64);
        let stack = walk_stack(process, thread.0, &context, &modules);
        unsafe { SymCleanup(process) };

        let _ = std::fs::create_dir_all("dumps");
        let filename = format!("crash_{}_{}.dmp", pid, Utc::now().format("%Y%m%d_%H%M%S"));
        let path = std::path::Path::new("dumps").join(&filename);
        let mut dump_file = String::new();
        if let Ok(file) = std::fs::File::create(&path) {
            let pointers = ExceptionPointers { record, context: &context };
            let info = ExceptionInformation { thread_id: tid, pointers: &pointers, client_pointers: 0 };
            // data segments, handle data, unloaded modules, indirectly referenced memory, memory map, thread info
            let kind = 0x1 | 0x4 | 0x20 | 0x40 | 0x800 | 0x1000;
            let ok = unsafe { MiniDumpWriteDump(process, pid, file.as_raw_handle() as isize, kind, &info as *const ExceptionInformation as *const c_void, std::ptr::null(), std::ptr::null()) };
            if ok != 0 {
                dump_file = filename;
            }
        }
        let parameters = &record.parameters[..(record.parameter_count as usize).min(15)];
        let report = CrashReport {
            time_iso: Utc::now().to_rfc3339(),
            exception_code: format!("0x{:08X}", record.code),
            exception_name: exception_name(record.code).into(),
            detail: access_detail(record.code, parameters),
            thread_id: tid,
            location,
            stack,
            dump_path: if dump_file.is_empty() {
                String::new()
            } else {
                std::fs::canonicalize(&path).map(|p| p.to_string_lossy().trim_start_matches(r"\\?\").to_string()).unwrap_or_default()
            },
            dump_file,
        };
        if let Ok(json) = serde_json::to_string_pretty(&report) {
            let _ = std::fs::write(path.with_extension("json"), json);
        }
        report
    }

    pub fn spawn_watcher(
        pid: u32,
        status: Arc<Mutex<CrashWatch>>,
        stop: Arc<AtomicBool>,
        ready: std::sync::mpsc::Sender<Result<(), String>>,
    ) -> Result<(), String> {
        // Debug events are delivered only to the thread that attached, so attach and wait on the same thread
        std::thread::Builder::new()
            .name("tb-crash-watch".into())
            .spawn(move || unsafe {
                let process = Handle(OpenProcess(0x001F_FFFF, 0, pid));
                let step = if process.0 == 0 {
                    Some("open the process")
                } else if DebugActiveProcess(pid) == 0 {
                    Some("attach the debugger")
                } else {
                    None
                };
                if let Some(step) = step {
                    let code = GetLastError();
                    let why = if code == 5 {
                        "access denied. It may already have a debugger, or be elevated (then run TraceBench as Administrator)"
                    } else {
                        "see the Windows error code"
                    };
                    let _ = ready.send(Err(format!("Could not {step} for PID {pid}: {why} (error {code}).")));
                    return;
                }
                DebugSetProcessKillOnExit(0);
                let _ = ready.send(Ok(()));

                let mut event: DebugEvent = std::mem::zeroed();
                let mut seen_attach_breakpoint = false;
                loop {
                    if WaitForDebugEvent(&mut event, 200) == 0 {
                        if stop.load(Ordering::SeqCst) {
                            DebugActiveProcessStop(pid);
                            return;
                        }
                        continue;
                    }
                    let mut reply = DBG_CONTINUE;
                    match event.code {
                        // exception
                        1 => {
                            let record = std::ptr::read(event.data.as_ptr() as *const ExceptionRecord);
                            let first_chance = event.data[19] as u32 != 0;
                            if record.code == 0x8000_0003 && !seen_attach_breakpoint {
                                seen_attach_breakpoint = true;
                            } else {
                                // first chance: let the program's own handlers try
                                reply = DBG_EXCEPTION_NOT_HANDLED;
                                if !first_chance && status.lock().report.is_none() {
                                    let report = capture(pid, event.tid, process.0, &record);
                                    let mut s = status.lock();
                                    s.state = "crashed".into();
                                    s.message = if report.dump_file.is_empty() {
                                        "Crash recorded, but the dump file could not be written.".into()
                                    } else {
                                        "Crash captured.".into()
                                    };
                                    s.report = Some(report);
                                }
                            }
                        }
                        // process or DLL loaded: the file handle is ours to close
                        3 | 6 => {
                            CloseHandle(event.data[0] as isize);
                        }
                        // process exited
                        5 => {
                            let exit_code = event.data[0] as u32;
                            let mut s = status.lock();
                            s.exit_code = Some(exit_code);
                            if s.report.is_none() {
                                s.state = "exited".into();
                                s.message = format!("The process exited with code {exit_code} (0x{exit_code:08X}) without an unhandled exception.");
                            }
                            drop(s);
                            ContinueDebugEvent(event.pid, event.tid, DBG_CONTINUE);
                            return;
                        }
                        _ => {}
                    }
                    ContinueDebugEvent(event.pid, event.tid, reply);
                    if stop.load(Ordering::SeqCst) {
                        DebugActiveProcessStop(pid);
                        return;
                    }
                }
            })
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    pub fn memory_snapshot(pid: u32) -> Result<MemorySnapshot, String> {
        let process = Handle(unsafe { OpenProcess(0x0400 | 0x0010, 0, pid) });
        if process.0 == 0 {
            return Err(format!("Cannot read PID {pid}: the process is gone or protected."));
        }
        let mut s = MemorySnapshot::default();
        unsafe {
            let mut counters: MemoryCounters = std::mem::zeroed();
            counters.cb = std::mem::size_of::<MemoryCounters>() as u32;
            if K32GetProcessMemoryInfo(process.0, &mut counters, counters.cb) != 0 {
                s.private_bytes = counters.private_usage as u64;
                s.working_set_bytes = counters.working_set as u64;
            }
            let mut address = 0usize;
            let mut info: MemoryBasicInformation = std::mem::zeroed();
            while VirtualQueryEx(process.0, address, &mut info, std::mem::size_of::<MemoryBasicInformation>()) != 0 {
                if info.state == 0x1000 {
                    let size = info.region_size as u64;
                    match info.kind {
                        0x20000 => {
                            s.private_committed_bytes += size;
                            s.private_regions += 1;
                        }
                        0x100_0000 => s.image_committed_bytes += size,
                        _ => s.mapped_committed_bytes += size,
                    }
                }
                match info.base.checked_add(info.region_size) {
                    Some(next) if next > address => address = next,
                    _ => break,
                }
            }
            GetProcessHandleCount(process.0, &mut s.handles);
            s.gdi_objects = GetGuiResources(process.0, 0);
            s.user_objects = GetGuiResources(process.0, 1);

            let snap = Handle(CreateToolhelp32Snapshot(0x4, 0));
            let mut entry: ThreadEntry = std::mem::zeroed();
            entry.size = std::mem::size_of::<ThreadEntry>() as u32;
            let mut ok = Thread32First(snap.0, &mut entry);
            while ok != 0 {
                if entry.owner == pid {
                    s.threads += 1;
                }
                ok = Thread32Next(snap.0, &mut entry);
            }
        }
        Ok(s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explains_access_violations() {
        assert_eq!(access_detail(0xC000_0005, &[1, 0]), "Failed writing address 0x0 (null pointer)");
        assert_eq!(access_detail(0xC000_0005, &[0, 0x7FF0_0000]), "Failed reading address 0x7FF00000");
        assert_eq!(access_detail(0xC000_00FD, &[0, 0]), "");
        assert_eq!(exception_name(0xC000_0409), "Fail fast (stack buffer check or abort)");
    }

    #[cfg(windows)]
    #[test]
    fn memory_snapshot_sees_a_new_allocation_and_handles() {
        let before = memory_snapshot(std::process::id()).unwrap();
        let block = std::hint::black_box(vec![7u8; 64 << 20]);
        let files: Vec<_> = (0..40).map(|_| std::fs::File::open(std::env::current_exe().unwrap()).unwrap()).collect();
        let after = memory_snapshot(std::process::id()).unwrap();
        assert!(after.private_committed_bytes >= before.private_committed_bytes + (60 << 20), "64 MB must show as private memory");
        assert!(after.handles >= before.handles + 30, "open files must show as handles");
        assert!(after.threads >= 1 && after.private_bytes > 0);
        drop((block, files));
    }
}
