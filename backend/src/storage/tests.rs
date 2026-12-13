use super::comparison::compare_sessions;
use super::db::Database;
use crate::models::{BenchmarkSession, TelemetrySample};

struct Temp {
    db: Database,
    path: std::path::PathBuf,
}

impl Drop for Temp {
    fn drop(&mut self) {
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{suffix}", self.path.display()));
        }
    }
}

fn temp_db() -> Temp {
    let path = std::env::temp_dir().join(format!("tracebench-test-{}.db", uuid::Uuid::new_v4()));
    let db = Database::new(path.to_str().unwrap()).unwrap();
    db.insert_application("app", "App", "", "", "").unwrap();
    Temp { db, path }
}

fn session(id: &str) -> BenchmarkSession {
    serde_json::from_value(serde_json::json!({
        "session_id": id, "app_id": "app", "app_name": "App", "session_name": id,
        "variant_tag": "v", "version_string": "1", "description": "", "test_purpose": "", "test_conditions": "",
        "start_time_iso": "2026-01-01T00:00:00Z", "end_time_iso": null, "duration_ms": 0,
        "sampling_interval_ms": 100, "hardware_snapshot": { "cpu_logical_cores": 4 }, "user_metadata": {},
        "status": "RECORDING"
    }))
    .unwrap()
}

fn sample(session_id: &str, timestamp_ms: i64, cpu: f32, memory: u64) -> TelemetrySample {
    serde_json::from_value(serde_json::json!({
        "session_id": session_id, "timestamp_ms": timestamp_ms, "pid": 7, "is_foreground": false,
        "cpu_user_pct": cpu, "cpu_kernel_pct": 0.0, "cpu_total_pct": cpu,
        "memory_rss_bytes": memory, "memory_vsz_bytes": memory, "page_faults_per_sec": 0,
        "disk_read_bytes_sec": 1000, "disk_write_bytes_sec": 0,
        "net_recv_bytes_sec": 0, "net_sent_bytes_sec": 0, "thread_count": 3, "handle_count": 9
    }))
    .unwrap()
}

/// One second of samples every 100 ms at a constant load.
fn record(temp: &Temp, id: &str, cpu: f32, memory: u64) {
    temp.db.create_session(&session(id)).unwrap();
    let samples: Vec<_> = (1..=10).map(|i| sample(id, i * 100, cpu, memory)).collect();
    temp.db.batch_insert_samples(&samples).unwrap();
    temp.db.finish_session(id, "2026-01-01T00:00:01Z", 1000).unwrap();
}

#[test]
fn a_recorded_run_reads_back_with_its_summary() {
    let temp = temp_db();
    record(&temp, "a", 50.0, 2_000_000);

    let saved = temp.db.get_session("a").unwrap().unwrap();
    assert_eq!((saved.status.as_str(), saved.duration_ms), ("COMPLETED", 1000));
    assert_eq!(saved.sample_count, Some(10));
    assert_eq!(saved.peak_rss_bytes, Some(2_000_000));
    assert!((saved.avg_cpu_pct.unwrap() - 50.0).abs() < 0.01);

    let samples = temp.db.get_samples("a", None, None, None).unwrap();
    assert_eq!(samples.len(), 10);
    assert!(samples.windows(2).all(|pair| pair[0].timestamp_ms < pair[1].timestamp_ms));
    assert_eq!(temp.db.list_sessions().unwrap().len(), 1);
}

#[test]
fn deleting_a_run_removes_its_samples_and_leaves_the_others() {
    let temp = temp_db();
    record(&temp, "a", 10.0, 1);
    record(&temp, "b", 10.0, 1);
    temp.db.delete_session("a").unwrap();

    assert!(temp.db.get_session("a").unwrap().is_none());
    assert!(temp.db.get_samples("a", None, None, None).unwrap().is_empty());
    assert_eq!(temp.db.get_samples("b", None, None, None).unwrap().len(), 10);
}

#[test]
fn comparison_reports_cpu_time_and_peak_memory_differences() {
    let temp = temp_db();
    record(&temp, "a", 25.0, 100 * 1024 * 1024);
    record(&temp, "b", 50.0, 150 * 1024 * 1024);

    let result = compare_sessions(&temp.db, "a", "b").unwrap();
    // 25% of 4 processors for one second is one core-second
    assert!((result.cpu_core_seconds_a - 1.0).abs() < 0.01);
    assert!((result.cpu_core_seconds_delta_pct - 100.0).abs() < 0.1);
    assert!((result.peak_rss_delta_mb - 50.0).abs() < 0.01);
    assert_eq!(result.aligned_samples.len(), 100);
    assert!(compare_sessions(&temp.db, "a", "missing").is_err());
}
