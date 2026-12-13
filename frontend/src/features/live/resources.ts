import type { ProcessFacts, SystemDetails, TelemetrySample } from '../../types';
import type { TraceSeries } from '../../components/TraceChart';
import { formatBytes, formatBytesRate, formatCount, formatCpu } from '../../utils/formatters';

export const TRACE = {
  cpu: '#2f9fe0',
  cpuKernel: '#e0607e',
  memory: '#9b7be8',
  disk: '#4fae6c',
  diskWrite: '#c9a23c',
  net: '#d9863a',
  netSend: '#e2b35c',
  gpu: '#c764b6',
  threads: '#3fb0a8',
};

export interface Point {
  t: number;
  a: number;
  b: number;
}
export type History = Record<string, Point[]>;

export type Stat = [label: string, value: string];

export interface Resource {
  key: string;
  name: string;
  detail: string;
  value: string;
  color: string;
  times: number[];
  series: TraceSeries[];
  max?: number;
  format: (v: number) => string;
  axis: string;
  device?: string;
  stats: Stat[];
  specs: Stat[];
  note?: string;
}

export const sampleTime = (s: TelemetrySample) => s.wall_clock_ms || s.timestamp_ms;

const percent = (v: number) => `${v.toFixed(v > 0 && v < 10 ? 1 : 0)}%`;
const ghz = (mhz: number) => (mhz > 0 ? `${(mhz / 1000).toFixed(2)} GHz` : '—');
const cacheSize = (kb: number) => (kb <= 0 ? '—' : kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);
const gb = (b: number) => `${(b / 1024 ** 3).toFixed(1)} GB`;

function bitRate(bytesPerSec: number): string {
  const bits = bytesPerSec * 8;
  if (bits >= 1e9) return `${(bits / 1e9).toFixed(1)} Gbps`;
  if (bits >= 1e6) return `${(bits / 1e6).toFixed(1)} Mbps`;
  return `${(bits / 1e3).toFixed(0)} Kbps`;
}

const count = (v: number | null | undefined) => (v == null ? '—' : Math.round(v).toLocaleString('en-US'));
const bytes = (v: number | null | undefined) => (v == null ? '—' : formatBytes(v));
const duration = (secs: number | null | undefined) => (secs == null ? '—' : uptime(secs));

function uptime(secs: number): string {
  const p = (n: number) => String(Math.floor(n)).padStart(2, '0');
  return `${Math.floor(secs / 86400)}:${p((secs % 86400) / 3600)}:${p((secs % 3600) / 60)}:${p(secs % 60)}`;
}

interface Input {
  samples: TelemetrySample[];
  pid: number;
  details: SystemDetails | null;
  history: History;
  facts?: ProcessFacts | null;
}

