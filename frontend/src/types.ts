export interface ProcessFacts {
  processes: number;
  cpu_user_secs: number;
  cpu_kernel_secs: number;
  working_set_bytes: number;
  page_faults: number;
  read_bytes: number;
  written_bytes: number;
  started_ms: number;
  uptime_secs: number;
  priority: string | null;
  allowed_processors: number | null;
  session_id: number | null;
  peak_working_set_bytes: number | null;
  peak_commit_bytes: number | null;
  paged_pool_bytes: number | null;
  nonpaged_pool_bytes: number | null;
  read_ops: number | null;
  write_ops: number | null;
  gdi_objects: number | null;
  user_objects: number | null;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  executable_path: string;
  cmdline: string[];
  /** Tells instances of one executable apart, e.g. the script a host is running. */
  detail?: string;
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

export interface CpuDetails {
  name: string;
  utilization_pct: number;
  utility_pct: number;
  speed_mhz: number;
  base_speed_mhz: number;
  sockets: number;
  cores: number;
  logical_processors: number;
  virtualization: boolean | null;
  l1_cache_kb: number;
  l2_cache_kb: number;
  l3_cache_kb: number;
  processes: number;
  threads: number;
  handles: number;
  uptime_secs: number;
}

export interface MemoryDetails {
  total_bytes: number;
  in_use_bytes: number;
  available_bytes: number;
  committed_bytes: number;
  commit_limit_bytes: number;
  cached_bytes: number;
  paged_pool_bytes: number;
  nonpaged_pool_bytes: number;
  standby_bytes: number;
  modified_bytes: number;
  free_bytes: number;
  hardware_reserved_bytes: number;
  speed_mhz: number;
  slots_used: number;
  slots_total: number;
  form_factor: string;
  memory_type: string;
}

export interface DiskDetails {
  id: string;
  label: string;
  model: string;
  media_type: string;
  bus_type: string;
  drive_letters: string[];
  capacity_bytes: number;
  formatted_bytes: number;
  is_system_disk: boolean;
  has_page_file: boolean;
  active_time_pct: number;
  avg_response_ms: number;
  read_bytes_sec: number;
  write_bytes_sec: number;
}

export interface NetworkDetails {
  name: string;
  description: string;
  adapter_type: string;
  connected: boolean;
  link_speed_bps: number;
  ipv4: string[];
  ipv6: string[];
  mac_address: string;
  ssid: string | null;
  signal_pct: number | null;
  send_bytes_sec: number;
  recv_bytes_sec: number;
  total_sent_bytes: number;
  total_received_bytes: number;
}

export interface GpuEngineUtil {
  name: string;
  pct: number;
}

export interface GpuDetails {
  id: string;
  name: string;
  utilization_pct: number;
  engines: GpuEngineUtil[];
  dedicated_used_bytes: number;
  shared_used_bytes: number;
  dedicated_total_bytes: number;
  shared_total_bytes: number;
  driver_version: string;
  driver_date: string;
  physical_location: string;
}

export interface SystemDetails {
  platform: string;
  static_ready: boolean;
  serial_ports: string[];
  cpu: CpuDetails;
  memory: MemoryDetails;
  disks: DiskDetails[];
  networks: NetworkDetails[];
  gpus: GpuDetails[];
}

export interface StackFrame {
  address: string;
  module: string;
  module_offset: string;
  symbol: string;
}

export interface CrashReport {
  time_iso: string;
  exception_code: string;
  exception_name: string;
  detail: string;
  thread_id: number;
  location: StackFrame;
  stack: StackFrame[];
  dump_file: string;
  dump_path: string;
}

export interface CrashWatch {
  state: 'watching' | 'crashed' | 'exited' | 'stopped' | 'failed';
  message: string;
  exit_code: number | null;
  report: CrashReport | null;
}

export interface MemorySnapshot {
  time_iso: string;
  pid: number;
  private_bytes: number;
  working_set_bytes: number;
  private_committed_bytes: number;
  image_committed_bytes: number;
  mapped_committed_bytes: number;
  private_regions: number;
  threads: number;
  handles: number;
  gdi_objects: number;
  user_objects: number;
}

export interface DevicePoint {
  t: number;
  disks: [id: string, activePct: number][];
  nets: [name: string, sent: number, received: number][];
  gpus: [id: string, utilPct: number][];
}
