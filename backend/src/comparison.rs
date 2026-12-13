use crate::db::Database;
use crate::models::{AlignedComparisonPoint, ComparisonResult, TelemetrySample};

pub fn compare_sessions(
    db: &Database,
    session_a_id: &str,
    session_b_id: &str,
) -> Result<ComparisonResult, String> {
    let session_a = db
        .get_session(session_a_id)
        .map_err(|e| format!("DB error: {:?}", e))?
        .ok_or_else(|| format!("Session A '{}' not found", session_a_id))?;

    let session_b = db
        .get_session(session_b_id)
        .map_err(|e| format!("DB error: {:?}", e))?
        .ok_or_else(|| format!("Session B '{}' not found", session_b_id))?;

    let samples_a = db
        .get_samples(session_a_id, None, None, None)
        .map_err(|e| format!("DB error loading samples A: {:?}", e))?;

    let samples_b = db
        .get_samples(session_b_id, None, None, None)
        .map_err(|e| format!("DB error loading samples B: {:?}", e))?;

    let dur_a = session_a.duration_ms.max(1);
    let dur_b = session_b.duration_ms.max(1);
    let dur_delta = dur_b - dur_a;
    let speedup_pct = if dur_a > 0 {
        ((dur_a as f32 - dur_b as f32) / dur_a as f32) * 100.0
    } else {
        0.0
    };

    // Calculate total CPU core-seconds
    let cpu_core_sec_a = calculate_core_seconds(&samples_a, logical_cores(&session_a.hardware_snapshot));
    let cpu_core_sec_b = calculate_core_seconds(&samples_b, logical_cores(&session_b.hardware_snapshot));
    let cpu_delta_pct = if cpu_core_sec_a > 0.0 {
        ((cpu_core_sec_b - cpu_core_sec_a) / cpu_core_sec_a) * 100.0
    } else {
        0.0
    };

    let peak_rss_a = session_a.peak_rss_bytes.unwrap_or(0);
    let peak_rss_b = session_b.peak_rss_bytes.unwrap_or(0);
    let peak_rss_delta_mb = (peak_rss_b as f64 - peak_rss_a as f64) / (1024.0 * 1024.0);
    let peak_rss_delta_pct = if peak_rss_a > 0 {
        ((peak_rss_b as f32 - peak_rss_a as f32) / peak_rss_a as f32) * 100.0
    } else {
        0.0
    };

    let total_io_a = session_a.total_disk_read_bytes.unwrap_or(0)
        + session_a.total_disk_write_bytes.unwrap_or(0);
    let total_io_b = session_b.total_disk_read_bytes.unwrap_or(0)
        + session_b.total_disk_write_bytes.unwrap_or(0);

    // Build 100 normalized timeline buckets (0% to 100% of execution)
    let num_buckets = 100;
    let mut aligned = Vec::with_capacity(num_buckets);
    for step in 0..num_buckets {
        let pct = (step as f32 / (num_buckets - 1) as f32) * 100.0;
        let time_a = (pct / 100.0) * dur_a as f32;
        let time_b = (pct / 100.0) * dur_b as f32;

        let sample_at_a = find_nearest_sample(&samples_a, time_a as i64);
        let sample_at_b = find_nearest_sample(&samples_b, time_b as i64);

        aligned.push(AlignedComparisonPoint {
            normalized_pct: pct,
            cpu_a: sample_at_a.map(|s| s.cpu_total_pct).unwrap_or(0.0),
            cpu_b: sample_at_b.map(|s| s.cpu_total_pct).unwrap_or(0.0),
            rss_a: sample_at_a.map(|s| s.memory_rss_bytes).unwrap_or(0),
            rss_b: sample_at_b.map(|s| s.memory_rss_bytes).unwrap_or(0),
        });
    }

    Ok(ComparisonResult {
        session_a,
        session_b,
        duration_delta_ms: dur_delta,
        duration_speedup_pct: speedup_pct,
        cpu_core_seconds_a: cpu_core_sec_a,
        cpu_core_seconds_b: cpu_core_sec_b,
        cpu_core_seconds_delta_pct: cpu_delta_pct,
        peak_rss_a,
        peak_rss_b,
        peak_rss_delta_mb: peak_rss_delta_mb as f32,
        peak_rss_delta_pct,
        total_io_bytes_a: total_io_a,
        total_io_bytes_b: total_io_b,
        aligned_samples: aligned,
    })
}

fn logical_cores(hardware: &serde_json::Value) -> f32 {
    hardware["cpu_logical_cores"].as_u64().unwrap_or(1).max(1) as f32
}

/// Each sample covers the time since the previous one (the first is assumed to cover 100ms).
fn calculate_core_seconds(samples: &[TelemetrySample], cores: f32) -> f32 {
    let mut prev = None;
    samples
        .iter()
        .map(|s| {
            let dt_ms = prev.map_or(100, |p: i64| (s.timestamp_ms - p).clamp(0, 2000));
            prev = Some(s.timestamp_ms);
            (s.cpu_total_pct / 100.0) * cores * (dt_ms as f32 / 1000.0)
        })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(timestamp_ms: i64, cpu_total_pct: f32) -> TelemetrySample {
        serde_json::from_value(serde_json::json!({
            "session_id": "s", "timestamp_ms": timestamp_ms, "pid": 0, "is_foreground": false,
            "cpu_user_pct": 0.0, "cpu_kernel_pct": 0.0, "cpu_total_pct": cpu_total_pct,
            "memory_rss_bytes": 0, "memory_vsz_bytes": 0, "page_faults_per_sec": 0,
            "disk_read_bytes_sec": 0, "disk_write_bytes_sec": 0,
            "net_recv_bytes_sec": 0, "net_sent_bytes_sec": 0, "thread_count": 0, "handle_count": 0
        }))
        .unwrap()
    }

    #[test]
    fn core_seconds_count_every_core_and_real_elapsed_time() {
        // 50% of an 8-thread machine for 1 second (with one missed tick) is 4 core-seconds
        let samples: Vec<_> = [0, 100, 200, 400, 500, 600, 700, 800, 900].iter().map(|&t| sample(t, 50.0)).collect();
        assert!((calculate_core_seconds(&samples, 8.0) - 4.0).abs() < 0.01);
        assert_eq!(logical_cores(&serde_json::json!({ "cpu_logical_cores": 8 })), 8.0);
    }
}

fn find_nearest_sample(samples: &[TelemetrySample], target_time_ms: i64) -> Option<&TelemetrySample> {
    if samples.is_empty() {
        return None;
    }
    match samples.binary_search_by_key(&target_time_ms, |s| s.timestamp_ms) {
        Ok(idx) => Some(&samples[idx]),
        Err(idx) => {
            if idx == 0 {
                Some(&samples[0])
            } else if idx >= samples.len() {
                Some(&samples[samples.len() - 1])
            } else {
                let diff_before = (samples[idx - 1].timestamp_ms - target_time_ms).abs();
                let diff_after = (samples[idx].timestamp_ms - target_time_ms).abs();
                if diff_before <= diff_after {
                    Some(&samples[idx - 1])
                } else {
                    Some(&samples[idx])
                }
            }
        }
    }
}