export function buildResources({ samples, pid, details, history, facts }: Input): Resource[] {
  const last = samples[samples.length - 1];
  const times = samples.map(sampleTime);
  const pick = (f: (s: TelemetrySample) => number) => samples.map(f);
  const system = pid === 0;
  // the per-device hardware readings exist only on Windows
  const windows = !details || details.platform === 'windows';
  const d = system && windows ? details : null;
  const f = system ? null : facts;
  // facts about the machine that also put a single process's figures in context
  const machine = system ? null : details;
  const pending = d && !d.static_ready ? 'Reading…' : '—';

  const out: Resource[] = [];
  const cpuNow = last?.cpu_total_pct ?? 0;
  const c = d?.cpu;
  out.push({
    key: 'cpu',
    name: 'CPU',
    detail: c?.speed_mhz ? `${percent(cpuNow)}  ${ghz(c.speed_mhz)}` : percent(cpuNow),
    value: formatCpu(cpuNow),
    color: TRACE.cpu,
    times,
    series: [
      { label: 'Total', color: TRACE.cpu, values: pick((s) => s.cpu_total_pct), fill: true },
      { label: 'Kernel', color: TRACE.cpuKernel, values: pick((s) => s.cpu_kernel_pct) },
    ],
    max: system ? 100 : undefined,
    format: percent,
    axis: system ? '% utilization' : '% of all logical processors',
    device: c?.name ?? machine?.cpu.name,
    stats: c
      ? [
          ['Utilization', percent(cpuNow)],
          ['Speed', ghz(c.speed_mhz)],
          ['Processes', c.processes.toLocaleString('en-US')],
          ['Threads', c.threads.toLocaleString('en-US')],
          ['Handles', c.handles.toLocaleString('en-US')],
          ['Up time', uptime(c.uptime_secs)],
        ]
      : [
          ['CPU', percent(cpuNow)],
          ['User', percent(last?.cpu_user_pct ?? 0)],
          ['Kernel', percent(last?.cpu_kernel_pct ?? 0)],
          ...(system
            ? []
            : ([
                ['Processes', String(last?.tree_process_count ?? 0)],
                ['Threads', count(last?.thread_count)],
                ['Handles', count(last?.handle_count)],
                ['CPU time', duration(f && f.cpu_user_secs + f.cpu_kernel_secs)],
                ['Up time', duration(f?.uptime_secs)],
              ] as Stat[])),
        ],
    specs: c
      ? [
          ['Base speed', ghz(c.base_speed_mhz)],
          ['Sockets', String(c.sockets)],
          ['Cores', String(c.cores || '—')],
          ['Logical processors', String(c.logical_processors)],
          ['Virtualization', c.virtualization == null ? pending : c.virtualization ? 'Enabled' : 'Disabled'],
          ['L1 cache', c.l1_cache_kb ? cacheSize(c.l1_cache_kb) : pending],
          ['L2 cache', c.l2_cache_kb ? cacheSize(c.l2_cache_kb) : pending],
          ['L3 cache', c.l3_cache_kb ? cacheSize(c.l3_cache_kb) : pending],
          ['Kernel time', percent(last?.cpu_kernel_pct ?? 0)],
          ['Utility (frequency-scaled)', percent(c.utility_pct)],
        ]
      : system
        ? []
        : [
            ['Processor speed', ghz(machine?.cpu.speed_mhz ?? 0)],
            ['Base speed', ghz(machine?.cpu.base_speed_mhz ?? 0)],
            ['Cores', String(machine?.cpu.cores || '—')],
            ['Logical processors', String(machine?.cpu.logical_processors || '—')],
            ['Processors this process may use', count(f?.allowed_processors)],
            ['Priority', f?.priority ?? '—'],
            ['Started', f?.started_ms ? new Date(f.started_ms).toLocaleString([], { hour12: false }) : '—'],
            ['CPU time in user mode', duration(f?.cpu_user_secs)],
            ['CPU time in kernel mode', duration(f?.cpu_kernel_secs)],
          ],
    note: c
      ? 'Utilization is busy time, which current Windows 11 Task Manager shows. Older builds show the frequency-scaled utility figure instead.'
      : undefined,
  });

  const mem = last?.memory_rss_bytes ?? 0;
  const m = d?.memory;
  const total = m?.total_bytes ?? 0;
  out.push({
    key: 'memory',
    name: 'Memory',
    detail: total ? `${gb(mem)} of ${gb(total)} (${Math.round((mem / total) * 100)}%)` : formatBytes(mem),
    value: formatBytes(mem),
    color: TRACE.memory,
    times,
    series: [{ label: system ? 'In use' : 'Private working set', color: TRACE.memory, values: pick((s) => s.memory_rss_bytes), fill: true }],
    max: system && total ? total : undefined,
    format: formatBytes,
    axis: system ? 'memory in use' : 'private working set',
    device: m ? `${gb(total)}${m.memory_type !== 'Unknown' ? ` ${m.memory_type}` : ''}` : undefined,
    stats: m
      ? [
          ['In use', gb(m.in_use_bytes)],
          ['Available', gb(m.available_bytes)],
          ['Committed', `${gb(m.committed_bytes)} / ${gb(m.commit_limit_bytes)}`],
          ['Cached', gb(m.cached_bytes)],
          ['Paged pool', formatBytes(m.paged_pool_bytes)],
          ['Non-paged pool', formatBytes(m.nonpaged_pool_bytes)],
        ]
      : system
        ? [['In use', formatBytes(mem)], ['Committed', formatBytes(last?.memory_vsz_bytes)]]
        : [
            ['Private working set', formatBytes(mem)],
            ['Private commit', formatBytes(last?.memory_vsz_bytes)],
            ['Page faults', `${formatCount(last?.page_faults_per_sec)}/s`],
            ['Working set', bytes(f?.working_set_bytes)],
            ['Main process working set', formatBytes(last?.self_memory_rss_bytes)],
            ...(machine?.memory.total_bytes ? ([['Share of physical memory', percent((mem / machine.memory.total_bytes) * 100)]] as Stat[]) : []),
          ],
    specs: m
      ? [
          ['Speed', m.speed_mhz ? `${m.speed_mhz} MT/s` : pending],
          ['Slots used', m.slots_used ? `${m.slots_used} of ${m.slots_total || m.slots_used}` : pending],
          ['Form factor', d?.static_ready ? m.form_factor : pending],
          ['Hardware reserved', d?.static_ready ? formatBytes(m.hardware_reserved_bytes) : pending],
        ]
      : system
        ? []
        : [
            ['Installed memory', machine?.memory.total_bytes ? gb(machine.memory.total_bytes) : '—'],
            ['Peak working set (main process)', bytes(f?.peak_working_set_bytes)],
            ['Peak commit (main process)', bytes(f?.peak_commit_bytes)],
            ['Paged pool (main process)', bytes(f?.paged_pool_bytes)],
            ['Non-paged pool (main process)', bytes(f?.nonpaged_pool_bytes)],
            ['Page faults since start', count(f?.page_faults)],
          ],
  });

  if (d) {
    for (const disk of d.disks) {
      const h = history[`disk:${disk.id}`] ?? [];
      out.push({
        key: `disk:${disk.id}`,
        name: disk.label,
        detail: [disk.media_type, percent(disk.active_time_pct)].filter(Boolean).join('  '),
        value: percent(disk.active_time_pct),
        color: TRACE.disk,
        times: h.map((p) => p.t),
        series: [{ label: 'Active time', color: TRACE.disk, values: h.map((p) => p.a), fill: true }],
        max: 100,
        format: percent,
        axis: '% active time',
        device: disk.model,
        stats: [
          ['Active time', percent(disk.active_time_pct)],
          ['Average response time', `${disk.avg_response_ms.toFixed(1)} ms`],
          ['Read speed', formatBytesRate(disk.read_bytes_sec)],
          ['Write speed', formatBytesRate(disk.write_bytes_sec)],
        ],
        specs: [
          ['Capacity', disk.capacity_bytes ? gb(disk.capacity_bytes) : pending],
          ['Formatted', disk.formatted_bytes ? gb(disk.formatted_bytes) : pending],
          ['System disk', disk.is_system_disk ? 'Yes' : 'No'],
          ['Page file', disk.has_page_file ? 'Yes' : 'No'],
          ['Type', disk.media_type || pending],
        ],
      });
    }
    const rank = (n: SystemDetails['networks'][number]) => (n.connected ? 0 : 2) + (n.adapter_type === 'virtual' ? 1 : 0);
    for (const n of [...d.networks].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))) {
      const h = history[`net:${n.name}`] ?? [];
      const kind = n.adapter_type === 'wifi' ? 'Wi-Fi' : n.adapter_type === 'virtual' ? 'Virtual' : 'Ethernet';
      out.push({
        key: `net:${n.name}`,
        name: n.name,
        detail: n.connected ? `S ${bitRate(n.send_bytes_sec)}  R ${bitRate(n.recv_bytes_sec)}` : 'Not connected',
        value: bitRate(n.send_bytes_sec + n.recv_bytes_sec),
        color: TRACE.net,
        times: h.map((p) => p.t),
        series: [
          { label: 'Receive', color: TRACE.net, values: h.map((p) => p.b), fill: true },
          { label: 'Send', color: TRACE.netSend, values: h.map((p) => p.a), dashed: true },
        ],
        format: bitRate,
        axis: 'throughput',
        device: n.description,
        stats: [
          ['Send', bitRate(n.send_bytes_sec)],
          ['Receive', bitRate(n.recv_bytes_sec)],
          ...(n.ssid ? ([['SSID', n.ssid]] as Stat[]) : []),
          ...(n.signal_pct != null ? ([['Signal strength', `${n.signal_pct}%`]] as Stat[]) : []),
        ],
        specs: [
          ['Connection type', kind],
          ['Link speed', n.link_speed_bps ? bitRate(n.link_speed_bps / 8) : pending],
          ['IPv4 address', n.ipv4.join(', ') || '—'],
          ['IPv6 address', n.ipv6.join(', ') || '—'],
          ['MAC address', n.mac_address || '—'],
          ['Total sent', formatBytes(n.total_sent_bytes)],
          ['Total received', formatBytes(n.total_received_bytes)],
        ],
      });
    }
    d.gpus.forEach((g, i) => {
      const h = history[`gpu:${g.id}`] ?? [];
      out.push({
        key: `gpu:${g.id}`,
        name: `GPU ${i}`,
        detail: `${g.name}  ${percent(g.utilization_pct)}`,
        value: percent(g.utilization_pct),
        color: TRACE.gpu,
        times: h.map((p) => p.t),
        series: [{ label: 'Utilization', color: TRACE.gpu, values: h.map((p) => p.a), fill: true }],
        max: 100,
        format: percent,
        axis: '% utilization (busiest engine)',
        device: g.name,
        stats: [
          ['Utilization', percent(g.utilization_pct)],
          ['GPU memory', gb(g.dedicated_used_bytes + g.shared_used_bytes)],
          ['Shared memory', `${gb(g.shared_used_bytes)} / ${gb(g.shared_total_bytes)}`],
          ['Dedicated memory', g.dedicated_total_bytes ? `${gb(g.dedicated_used_bytes)} / ${gb(g.dedicated_total_bytes)}` : gb(g.dedicated_used_bytes)],
          ...g.engines.slice(0, 4).map((e): Stat => [`${e.name} engine`, percent(e.pct)]),
        ],
        specs: [
          ['Driver version', g.driver_version || pending],
          ['Driver date', g.driver_date || pending],
          ['Physical location', g.physical_location || pending],
        ],
      });
    });
    out.push(threadsResource(samples, system, windows));
    return out;
  }

  const read = last?.disk_read_bytes_sec ?? 0;
  const write = last?.disk_write_bytes_sec ?? 0;
  if (system && !windows) {
    out.push(networkResource(samples), unavailable('disk', 'Disk I/O', TRACE.disk), unavailable('gpu', 'GPU', TRACE.gpu));
    out.push(threadsResource(samples, system, windows));
    return out;
  }
  out.push({
    key: 'disk',
    name: 'Disk I/O',
    detail: `R ${formatBytesRate(read)}  W ${formatBytesRate(write)}`,
    value: formatBytesRate(read + write),
    color: TRACE.disk,
    times,
    series: [
      { label: 'Read', color: TRACE.disk, values: pick((s) => s.disk_read_bytes_sec), fill: true },
      { label: 'Write', color: TRACE.diskWrite, values: pick((s) => s.disk_write_bytes_sec), dashed: true },
    ],
    format: formatBytesRate,
    axis: 'bytes per second',
    stats: [
      ['Read', formatBytesRate(read)],
      ['Write', formatBytesRate(write)],
      ...(system ? [] : ([['Read since start', bytes(f?.read_bytes)], ['Written since start', bytes(f?.written_bytes)]] as Stat[])),
    ],
    specs: system ? [] : [['Read operations (main process)', count(f?.read_ops)], ['Write operations (main process)', count(f?.write_ops)]],
    note: system ? undefined : 'Process I/O counts every read and write the process issues, so it can differ from Task Manager’s disk column.',
  });

  if (system && !d) {
    out.push(networkResource(samples));
    out.push({
      key: 'gpu',
      name: 'GPU',
      detail: percent(last?.gpu_util_pct ?? 0),
      value: percent(last?.gpu_util_pct ?? 0),
      color: TRACE.gpu,
      times,
      series: [{ label: 'Utilization', color: TRACE.gpu, values: pick((s) => s.gpu_util_pct ?? 0), fill: true }],
      max: 100,
      format: percent,
      axis: '% utilization',
      stats: [['Utilization', percent(last?.gpu_util_pct ?? 0)], ['GPU memory', formatBytes(last?.gpu_mem_bytes)]],
      specs: [],
    });
  }
  out.push(threadsResource(samples, system, windows, f));
  return out;
}

