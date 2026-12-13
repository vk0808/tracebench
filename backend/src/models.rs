use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessSummary {
    pub pid: u32,
    pub name: String,
    pub executable_path: String,
    pub cmdline: Vec<String>,
    /// What tells this instance apart from others of the same executable (see `instance_detail`).
    #[serde(default)]
    pub detail: String,
    pub cpu_usage: f32,
    pub memory_rss: u64,
    pub memory_vsz: u64,
    pub disk_read_bytes: u64,
    pub disk_write_bytes: u64,
    pub is_foreground: bool,
    pub parent_pid: Option<u32>,
    pub children_pids: Vec<u32>,
    pub thread_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChildProcessBrief {
    pub pid: u32,
    pub name: String,
    pub cpu_usage: f32,
    pub memory_rss: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetailedProcessStack {
    pub pid: u32,
    pub name: String,
    pub executable_path: String,
    pub sha256_hash: String,
    pub command_line: String,
    pub working_dir: String,
    pub parent_pid: Option<u32>,
    pub parent_name: Option<String>,
    pub children: Vec<ChildProcessBrief>,
    pub threads_count: usize,
    pub handles_count: u32,
    pub is_foreground: bool,
    pub window_title: Option<String>,
    pub start_time: String,
    pub environment_summary: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetrySample {
    #[serde(default)]
    pub sample_id: i64,
    pub session_id: String,
    pub timestamp_ms: i64,
    /// Unix epoch milliseconds when the sample was taken (0 for samples loaded from the database).
    #[serde(default)]
    pub wall_clock_ms: i64,
    pub pid: u32,
    pub is_foreground: bool,
    pub cpu_user_pct: f32,
    pub cpu_kernel_pct: f32,
    pub cpu_total_pct: f32,
    pub memory_rss_bytes: u64,
    pub memory_vsz_bytes: u64,
    pub page_faults_per_sec: u32,
    pub disk_read_bytes_sec: u64,
    pub disk_write_bytes_sec: u64,
    pub net_recv_bytes_sec: u64,
    pub net_sent_bytes_sec: u64,
    #[serde(default)]
    pub net_eth_recv_bytes_sec: u64,
    #[serde(default)]
    pub net_eth_sent_bytes_sec: u64,
    #[serde(default)]
    pub net_wifi_recv_bytes_sec: u64,
    #[serde(default)]
    pub net_wifi_sent_bytes_sec: u64,
    #[serde(default)]
    pub net_virt_recv_bytes_sec: u64,
    #[serde(default)]
    pub net_virt_sent_bytes_sec: u64,
    #[serde(default)]
    pub self_memory_rss_bytes: u64,
    #[serde(default)]
    pub tree_process_count: u32,
    #[serde(default)]
    pub gpu_util_pct: f32,
    #[serde(default)]
    pub gpu_mem_bytes: u64,
    pub thread_count: u32,
    pub handle_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessDumpResult {
    pub success: bool,
    pub filename: String,
    pub file_path: String,
    pub file_size_bytes: u64,
    pub pid: u32,
    pub process_name: String,
    pub timestamp_iso: String,
    pub threads_captured: usize,
    pub modules_captured: usize,
    pub sha256_hash: String,
    pub threads: Vec<DumpThreadBrief>,
    pub modules: Vec<DumpModuleBrief>,
    pub debug_command_windbg: String,
    pub debug_command_vs: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DumpThreadBrief {
    pub thread_id: u32,
    pub base_priority: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagnosticFlightPackage {
    pub flight_id: String,
    pub pid: u32,
    pub process_name: String,
    pub start_time_iso: String,
    pub end_time_iso: String,
    pub duration_seconds: f64,
    pub sample_count: usize,
    pub peak_cpu_pct: f32,
    pub peak_rss_bytes: u64,
    pub thread_count: usize,
    pub handle_count: u32,
    pub freeze_indicators: Vec<String>,
    pub dump_result: Option<ProcessDumpResult>,
    pub samples: Vec<TelemetrySample>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DumpModuleBrief {
    pub module_name: String,
    pub module_path: String,
    pub base_address: String,
    pub module_size_bytes: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareSystemInfo {
    pub serial_ports: Vec<String>,
    pub network_interfaces: Vec<NetworkInterfaceInfo>,
    pub gpu_adapters: Vec<GpuAdapterInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkInterfaceInfo {
    pub name: String,
    #[serde(default)]
    pub interface_type: String, // "wifi", "ethernet", "virtual", "loopback", "other"
    pub total_received_bytes: u64,
    pub total_transmitted_bytes: u64,
    pub current_recv_bytes_sec: u64,
    pub current_sent_bytes_sec: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GpuAdapterInfo {
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub util_pct: f32,
    pub dedicated_mem_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BenchmarkSession {
    pub session_id: String,
    pub app_id: String,
    pub app_name: String,
    pub session_name: String,
    pub variant_tag: String,
    pub version_string: String,
    pub description: String,
    pub test_purpose: String,
    pub test_conditions: String,
    pub start_time_iso: String,
    pub end_time_iso: Option<String>,
    pub duration_ms: i64,
    pub sampling_interval_ms: u32,
    pub hardware_snapshot: serde_json::Value,
    pub user_metadata: serde_json::Value,
    pub status: String,
    pub sample_count: Option<i64>,
    pub avg_cpu_pct: Option<f32>,
    pub peak_cpu_pct: Option<f32>,
    pub peak_rss_bytes: Option<u64>,
    pub total_disk_read_bytes: Option<u64>,
    pub total_disk_write_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionAnnotation {
    pub annotation_id: String,
    pub session_id: String,
    pub timestamp_ms: i64,
    pub label: String,
    pub details: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StartSessionRequest {
    pub pid: u32,
    pub session_name: String,
    pub variant_tag: Option<String>,
    pub version_string: Option<String>,
    pub description: Option<String>,
    pub test_purpose: Option<String>,
    pub test_conditions: Option<String>,
    pub user_metadata: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateMetadataRequest {
    pub session_name: Option<String>,
    pub variant_tag: Option<String>,
    pub version_string: Option<String>,
    pub description: Option<String>,
    pub test_purpose: Option<String>,
    pub test_conditions: Option<String>,
    pub user_metadata: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddAnnotationRequest {
    pub timestamp_ms: i64,
    pub label: String,
    pub details: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlignedComparisonPoint {
    pub normalized_pct: f32,
    pub cpu_a: f32,
    pub cpu_b: f32,
    pub rss_a: u64,
    pub rss_b: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ComparisonResult {
    pub session_a: BenchmarkSession,
    pub session_b: BenchmarkSession,
    pub duration_delta_ms: i64,
    pub cpu_core_seconds_a: f32,
    pub cpu_core_seconds_b: f32,
    pub cpu_core_seconds_delta_pct: f32,
    pub peak_rss_a: u64,
    pub peak_rss_b: u64,
    pub peak_rss_delta_mb: f32,
    pub peak_rss_delta_pct: f32,
    pub total_io_bytes_a: u64,
    pub total_io_bytes_b: u64,
    pub aligned_samples: Vec<AlignedComparisonPoint>,
}
