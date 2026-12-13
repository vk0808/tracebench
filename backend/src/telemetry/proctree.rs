//! Per-process-tree metrics from one system-wide snapshot, instead of several handle opens per process.
use std::collections::{HashMap, HashSet, VecDeque};
use std::time::{Duration, Instant};

#[derive(Default, Clone, Copy, Debug)]
pub struct ProcSnap {
    pub parent: u32,
    /// Creation time (FILETIME ticks); used to reject children of a reused parent id.
    pub created: i64,
    /// Cumulative CPU time in 100ns units.
    pub user: u64,
    pub kernel: u64,
    pub threads: u32,
    pub handles: u32,
    pub page_faults: u32,
    pub private_ws: u64,
    pub working_set: u64,
    pub commit: u64,
    /// Cumulative bytes transferred by all reads and writes.
    pub read: u64,
    pub written: u64,
}

pub type Snapshot = HashMap<u32, ProcSnap>;

#[derive(Default, Debug, Clone)]
pub struct TreeStats {
    pub members: HashSet<u32>,
    pub threads: u32,
    pub handles: u32,
    pub private_ws: u64,
    pub commit: u64,
    pub root_working_set: u64,
    /// Percent of all logical processors.
    pub cpu_user: f32,
    pub cpu_kernel: f32,
    pub read_per_sec: u64,
    pub write_per_sec: u64,
    pub faults_per_sec: u32,
}

/// The root and every descendant that was started after its parent.
pub fn tree_of(root: u32, snapshot: &Snapshot) -> HashSet<u32> {
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    for (&pid, p) in snapshot {
        if pid != p.parent && snapshot.get(&p.parent).is_some_and(|parent| p.created >= parent.created) {
            children.entry(p.parent).or_default().push(pid);
        }
    }
    let mut members = HashSet::from([root]);
    let mut queue = vec![root];
    while let Some(parent) = queue.pop() {
        for &child in children.get(&parent).into_iter().flatten() {
            if members.insert(child) {
                queue.push(child);
            }
        }
    }
    members
}

#[derive(Default, Clone, Copy)]
struct Work {
    user: u64,
    kernel: u64,
    read: u64,
    written: u64,
    faults: u64,
}

/// What the tree's processes did between two snapshots. `members` carries the tree forward, so a process
/// stays in it after its parent exits. A process started in between counts in full.
fn work_between(root: u32, previous: &Snapshot, current: &Snapshot, members: &mut HashSet<u32>, work: &mut Work) {
    let mut now_members = tree_of(root, current);
    now_members.extend(members.iter().copied().filter(|pid| {
        matches!((previous.get(pid), current.get(pid)), (Some(a), Some(b)) if a.created == b.created)
    }));
    let newest_before = previous.values().map(|p| p.created).max().unwrap_or(i64::MAX);
    let just_started = ProcSnap::default();
    for pid in &now_members {
        let Some(now) = current.get(pid) else { continue };
        let then = match previous.get(pid).filter(|p| p.created == now.created) {
            Some(then) => then,
            None if now.created > newest_before => &just_started,
            None => continue,
        };
        work.user += now.user.saturating_sub(then.user);
        work.kernel += now.kernel.saturating_sub(then.kernel);
        work.read += now.read.saturating_sub(then.read);
        work.written += now.written.saturating_sub(then.written);
        work.faults += now.page_faults.wrapping_sub(then.page_faults) as u64;
    }
    *members = now_members;
}

/// Keeps one second of snapshots. Rates add up the work between each neighbouring pair, so a child that
/// exits only loses what it did after the last snapshot that saw it.
#[derive(Default)]
pub struct TreeSampler {
    history: VecDeque<(Instant, Snapshot)>,
}

const RATE_WINDOW: Duration = Duration::from_millis(1000);

impl TreeSampler {
    pub fn push(&mut self, snapshot: Snapshot) {
        self.push_at(Instant::now(), snapshot);
    }

    fn push_at(&mut self, at: Instant, snapshot: Snapshot) {
        self.history.push_back((at, snapshot));
        while self.history.len() > 2 && at.duration_since(self.history[1].0) >= RATE_WINDOW {
            self.history.pop_front();
        }
    }

    pub fn clear(&mut self) {
        self.history.clear();
    }

    pub fn is_running(&self, root: u32) -> bool {
        self.history.back().is_some_and(|(_, s)| s.contains_key(&root))
    }

