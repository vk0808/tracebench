use rusqlite::{params, Connection, Result};
use std::sync::{Arc, Mutex};
use crate::models::{
    BenchmarkSession, SessionAnnotation, TelemetrySample, UpdateMetadataRequest,
};

#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
}

impl Database {
    pub fn new(db_path: &str) -> Result<Self> {
        let conn = Connection::open(db_path)?;
        
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA temp_store = MEMORY;
             PRAGMA foreign_keys = ON;
             
             CREATE TABLE IF NOT EXISTS applications (
                 app_id TEXT PRIMARY KEY,
                 name TEXT NOT NULL,
                 executable_path TEXT NOT NULL,
                 sha256_hash TEXT,
                 command_line TEXT,
                 category TEXT DEFAULT 'Foreground',
                 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
             );

             CREATE TABLE IF NOT EXISTS benchmark_sessions (
                 session_id TEXT PRIMARY KEY,
                 app_id TEXT NOT NULL,
                 session_name TEXT NOT NULL,
                 variant_tag TEXT NOT NULL,
                 version_string TEXT NOT NULL,
                 description TEXT NOT NULL,
                 test_purpose TEXT DEFAULT '',
                 test_conditions TEXT DEFAULT '',
                 start_time_iso TEXT NOT NULL,
                 end_time_iso TEXT,
                 duration_ms INTEGER DEFAULT 0,
                 sampling_interval_ms INTEGER DEFAULT 100,
                 hardware_snapshot TEXT NOT NULL,
                 user_metadata TEXT NOT NULL,
                 status TEXT DEFAULT 'RECORDING'
             );

             CREATE TABLE IF NOT EXISTS telemetry_samples (
                 sample_id INTEGER PRIMARY KEY AUTOINCREMENT,
                 session_id TEXT NOT NULL,
                 timestamp_ms INTEGER NOT NULL,
                 pid INTEGER NOT NULL,
                 is_foreground BOOLEAN NOT NULL DEFAULT 0,
                 cpu_user_pct REAL NOT NULL,
                 cpu_kernel_pct REAL NOT NULL,
                 cpu_total_pct REAL NOT NULL,
                 memory_rss_bytes INTEGER NOT NULL,
                 memory_vsz_bytes INTEGER NOT NULL,
                 page_faults_per_sec INTEGER DEFAULT 0,
                 disk_read_bytes_sec INTEGER NOT NULL,
                 disk_write_bytes_sec INTEGER NOT NULL,
                 net_recv_bytes_sec INTEGER NOT NULL,
                 net_sent_bytes_sec INTEGER NOT NULL,
                 gpu_util_pct REAL DEFAULT 0,
                 gpu_mem_bytes INTEGER DEFAULT 0,
                 thread_count INTEGER NOT NULL,
                 handle_count INTEGER NOT NULL
             );

             CREATE INDEX IF NOT EXISTS idx_samples_session_time 
             ON telemetry_samples (session_id, timestamp_ms);

             CREATE TABLE IF NOT EXISTS session_annotations (
                 annotation_id TEXT PRIMARY KEY,
                 session_id TEXT NOT NULL,
                 timestamp_ms INTEGER NOT NULL,
                 label TEXT NOT NULL,
                 details TEXT
             );",
        )?;

