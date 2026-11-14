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
    let cpu_core_sec_a = calculate_core_seconds(&samples_a, session_a.sampling_interval_ms);
    let cpu_core_sec_b = calculate_core_seconds(&samples_b, session_b.sampling_interval_ms);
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

fn calculate_core_seconds(samples: &[TelemetrySample], interval_ms: u32) -> f32 {
    let dt_sec = interval_ms as f32 / 1000.0;
    samples.iter().map(|s| (s.cpu_total_pct / 100.0) * dt_sec).sum()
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