    /// `None` until there is an earlier snapshot of the root, so that "not yet measured" is never 0%.
    pub fn stats(&self, root: u32, cores: f64) -> Option<TreeStats> {
        let first = self.history.iter().position(|(_, s)| s.contains_key(&root))?;
        let (now_at, current) = self.history.back()?;
        let seconds = now_at.duration_since(self.history[first].0).as_secs_f64();
        if first + 1 >= self.history.len() || seconds <= 0.0 {
            return None;
        }
        let mut members = tree_of(root, &self.history[first].1);
        let mut work = Work::default();
        for i in first + 1..self.history.len() {
            work_between(root, &self.history[i - 1].1, &self.history[i].1, &mut members, &mut work);
        }

        let mut s = TreeStats { root_working_set: current.get(&root).map_or(0, |p| p.working_set), ..Default::default() };
        for p in members.iter().filter_map(|pid| current.get(pid)) {
            s.threads += p.threads;
            s.handles += p.handles;
            s.private_ws += p.private_ws;
            s.commit += p.commit;
        }
        let capacity = seconds * 1e7 * cores;
        s.cpu_user = (work.user as f64 / capacity * 100.0) as f32;
        s.cpu_kernel = (work.kernel as f64 / capacity * 100.0) as f32;
        s.read_per_sec = (work.read as f64 / seconds) as u64;
        s.write_per_sec = (work.written as f64 / seconds) as u64;
        s.faults_per_sec = (work.faults as f64 / seconds) as u32;
        s.members = members;
        Some(s)
    }
}

#[cfg(windows)]
#[link(name = "ntdll")]
extern "system" {
    fn NtQuerySystemInformation(class: u32, buf: *mut u8, len: u32, ret_len: *mut u32) -> i32;
}