        // Graceful column migrations for existing databases
        let _ = conn.execute("ALTER TABLE telemetry_samples ADD COLUMN gpu_util_pct REAL DEFAULT 0;", []);
        let _ = conn.execute("ALTER TABLE telemetry_samples ADD COLUMN gpu_mem_bytes INTEGER DEFAULT 0;", []);
        let _ = conn.execute("ALTER TABLE telemetry_samples ADD COLUMN net_eth_recv_bytes_sec INTEGER DEFAULT 0;", []);
        let _ = conn.execute("ALTER TABLE telemetry_samples ADD COLUMN net_eth_sent_bytes_sec INTEGER DEFAULT 0;", []);
        let _ = conn.execute("ALTER TABLE telemetry_samples ADD COLUMN net_wifi_recv_bytes_sec INTEGER DEFAULT 0;", []);
        let _ = conn.execute("ALTER TABLE telemetry_samples ADD COLUMN net_wifi_sent_bytes_sec INTEGER DEFAULT 0;", []);
        let _ = conn.execute("ALTER TABLE telemetry_samples ADD COLUMN net_virt_recv_bytes_sec INTEGER DEFAULT 0;", []);
        let _ = conn.execute("ALTER TABLE telemetry_samples ADD COLUMN net_virt_sent_bytes_sec INTEGER DEFAULT 0;", []);
        let _ = conn.execute("ALTER TABLE telemetry_samples ADD COLUMN self_memory_rss_bytes INTEGER DEFAULT 0;", []);
        let _ = conn.execute("ALTER TABLE telemetry_samples ADD COLUMN tree_process_count INTEGER DEFAULT 1;", []);