function networkResource(samples: TelemetrySample[]): Resource {
  const last = samples[samples.length - 1];
  const times = samples.map(sampleTime);
  const pick = (f: (s: TelemetrySample) => number) => samples.map(f);
  return {
    key: 'network',
    name: 'Network',
    detail: `S ${bitRate(last?.net_sent_bytes_sec ?? 0)}  R ${bitRate(last?.net_recv_bytes_sec ?? 0)}`,
    value: bitRate((last?.net_sent_bytes_sec ?? 0) + (last?.net_recv_bytes_sec ?? 0)),
    color: TRACE.net,
    times,
    series: [
      { label: 'Receive', color: TRACE.net, values: pick((s) => s.net_recv_bytes_sec), fill: true },
      { label: 'Send', color: TRACE.netSend, values: pick((s) => s.net_sent_bytes_sec), dashed: true },
    ],
    format: bitRate,
    axis: 'all adapters',
    stats: [['Send', bitRate(last?.net_sent_bytes_sec ?? 0)], ['Receive', bitRate(last?.net_recv_bytes_sec ?? 0)]],
    specs: [],
    };
}

function unavailable(key: string, name: string, color: string): Resource {
  return {
    key,
    name,
    detail: 'Not available',
    value: 'Not available',
    color,
    times: [],
    series: [{ label: name, color, values: [] }],
    format: percent,
    axis: 'not collected',
    stats: [],
    specs: [],
    note: `${name} figures are collected on Windows only.`,
  };
}