/// Every process from a single NtQuerySystemInformation(SystemProcessInformation) call (x64 layout).
/// Needs no process handles, so protected processes are included.
#[cfg(windows)]
pub fn snapshot_processes() -> Snapshot {
    let mut map = Snapshot::new();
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
                let u32_at = |at: usize| std::ptr::read_unaligned(p.add(at) as *const u32);
                let u64_at = |at: usize| std::ptr::read_unaligned(p.add(at) as *const u64);
                map.insert(
                    u64_at(80) as u32,
                    ProcSnap {
                        threads: u32_at(4),
                        private_ws: u64_at(8),
                        created: u64_at(32) as i64,
                        user: u64_at(40),
                        kernel: u64_at(48),
                        parent: u64_at(88) as u32,
                        handles: u32_at(96),
                        page_faults: u32_at(128),
                        working_set: u64_at(144),
                        commit: u64_at(200),
                        read: u64_at(232),
                        written: u64_at(240),
                    },
                );
                let next = u32_at(0) as usize;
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

#[cfg(not(windows))]
pub fn snapshot_processes() -> Snapshot {
    Snapshot::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(parent: u32, created: i64, user: u64) -> ProcSnap {
        ProcSnap { parent, created, user, threads: 2, handles: 10, private_ws: 100, ..Default::default() }
    }

    #[test]
    fn a_reused_parent_id_does_not_adopt_older_processes() {
        // 30 claims parent 10 but is older than it: its real parent exited and the id was reused
        let snap = Snapshot::from([(10, p(1, 500, 0)), (20, p(10, 600, 0)), (21, p(20, 700, 0)), (30, p(10, 100, 0))]);
        assert_eq!(tree_of(10, &snap), HashSet::from([10, 20, 21]));
    }

    fn sampled(snapshots: &[(u64, Snapshot)]) -> TreeStats {
        let start = Instant::now();
        let mut sampler = TreeSampler::default();
        for (ms, snapshot) in snapshots {
            sampler.push_at(start + Duration::from_millis(*ms), snapshot.clone());
        }
        sampler.stats(10, 8.0).unwrap()
    }

    #[test]
    fn a_child_born_between_snapshots_counts_in_full_but_history_does_not() {
        // 30 is older than everything in the first snapshot, so its total is not work done in this window
        let s = sampled(&[
            (0, Snapshot::from([(10, p(1, 500, 0))])),
            (1000, Snapshot::from([(10, p(1, 500, 6_000_000)), (20, p(10, 600, 4_000_000)), (30, p(10, 500, 90_000_000))])),
        ]);
        assert!((s.cpu_user - 12.5).abs() < 0.01, "one second of CPU on 8 processors is 12.5%, got {}", s.cpu_user);
        assert_eq!((s.threads, s.handles, s.private_ws, s.members.len()), (6, 30, 300, 3));
    }

    #[test]
    fn work_of_a_child_that_exits_inside_the_window_is_kept_and_orphans_stay_in_the_tree() {
        let root = p(1, 500, 0);
        let s = sampled(&[
            (0, Snapshot::from([(10, root), (20, p(10, 600, 0))])),
            // the child used one second of CPU and started a grandchild
            (500, Snapshot::from([(10, root), (20, p(10, 600, 10_000_000)), (21, p(20, 700, 0))])),
            // then it exited; the grandchild lives on
            (1000, Snapshot::from([(10, root), (21, p(20, 700, 0))])),
        ]);
        assert!((s.cpu_user - 12.5).abs() < 0.01, "got {}", s.cpu_user);
        assert_eq!(s.members, HashSet::from([10, 21]));
    }

    #[test]
    fn nothing_is_reported_before_a_second_snapshot() {
        let mut sampler = TreeSampler::default();
        sampler.push(Snapshot::from([(10, p(1, 500, 0))]));
        assert!(sampler.stats(10, 8.0).is_none());
        std::thread::sleep(Duration::from_millis(5));
        sampler.push(Snapshot::from([(10, p(1, 500, 0))]));
        assert!(sampler.stats(10, 8.0).is_some());
    }

    /// Guards the structure offsets against the documented per-process APIs.
    #[cfg(windows)]
    #[test]
    fn snapshot_layout_matches_win32_apis() {
        #[repr(C)]
        #[derive(Default)]
        struct Memory {
            cb: u32,
            faults: u32,
            peak_ws: usize,
            ws: usize,
            quota: [usize; 4],
            pagefile: usize,
            peak_pagefile: usize,
            private: usize,
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn GetCurrentProcess() -> isize;
            fn K32GetProcessMemoryInfo(h: isize, m: *mut Memory, cb: u32) -> i32;
            fn GetProcessTimes(h: isize, c: *mut u64, e: *mut u64, k: *mut u64, u: *mut u64) -> i32;
            fn GetProcessHandleCount(h: isize, n: *mut u32) -> i32;
        }
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let helpers: Vec<_> = (0..6)
            .map(|_| {
                let stop = stop.clone();
                std::thread::spawn(move || while !stop.load(std::sync::atomic::Ordering::Relaxed) { std::thread::sleep(std::time::Duration::from_millis(10)) })
            })
            .collect();
        let mut x = 0u64;
        let start = Instant::now();
        while start.elapsed().as_millis() < 300 {
            x = std::hint::black_box(x.wrapping_add(1));
        }
        let me = snapshot_processes()[&std::process::id()];
        let (mut mem, mut created, mut exit, mut kernel, mut user, mut handles) = (Memory::default(), 0u64, 0u64, 0u64, 0u64, 0u32);
        unsafe {
            let h = GetCurrentProcess();
            mem.cb = std::mem::size_of::<Memory>() as u32;
            assert!(K32GetProcessMemoryInfo(h, &mut mem, mem.cb) != 0);
            assert!(GetProcessTimes(h, &mut created, &mut exit, &mut kernel, &mut user) != 0);
            GetProcessHandleCount(h, &mut handles);
        }
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        helpers.into_iter().for_each(|t| t.join().unwrap());

        const MB: u64 = 1024 * 1024;
        assert_eq!(me.created as u64, created);
        assert!(me.threads >= 7, "threads {}", me.threads);
        assert!(me.user.abs_diff(user) < 2_000_000 && me.user >= 1_500_000, "user {} vs {}", me.user, user);
        assert!(me.kernel.abs_diff(kernel) < 2_000_000, "kernel {} vs {}", me.kernel, kernel);
        assert!(me.handles.abs_diff(handles) < 30, "handles {} vs {}", me.handles, handles);
        assert!(me.working_set.abs_diff(mem.ws as u64) < 8 * MB, "ws {} vs {}", me.working_set, mem.ws);
        assert!(me.commit.abs_diff(mem.private as u64) < 8 * MB, "commit {} vs {}", me.commit, mem.private);
        assert!(me.private_ws <= me.working_set && me.private_ws > MB);
        assert!(me.parent > 0);
    }
}