        Ok(Database {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn insert_application(
        &self,
        app_id: &str,
        name: &str,
        executable_path: &str,
        sha256_hash: &str,
        command_line: &str,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT OR IGNORE INTO applications (app_id, name, executable_path, sha256_hash, command_line)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![app_id, name, executable_path, sha256_hash, command_line],
        )?;
        Ok(())
    }

    pub fn create_session(&self, session: &BenchmarkSession) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO benchmark_sessions (
                session_id, app_id, session_name, variant_tag, version_string,
                description, test_purpose, test_conditions, start_time_iso, end_time_iso, duration_ms,
                sampling_interval_ms, hardware_snapshot, user_metadata, status
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                session.session_id,
                session.app_id,
                session.session_name,
                session.variant_tag,
                session.version_string,
                session.description,
                session.test_purpose,
                session.test_conditions,
                session.start_time_iso,
                session.end_time_iso,
                session.duration_ms,
                session.sampling_interval_ms,
                session.hardware_snapshot.to_string(),
                session.user_metadata.to_string(),
                session.status
            ],
        )?;
        Ok(())
    }

    pub fn update_session_metadata(
        &self,
        session_id: &str,
        update: &UpdateMetadataRequest,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        if let Some(ref name) = update.session_name {
            conn.execute(
                "UPDATE benchmark_sessions SET session_name = ?1 WHERE session_id = ?2",
                params![name, session_id],
            )?;
        }
        if let Some(ref variant) = update.variant_tag {
            conn.execute(
                "UPDATE benchmark_sessions SET variant_tag = ?1 WHERE session_id = ?2",
                params![variant, session_id],
            )?;
        }
        if let Some(ref version) = update.version_string {
            conn.execute(
                "UPDATE benchmark_sessions SET version_string = ?1 WHERE session_id = ?2",
                params![version, session_id],
            )?;
        }
        if let Some(ref desc) = update.description {
            conn.execute(
                "UPDATE benchmark_sessions SET description = ?1 WHERE session_id = ?2",
                params![desc, session_id],
            )?;
        }
        if let Some(ref purpose) = update.test_purpose {
            conn.execute(
                "UPDATE benchmark_sessions SET test_purpose = ?1 WHERE session_id = ?2",
                params![purpose, session_id],
            )?;
        }
        if let Some(ref conds) = update.test_conditions {
            conn.execute(
                "UPDATE benchmark_sessions SET test_conditions = ?1 WHERE session_id = ?2",
                params![conds, session_id],
            )?;
        }
        if let Some(ref meta) = update.user_metadata {
            conn.execute(
                "UPDATE benchmark_sessions SET user_metadata = ?1 WHERE session_id = ?2",
                params![meta.to_string(), session_id],
            )?;
        }
        Ok(())
    }

    pub fn finish_session(&self, session_id: &str, end_time_iso: &str, duration_ms: i64) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE benchmark_sessions 
             SET end_time_iso = ?1, duration_ms = ?2, status = 'COMPLETED' 
             WHERE session_id = ?3",
            params![end_time_iso, duration_ms, session_id],
        )?;
        Ok(())
    }

    pub fn batch_insert_samples(&self, samples: &[TelemetrySample]) -> Result<()> {
        if samples.is_empty() {
            return Ok(());
        }
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO telemetry_samples (
                    session_id, timestamp_ms, pid, is_foreground,
                    cpu_user_pct, cpu_kernel_pct, cpu_total_pct,
                    memory_rss_bytes, memory_vsz_bytes, page_faults_per_sec,
                    disk_read_bytes_sec, disk_write_bytes_sec,
                    net_recv_bytes_sec, net_sent_bytes_sec,
                    net_eth_recv_bytes_sec, net_eth_sent_bytes_sec,
                    net_wifi_recv_bytes_sec, net_wifi_sent_bytes_sec,
                    net_virt_recv_bytes_sec, net_virt_sent_bytes_sec,
                    self_memory_rss_bytes, tree_process_count,
                    gpu_util_pct, gpu_mem_bytes,
                    thread_count, handle_count
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26)",
            )?;

            for s in samples {
                stmt.execute(params![
                    s.session_id,
                    s.timestamp_ms,
                    s.pid,
                    s.is_foreground,
                    s.cpu_user_pct,
                    s.cpu_kernel_pct,
                    s.cpu_total_pct,
                    s.memory_rss_bytes,
                    s.memory_vsz_bytes,
                    s.page_faults_per_sec,
                    s.disk_read_bytes_sec,
                    s.disk_write_bytes_sec,
                    s.net_recv_bytes_sec,
                    s.net_sent_bytes_sec,
                    s.net_eth_recv_bytes_sec,
                    s.net_eth_sent_bytes_sec,
                    s.net_wifi_recv_bytes_sec,
                    s.net_wifi_sent_bytes_sec,
                    s.net_virt_recv_bytes_sec,
                    s.net_virt_sent_bytes_sec,
                    s.self_memory_rss_bytes,
                    s.tree_process_count,
                    s.gpu_util_pct,
                    s.gpu_mem_bytes,
                    s.thread_count,
                    s.handle_count
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn list_sessions(&self) -> Result<Vec<BenchmarkSession>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT 
                s.session_id, s.app_id, a.name AS app_name, s.session_name,
                s.variant_tag, s.version_string, s.description,
                s.test_purpose, s.test_conditions,
                s.start_time_iso, s.end_time_iso, s.duration_ms, s.sampling_interval_ms,
                s.hardware_snapshot, s.user_metadata, s.status,
                COUNT(t.sample_id) AS sample_count,
                AVG(t.cpu_total_pct) AS avg_cpu_pct,
                MAX(t.cpu_total_pct) AS peak_cpu_pct,
                MAX(t.memory_rss_bytes) AS peak_rss_bytes,
                SUM(t.disk_read_bytes_sec * s.sampling_interval_ms / 1000) AS total_disk_read_bytes,
                SUM(t.disk_write_bytes_sec * s.sampling_interval_ms / 1000) AS total_disk_write_bytes
             FROM benchmark_sessions s
             LEFT JOIN applications a ON s.app_id = a.app_id
             LEFT JOIN telemetry_samples t ON s.session_id = t.session_id
             GROUP BY s.session_id
             ORDER BY s.start_time_iso DESC",
        )?;

        let rows = stmt.query_map([], |row| {
            let hw_str: String = row.get(13)?;
            let meta_str: String = row.get(14)?;
            Ok(BenchmarkSession {
                session_id: row.get(0)?,
                app_id: row.get(1)?,
                app_name: row.get(2).unwrap_or_else(|_| "Unknown App".to_string()),
                session_name: row.get(3)?,
                variant_tag: row.get(4)?,
                version_string: row.get(5)?,
                description: row.get(6)?,
                test_purpose: row.get(7).unwrap_or_default(),
                test_conditions: row.get(8).unwrap_or_default(),
                start_time_iso: row.get(9)?,
                end_time_iso: row.get(10)?,
                duration_ms: row.get(11)?,
                sampling_interval_ms: row.get(12)?,
                hardware_snapshot: serde_json::from_str(&hw_str).unwrap_or_default(),
                user_metadata: serde_json::from_str(&meta_str).unwrap_or_default(),
                status: row.get(15)?,
                sample_count: row.get(16)?,
                avg_cpu_pct: row.get(17)?,
                peak_cpu_pct: row.get(18)?,
                peak_rss_bytes: row.get(19)?,
                total_disk_read_bytes: row.get(20)?,
                total_disk_write_bytes: row.get(21)?,
            })
        })?;

        let mut results = Vec::new();
        for r in rows {
            results.push(r?);
        }
        Ok(results)
    }

    pub fn get_session(&self, session_id: &str) -> Result<Option<BenchmarkSession>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT 
                s.session_id, s.app_id, a.name AS app_name, s.session_name,
                s.variant_tag, s.version_string, s.description,
                s.test_purpose, s.test_conditions,
                s.start_time_iso, s.end_time_iso, s.duration_ms, s.sampling_interval_ms,
                s.hardware_snapshot, s.user_metadata, s.status,
                COUNT(t.sample_id) AS sample_count,
                AVG(t.cpu_total_pct) AS avg_cpu_pct,
                MAX(t.cpu_total_pct) AS peak_cpu_pct,
                MAX(t.memory_rss_bytes) AS peak_rss_bytes,
                SUM(t.disk_read_bytes_sec * s.sampling_interval_ms / 1000) AS total_disk_read_bytes,
                SUM(t.disk_write_bytes_sec * s.sampling_interval_ms / 1000) AS total_disk_write_bytes
             FROM benchmark_sessions s
             LEFT JOIN applications a ON s.app_id = a.app_id
             LEFT JOIN telemetry_samples t ON s.session_id = t.session_id
             WHERE s.session_id = ?1
             GROUP BY s.session_id",
        )?;

        let mut rows = stmt.query(params![session_id])?;
        if let Some(row) = rows.next()? {
            let hw_str: String = row.get(13)?;
            let meta_str: String = row.get(14)?;
            Ok(Some(BenchmarkSession {
                session_id: row.get(0)?,
                app_id: row.get(1)?,
                app_name: row.get(2).unwrap_or_else(|_| "Unknown App".to_string()),
                session_name: row.get(3)?,
                variant_tag: row.get(4)?,
                version_string: row.get(5)?,
                description: row.get(6)?,
                test_purpose: row.get(7).unwrap_or_default(),
                test_conditions: row.get(8).unwrap_or_default(),
                start_time_iso: row.get(9)?,
                end_time_iso: row.get(10)?,
                duration_ms: row.get(11)?,
                sampling_interval_ms: row.get(12)?,
                hardware_snapshot: serde_json::from_str(&hw_str).unwrap_or_default(),
                user_metadata: serde_json::from_str(&meta_str).unwrap_or_default(),
                status: row.get(15)?,
                sample_count: row.get(16)?,
                avg_cpu_pct: row.get(17)?,
                peak_cpu_pct: row.get(18)?,
                peak_rss_bytes: row.get(19)?,
                total_disk_read_bytes: row.get(20)?,
                total_disk_write_bytes: row.get(21)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn delete_session(&self, session_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM telemetry_samples WHERE session_id = ?1", params![session_id])?;
        conn.execute("DELETE FROM session_annotations WHERE session_id = ?1", params![session_id])?;
        conn.execute("DELETE FROM benchmark_sessions WHERE session_id = ?1", params![session_id])?;
        Ok(())
    }

    pub fn get_samples(
        &self,
        session_id: &str,
        start_ms: Option<i64>,
        end_ms: Option<i64>,
        downsample_factor: Option<usize>,
    ) -> Result<Vec<TelemetrySample>> {
        let conn = self.conn.lock().unwrap();
        let query = "SELECT 
            sample_id, session_id, timestamp_ms, pid, is_foreground,
            cpu_user_pct, cpu_kernel_pct, cpu_total_pct,
            memory_rss_bytes, memory_vsz_bytes, page_faults_per_sec,
            disk_read_bytes_sec, disk_write_bytes_sec,
            net_recv_bytes_sec, net_sent_bytes_sec,
            COALESCE(gpu_util_pct, 0.0), COALESCE(gpu_mem_bytes, 0),
            thread_count, handle_count,
            COALESCE(net_eth_recv_bytes_sec, 0), COALESCE(net_eth_sent_bytes_sec, 0),
            COALESCE(net_wifi_recv_bytes_sec, 0), COALESCE(net_wifi_sent_bytes_sec, 0),
            COALESCE(self_memory_rss_bytes, 0), COALESCE(tree_process_count, 1),
            COALESCE(net_virt_recv_bytes_sec, 0), COALESCE(net_virt_sent_bytes_sec, 0)
         FROM telemetry_samples
         WHERE session_id = ?1
           AND (?2 IS NULL OR timestamp_ms >= ?2)
           AND (?3 IS NULL OR timestamp_ms <= ?3)
         ORDER BY timestamp_ms ASC";

        let mut stmt = conn.prepare(query)?;
        let rows = stmt.query_map(params![session_id, start_ms, end_ms], |row| {
            Ok(TelemetrySample {
                wall_clock_ms: 0,
                sample_id: row.get(0)?,
                session_id: row.get(1)?,
                timestamp_ms: row.get(2)?,
                pid: row.get(3)?,
                is_foreground: row.get(4)?,
                cpu_user_pct: row.get(5)?,
                cpu_kernel_pct: row.get(6)?,
                cpu_total_pct: row.get(7)?,
                memory_rss_bytes: row.get(8)?,
                memory_vsz_bytes: row.get(9)?,
                page_faults_per_sec: row.get(10)?,
                disk_read_bytes_sec: row.get(11)?,
                disk_write_bytes_sec: row.get(12)?,
                net_recv_bytes_sec: row.get(13)?,
                net_sent_bytes_sec: row.get(14)?,
                gpu_util_pct: row.get(15)?,
                gpu_mem_bytes: row.get(16)?,
                thread_count: row.get(17)?,
                handle_count: row.get(18)?,
                net_eth_recv_bytes_sec: row.get(19)?,
                net_eth_sent_bytes_sec: row.get(20)?,
                net_wifi_recv_bytes_sec: row.get(21)?,
                net_wifi_sent_bytes_sec: row.get(22)?,
                self_memory_rss_bytes: row.get(23)?,
                tree_process_count: row.get(24)?,
                net_virt_recv_bytes_sec: row.get(25)?,
                net_virt_sent_bytes_sec: row.get(26)?,
            })
        })?;

        let step = downsample_factor.unwrap_or(1).max(1);
        let mut samples = Vec::new();
        for (idx, r) in rows.enumerate() {
            if idx % step == 0 {
                samples.push(r?);
            }
        }
        Ok(samples)
    }

    pub fn add_annotation(
        &self,
        annotation_id: &str,
        session_id: &str,
        timestamp_ms: i64,
        label: &str,
        details: Option<&str>,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO session_annotations (annotation_id, session_id, timestamp_ms, label, details)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![annotation_id, session_id, timestamp_ms, label, details],
        )?;
        Ok(())
    }

    pub fn get_annotations(&self, session_id: &str) -> Result<Vec<SessionAnnotation>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT annotation_id, session_id, timestamp_ms, label, details
             FROM session_annotations
             WHERE session_id = ?1
             ORDER BY timestamp_ms ASC",
        )?;

        let rows = stmt.query_map(params![session_id], |row| {
            Ok(SessionAnnotation {
                annotation_id: row.get(0)?,
                session_id: row.get(1)?,
                timestamp_ms: row.get(2)?,
                label: row.get(3)?,
                details: row.get(4)?,
            })
        })?;

        let mut results = Vec::new();
        for r in rows {
            results.push(r?);
        }
        Ok(results)
    }
}
