export interface ProcessInfo {
  pid: number;
  name: string;
  executable_path: string;
  cmdline: string[];
  cpu_usage: number;
  memory_rss: number; // in bytes
  memory_vsz: number; // in bytes
  disk_read_bytes: number;
  disk_write_bytes: number;
  is_foreground: boolean;
  parent_pid: number | null;
  children_pids: number[];
  thread_count: number;
}

export interface TelemetrySample {
  sample_id?: number;
  session_id: string;
  timestamp_ms: number;
  wall_clock_ms?: number;
  pid: number;
  is_foreground: boolean;
  cpu_user_pct: number;
  cpu_kernel_pct: number;
  cpu_total_pct: number;
  memory_rss_bytes: number;
  memory_vsz_bytes: number;
  page_faults_per_sec: number;
  disk_read_bytes_sec: number;
  disk_write_bytes_sec: number;
  net_recv_bytes_sec: number;
  net_sent_bytes_sec: number;
  net_eth_recv_bytes_sec?: number;
  net_eth_sent_bytes_sec?: number;
  net_wifi_recv_bytes_sec?: number;
  net_wifi_sent_bytes_sec?: number;
  net_virt_recv_bytes_sec?: number;
  net_virt_sent_bytes_sec?: number;
  self_memory_rss_bytes?: number;
  tree_process_count?: number;
  gpu_util_pct?: number;
  gpu_mem_bytes?: number;
  thread_count: number;
  handle_count: number;
}

export interface BenchmarkSession {
  session_id: string;
  app_id: string;
  app_name: string;
  session_name: string;
  variant_tag: string;
  version_string: string;
  description: string;
  test_purpose?: string;
  test_conditions?: string;
  start_time_iso: string;
  end_time_iso?: string | null;
  duration_ms: number;
  sampling_interval_ms: number;
  hardware_snapshot?: Record<string, any>;
  user_metadata?: Record<string, any>;
  status: 'RECORDING' | 'PAUSED' | 'COMPLETED' | 'ABORTED';
  sample_count?: number;
  avg_cpu_pct?: number;
  peak_cpu_pct?: number;
  peak_rss_bytes?: number;
  total_disk_read_bytes?: number;
  total_disk_write_bytes?: number;
}

export interface DetailedProcessStack {
  pid: number;
  name: string;
  executable_path: string;
  sha256_hash: string;
  command_line: string;
  working_dir: string;
  parent_pid: number | null;
  parent_name: string | null;
  children: { pid: number; name: string; cpu_usage: number; memory_rss: number }[];
  threads_count: number;
  handles_count: number;
  is_foreground: boolean;
  window_title?: string;
  start_time: string;
  environment_summary: Record<string, string>;
}

export interface ComparisonResult {
  session_a: BenchmarkSession;
  session_b: BenchmarkSession;
  duration_delta_ms: number;
  duration_speedup_pct: number;
  cpu_core_seconds_a: number;
  cpu_core_seconds_b: number;
  cpu_core_seconds_delta_pct: number;
  peak_rss_a: number;
  peak_rss_b: number;
  peak_rss_delta_mb: number;
  peak_rss_delta_pct: number;
  total_io_bytes_a: number;
  total_io_bytes_b: number;
  aligned_samples: {
    normalized_pct: number;
    cpu_a: number;
    cpu_b: number;
    rss_a: number;
    rss_b: number;
  }[];
}

export interface DumpThreadBrief {
  thread_id: number;
  base_priority: number;
}

export interface DumpModuleBrief {
  module_name: string;
  module_path: string;
  base_address: string;
  module_size_bytes: number;
}

export interface ProcessDumpResult {
  success: boolean;
  filename: string;
  file_path: string;
  file_size_bytes: number;
  pid: number;
  process_name: string;
  timestamp_iso: string;
  threads_captured: number;
  modules_captured: number;
  sha256_hash: string;
  threads: DumpThreadBrief[];
  modules: DumpModuleBrief[];
  debug_command_windbg: string;
  debug_command_vs: string;
  error?: string;
}

export interface DumpFileInfo {
  filename: string;
  size_bytes: number;
  created_at_iso: string;
}

export interface NetworkInterfaceInfo {
  name: string;
  interface_type?: string;
  total_received_bytes: number;
  total_transmitted_bytes: number;
  current_recv_bytes_sec: number;
  current_sent_bytes_sec: number;
}

export interface GpuAdapterInfo {
  id?: string;
  name: string;
  util_pct: number;
  dedicated_mem_bytes: number;
}

export interface DiagnosticFlightPackage {
  flight_id: string;
  pid: number;
  process_name: string;
  start_time_iso: string;
  end_time_iso: string;
  duration_seconds: number;
  sample_count: number;
  peak_cpu_pct: number;
  peak_rss_bytes: number;
  thread_count: number;
  handle_count: number;
  freeze_indicators: string[];
  dump_result?: ProcessDumpResult;
  samples: TelemetrySample[];
}

export interface HardwareSystemInfo {
  serial_ports: string[];
  network_interfaces: NetworkInterfaceInfo[];
  gpu_adapters: GpuAdapterInfo[];
}