function threadsResource(samples: TelemetrySample[], system: boolean, windows: boolean, facts?: ProcessFacts | null): Resource {
  const last = samples[samples.length - 1];
  // some Linux kernels, WSL 1 among them, do not report a system-wide handle count
  const handles = !windows && !last?.handle_count ? '—' : (last?.handle_count ?? 0).toLocaleString('en-US');
  return {
      key: 'threads',
      name: 'Threads',
      detail: `${handles} handles`,
      value: formatCount(last?.thread_count),
      color: TRACE.threads,
      times: samples.map(sampleTime),
      series: [{ label: 'Threads', color: TRACE.threads, values: samples.map((s) => s.thread_count), fill: true }],
      format: (v) => Math.round(v).toLocaleString('en-US'),
      axis: 'threads',
      stats: [['Threads', String(last?.thread_count ?? 0)], ['Handles', handles]],
      specs: system
        ? []
        : [
            ['Processes in tree', String(last?.tree_process_count ?? 0)],
            ...(windows
              ? ([
                  ['GDI objects (main process)', count(facts?.gdi_objects)],
                  ['USER objects (main process)', count(facts?.user_objects)],
                  ['Session', count(facts?.session_id)],
                ] as Stat[])
              : []),
          ],
      note: system || !windows
        ? undefined
        : 'Windows does not attribute network or GPU use to a process through the counters TraceBench reads, so they are shown for the entire system only.',
  };
}
