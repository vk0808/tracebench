import type { BenchmarkSession, TelemetrySample } from '../../types';
import { sampleTime } from './resources';

function save(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name.replace(/[^\w.-]+/g, '_');
  a.click();
  URL.revokeObjectURL(url);
}

/** Network and GPU are measured for the whole system only, so they stay empty for a process. */
export function samplesToCsv(samples: TelemetrySample[]): string {
  const columns: [string, (s: TelemetrySample) => string | number][] = [
    ['time', (s) => new Date(sampleTime(s)).toISOString()],
    ['pid', (s) => s.pid],
    ['cpu_total_pct', (s) => s.cpu_total_pct.toFixed(2)],
    ['cpu_user_pct', (s) => s.cpu_user_pct.toFixed(2)],
    ['cpu_kernel_pct', (s) => s.cpu_kernel_pct.toFixed(2)],
    ['memory_bytes', (s) => s.memory_rss_bytes],
    ['commit_bytes', (s) => s.memory_vsz_bytes],
    ['disk_read_bytes_sec', (s) => s.disk_read_bytes_sec],
    ['disk_write_bytes_sec', (s) => s.disk_write_bytes_sec],
    ['net_recv_bytes_sec', (s) => (s.pid === 0 ? s.net_recv_bytes_sec : '')],
    ['net_sent_bytes_sec', (s) => (s.pid === 0 ? s.net_sent_bytes_sec : '')],
    ['gpu_util_pct', (s) => (s.pid === 0 ? (s.gpu_util_pct ?? 0).toFixed(1) : '')],
    ['threads', (s) => s.thread_count],
    ['handles', (s) => s.handle_count],
  ];
  return [columns.map(([name]) => name).join(','), ...samples.map((s) => columns.map(([, value]) => value(s)).join(','))].join('\n');
}

/** The same shape Benchmark Traces exports, so a saved file can be imported again. */
export function exportLive(format: 'csv' | 'json', targetName: string, samples: TelemetrySample[]) {
  if (samples.length === 0) return;
  const start = sampleTime(samples[0]);
  const name = `${targetName}_${new Date(start).toISOString().slice(0, 19).replace(/:/g, '-')}`;
  if (format === 'csv') {
    save(`${name}.csv`, 'text/csv', samplesToCsv(samples));
    return;
  }
  const metadata: Partial<BenchmarkSession> = {
    session_name: name,
    app_name: targetName,
    variant_tag: 'Live export',
    start_time_iso: new Date(start).toISOString(),
    duration_ms: sampleTime(samples[samples.length - 1]) - start,
    sampling_interval_ms: 500,
  };
  const rebased = samples.map((s) => ({ ...s, timestamp_ms: sampleTime(s) - start }));
  save(`${name}.json`, 'application/json', JSON.stringify({ benchmark_metadata: metadata, telemetry_samples: rebased }, null, 2));
}
