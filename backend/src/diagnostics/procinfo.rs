//! Facts about one process tree that the live stream does not carry.
use serde::Serialize;

#[derive(Serialize, Default)]
pub struct ProcessFacts {
    pub processes: u32,
    /// Totals over the processes that are running now; time spent by exited children is not included.
    pub cpu_user_secs: f64,
    pub cpu_kernel_secs: f64,
    pub working_set_bytes: u64,
    pub page_faults: u64,
    pub read_bytes: u64,
    pub written_bytes: u64,
    pub started_ms: i64,
    pub uptime_secs: u64,
    /// The fields below describe the main process; absent when Windows does not allow reading them.
    pub priority: Option<String>,
    pub allowed_processors: Option<u32>,
    pub session_id: Option<u32>,
    pub peak_working_set_bytes: Option<u64>,
    pub peak_commit_bytes: Option<u64>,
    pub paged_pool_bytes: Option<u64>,
    pub nonpaged_pool_bytes: Option<u64>,
    pub read_ops: Option<u64>,
    pub write_ops: Option<u64>,
    pub gdi_objects: Option<u32>,
    pub user_objects: Option<u32>,
}

#[cfg(not(windows))]
pub fn process_facts(_pid: u32) -> Option<ProcessFacts> {
    None
}

#[cfg(windows)]
pub use win::process_facts;

#[cfg(windows)]
mod win {
    use super::ProcessFacts;
    use crate::telemetry::proctree::{snapshot_processes, tree_of};

    #[repr(C)]
    #[derive(Default)]
    struct MemoryCounters {
        cb: u32,
        page_fault_count: u32,
        peak_working_set: usize,
        working_set: usize,
        /// peak paged, paged, peak non-paged, non-paged pool
        quota: [usize; 4],
        pagefile: usize,
        peak_pagefile: usize,
        private_usage: usize,
    }

    #[repr(C)]
    #[derive(Default)]
    struct IoCounters {
        read_ops: u64,
        write_ops: u64,
        other_ops: u64,
        read_bytes: u64,
        write_bytes: u64,
        other_bytes: u64,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> isize;
        fn CloseHandle(handle: isize) -> i32;
        fn GetPriorityClass(process: isize) -> u32;
        fn GetProcessAffinityMask(process: isize, process_mask: *mut usize, system_mask: *mut usize) -> i32;
        fn GetProcessIoCounters(process: isize, counters: *mut IoCounters) -> i32;
        fn ProcessIdToSessionId(pid: u32, session: *mut u32) -> i32;
        fn K32GetProcessMemoryInfo(process: isize, counters: *mut MemoryCounters, cb: u32) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetGuiResources(process: isize, flags: u32) -> u32;
    }

    const QUERY_LIMITED: u32 = 0x1000;
    const QUERY: u32 = 0x0400;
    /// 100ns ticks between 1601 and 1970.
    const EPOCH_OFFSET: i64 = 116_444_736_000_000_000;

    fn priority_name(class: u32) -> Option<&'static str> {
        match class {
            0x40 => Some("Low"),
            0x4000 => Some("Below normal"),
            0x20 => Some("Normal"),
            0x8000 => Some("Above normal"),
            0x80 => Some("High"),
            0x100 => Some("Realtime"),
            _ => None,
        }
    }

    pub fn process_facts(pid: u32) -> Option<ProcessFacts> {
        let snapshot = snapshot_processes();
        let root = *snapshot.get(&pid)?;
        let mut facts = ProcessFacts::default();
        for p in tree_of(pid, &snapshot).iter().filter_map(|p| snapshot.get(p)) {
            facts.processes += 1;
            facts.cpu_user_secs += p.user as f64 / 1e7;
            facts.cpu_kernel_secs += p.kernel as f64 / 1e7;
            facts.working_set_bytes += p.working_set;
            facts.page_faults += p.page_faults as u64;
            facts.read_bytes += p.read;
            facts.written_bytes += p.written;
        }
        if root.created > EPOCH_OFFSET {
            facts.started_ms = (root.created - EPOCH_OFFSET) / 10_000;
            facts.uptime_secs = ((chrono::Utc::now().timestamp_millis() - facts.started_ms) / 1000).max(0) as u64;
        }

        unsafe {
            let mut session = 0;
            if ProcessIdToSessionId(pid, &mut session) != 0 {
                facts.session_id = Some(session);
            }
            let process = OpenProcess(QUERY_LIMITED, 0, pid);
            if process != 0 {
                facts.priority = priority_name(GetPriorityClass(process)).map(str::to_string);
                let (mut mask, mut system) = (0usize, 0usize);
                // both are zero for a process spread over several processor groups
                if GetProcessAffinityMask(process, &mut mask, &mut system) != 0 && mask != 0 {
                    facts.allowed_processors = Some(mask.count_ones());
                }
                let mut memory = MemoryCounters { cb: std::mem::size_of::<MemoryCounters>() as u32, ..Default::default() };
                if K32GetProcessMemoryInfo(process, &mut memory, memory.cb) != 0 {
                    facts.peak_working_set_bytes = Some(memory.peak_working_set as u64);
                    facts.peak_commit_bytes = Some(memory.peak_pagefile as u64);
                    facts.paged_pool_bytes = Some(memory.quota[1] as u64);
                    facts.nonpaged_pool_bytes = Some(memory.quota[3] as u64);
                }
                let mut io = IoCounters::default();
                if GetProcessIoCounters(process, &mut io) != 0 {
                    facts.read_ops = Some(io.read_ops);
                    facts.write_ops = Some(io.write_ops);
                }
                CloseHandle(process);
            }
            // GUI object counts need more access than protected processes give
            let process = OpenProcess(QUERY, 0, pid);
            if process != 0 {
                facts.gdi_objects = Some(GetGuiResources(process, 0));
                facts.user_objects = Some(GetGuiResources(process, 1));
                CloseHandle(process);
            }
        }
        Some(facts)
    }

    #[cfg(test)]
    mod tests {
        use super::process_facts;

        #[test]
        fn reads_the_current_process() {
            let facts = process_facts(std::process::id()).unwrap();
            assert!(facts.processes >= 1 && facts.working_set_bytes > 0);
            assert!(facts.priority.is_some() && facts.allowed_processors.unwrap() >= 1);
            assert!(facts.peak_working_set_bytes.unwrap() > 0);
            assert!(facts.uptime_secs < 3600);
        }
    }
}
