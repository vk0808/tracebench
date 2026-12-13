//! Machine-wide figures read from /proc on non-Windows builds.

/// Cumulative jiffies from the first line of /proc/stat.
#[derive(Clone, Copy, Default)]
pub struct CpuTimes {
    user: u64,
    kernel: u64,
    idle: u64,
}

impl CpuTimes {
    fn parse(stat: &str) -> Option<Self> {
        let v: Vec<u64> = stat.lines().next()?.strip_prefix("cpu ")?.split_whitespace().filter_map(|f| f.parse().ok()).collect();
        let get = |i: usize| v.get(i).copied().unwrap_or(0);
        (v.len() >= 4).then(|| CpuTimes {
            user: get(0) + get(1),
            kernel: get(2) + get(5) + get(6),
            idle: get(3) + get(4),
        })
    }

    pub fn read() -> Option<Self> {
        Self::parse(&std::fs::read_to_string("/proc/stat").ok()?)
    }

    /// (total, user, kernel) busy percentages between two readings.
    pub fn usage_since(&self, before: &CpuTimes) -> (f32, f32, f32) {
        let user = self.user.saturating_sub(before.user);
        let kernel = self.kernel.saturating_sub(before.kernel);
        let all = user + kernel + self.idle.saturating_sub(before.idle);
        if all == 0 {
            return (0.0, 0.0, 0.0);
        }
        let pct = |v: u64| v as f32 * 100.0 / all as f32;
        (pct(user + kernel), pct(user), pct(kernel))
    }
}

/// Open file handles across the system, the closest equivalent of the Windows handle count.
pub fn open_file_handles() -> u32 {
    std::fs::read_to_string("/proc/sys/fs/file-nr")
        .ok()
        .and_then(|s| s.split_whitespace().next()?.parse().ok())
        .unwrap_or(0)
}

pub fn thread_count(pid: u32) -> u32 {
    std::fs::read_to_string(format!("/proc/{pid}/status"))
        .ok()
        .and_then(|s| s.lines().find_map(|l| l.strip_prefix("Threads:"))?.trim().parse().ok())
        .unwrap_or(1)
}

pub fn committed_bytes() -> u64 {
    std::fs::read_to_string("/proc/meminfo")
        .ok()
        .and_then(|s| s.lines().find_map(|l| l.strip_prefix("Committed_AS:"))?.split_whitespace().next()?.parse::<u64>().ok())
        .map_or(0, |kb| kb * 1024)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_cpu_time_into_user_and_kernel() {
        let before = CpuTimes::parse("cpu  100 0 50 800 50 0 0 0\ncpu0 1 2 3 4").unwrap();
        let after = CpuTimes::parse("cpu  130 0 60 850 60 0 0 0").unwrap();
        assert_eq!(after.usage_since(&before), (40.0, 30.0, 10.0));
        assert!(CpuTimes::parse("intr 1").is_none());
    }
}
