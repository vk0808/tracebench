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
