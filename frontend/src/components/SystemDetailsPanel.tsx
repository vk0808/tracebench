import React, { useEffect, useMemo, useState } from 'react';
import { Cpu, MemoryStick, HardDrive, Network, Wifi, MonitorCog } from 'lucide-react';
import type { SystemDetails } from '../types';
import { fetchSystemDetails } from '../api';
import { formatBytes, formatBytesRate } from '../utils/formatters';

type TabKey = 'cpu' | 'memory' | 'disk' | 'ethernet' | 'wifi' | 'gpu';

const TABS: { key: TabKey; label: string; icon: React.ReactNode }[] = [
  { key: 'cpu', label: 'CPU', icon: <Cpu size={13} /> },
  { key: 'memory', label: 'Memory', icon: <MemoryStick size={13} /> },
  { key: 'disk', label: 'Disk', icon: <HardDrive size={13} /> },
  { key: 'ethernet', label: 'Ethernet', icon: <Network size={13} /> },
  { key: 'wifi', label: 'Wi-Fi', icon: <Wifi size={13} /> },
  { key: 'gpu', label: 'GPU', icon: <MonitorCog size={13} /> },
];

function formatGhz(mhz: number): string {
  return mhz > 0 ? `${(mhz / 1000).toFixed(2)} GHz` : 'N/A';
}

function formatUptime(secs: number): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = Math.floor(secs % 60);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d}:${p(h)}:${p(m)}:${p(s)}`;
}

function formatKb(kb: number): string {
  if (kb <= 0) return 'N/A';
  return kb >= 1024 ? `${(kb / 1024).toFixed(kb % 1024 === 0 ? 0 : 1)} MB` : `${kb} KB`;
}

function formatBitsRate(bytesPerSec: number): string {
  const bits = bytesPerSec * 8;
  if (bits >= 1e6) return `${(bits / 1e6).toFixed(1)} Mbps`;
  return `${(bits / 1e3).toFixed(0)} Kbps`;
}

function formatLinkSpeed(bps: number): string {
  if (bps <= 0) return 'N/A';
  if (bps >= 1e9) return `${(bps / 1e9).toFixed(1)} Gbps`;
  return `${(bps / 1e6).toFixed(0)} Mbps`;
}

function formatUsedOfTotal(used: number, total: number): string {
  return total > 0 ? `${formatBytes(used)} / ${formatBytes(total)}` : formatBytes(used);
}

const Stat: React.FC<{ label: string; value: React.ReactNode; large?: boolean }> = ({ label, value, large }) => (
  <div className="min-w-0">
    <div className="text-[11px] text-slate-500 dark:text-slate-400">{label}</div>
    <div
      className={`font-mono font-semibold text-slate-900 dark:text-slate-100 truncate ${large ? 'text-xl' : 'text-xs sm:text-[13px]'}`}
      title={typeof value === 'string' ? value : undefined}
    >
      {value}
    </div>
  </div>
);

const Section: React.FC<{ title?: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3">
    {title && <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2 font-mono">{title}</div>}
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-2.5">{children}</div>
  </div>
);

interface SystemDetailsPanelProps {
  isActive: boolean;
}

export const SystemDetailsPanel: React.FC<SystemDetailsPanelProps> = ({ isActive }) => {
  const [details, setDetails] = useState<SystemDetails | null>(null);
  const [tab, setTab] = useState<TabKey>('cpu');
  const [adapterIdx, setAdapterIdx] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!isActive) return;
    let cancelled = false;
    const load = () => {
      if (document.hidden) return;
      fetchSystemDetails()
        .then((d) => !cancelled && setDetails(d))
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 2000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [isActive]);

  const ethernet = useMemo(() => (details?.networks || []).filter((n) => n.adapter_type === 'ethernet' || n.adapter_type === 'virtual'), [details]);
  const wifi = useMemo(() => (details?.networks || []).filter((n) => n.adapter_type === 'wifi'), [details]);

  const pick = <T,>(key: string, list: T[]): T | undefined => list[Math.min(adapterIdx[key] ?? 0, Math.max(list.length - 1, 0))];

  const selector = (key: string, labels: string[]) =>
    labels.length > 1 ? (
      <select
        aria-label={`Select ${key} adapter`}
        value={Math.min(adapterIdx[key] ?? 0, labels.length - 1)}
        onChange={(e) => setAdapterIdx((p) => ({ ...p, [key]: Number(e.target.value) }))}
        className="bg-transparent text-slate-700 dark:text-slate-300 font-semibold cursor-pointer outline-none text-[11px] font-mono border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1"
      >
        {labels.map((l, i) => (
          <option key={l + i} value={i}>
            {l}
          </option>
        ))}
      </select>
    ) : null;

  const renderBody = () => {
    if (!details) {
      return <div className="text-xs text-slate-500 font-mono py-6 text-center">Loading system details...</div>;
    }
    const { cpu, memory } = details;
    switch (tab) {
      case 'cpu':
        return (
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{cpu.name || 'Processor'}</div>
              <div className="text-[11px] font-mono text-slate-500">Utilization = busy time, as in Task Manager. Utility is the frequency-scaled figure.</div>
            </div>
            <Section>
              <Stat large label="Utilization" value={`${cpu.utilization_pct.toFixed(0)}%`} />
              <Stat large label="Utility (freq-scaled)" value={`${cpu.utility_pct.toFixed(0)}%`} />
              <Stat large label="Speed" value={formatGhz(cpu.speed_mhz)} />
              <Stat large label="Processes" value={cpu.processes.toLocaleString()} />
              <Stat large label="Threads" value={cpu.threads.toLocaleString()} />
              <Stat large label="Handles" value={cpu.handles.toLocaleString()} />
              <Stat large label="Up time" value={formatUptime(cpu.uptime_secs)} />
            </Section>
            <Section title="Specifications">
              <Stat label="Base speed" value={formatGhz(cpu.base_speed_mhz)} />
              <Stat label="Sockets" value={cpu.sockets} />
              <Stat label="Cores" value={cpu.cores || 'N/A'} />
              <Stat label="Logical processors" value={cpu.logical_processors} />
              <Stat label="Virtualization" value={cpu.virtualization == null ? (details.static_ready ? 'N/A' : 'Loading...') : cpu.virtualization ? 'Enabled' : 'Disabled'} />
              <Stat label="L1 cache" value={details.static_ready ? formatKb(cpu.l1_cache_kb) : 'Loading...'} />
              <Stat label="L2 cache" value={details.static_ready ? formatKb(cpu.l2_cache_kb) : 'Loading...'} />
              <Stat label="L3 cache" value={details.static_ready ? formatKb(cpu.l3_cache_kb) : 'Loading...'} />
            </Section>
          </div>
        );
      case 'memory':
        return (
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-3 flex-wrap">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {formatBytes(memory.total_bytes)} {memory.memory_type !== 'Unknown' ? memory.memory_type : ''}
              </div>
              <div className="text-[11px] font-mono text-slate-500">In use = total - available</div>
            </div>
            <Section>
              <Stat large label="In use" value={formatBytes(memory.in_use_bytes)} />
              <Stat large label="Available" value={formatBytes(memory.available_bytes)} />
              <Stat large label="Committed" value={formatUsedOfTotal(memory.committed_bytes, memory.commit_limit_bytes)} />
              <Stat large label="Cached" value={formatBytes(memory.cached_bytes)} />
              <Stat label="Paged pool" value={formatBytes(memory.paged_pool_bytes)} />
              <Stat label="Non-paged pool" value={formatBytes(memory.nonpaged_pool_bytes)} />
              <Stat label="Standby" value={formatBytes(memory.standby_bytes)} />
              <Stat label="Modified" value={formatBytes(memory.modified_bytes)} />
              <Stat label="Free" value={formatBytes(memory.free_bytes)} />
            </Section>
            <Section title="Hardware">
              <Stat label="Speed" value={memory.speed_mhz > 0 ? `${memory.speed_mhz} MT/s` : details.static_ready ? 'N/A' : 'Loading...'} />
              <Stat label="Slots used" value={details.static_ready ? `${memory.slots_used} of ${memory.slots_total || memory.slots_used}` : 'Loading...'} />
              <Stat label="Form factor" value={details.static_ready ? memory.form_factor : 'Loading...'} />
              <Stat label="Hardware reserved" value={details.static_ready ? formatBytes(memory.hardware_reserved_bytes) : 'Loading...'} />
            </Section>
          </div>
        );
      case 'disk':
        return (
          <div className="space-y-3">
            {details.disks.length === 0 && <div className="text-xs text-slate-500 font-mono py-4 text-center">No physical disks reported yet.</div>}
            {details.disks.map((d) => (
              <div key={d.id} className="space-y-2">
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{d.label}</div>
                  <div className="text-[11px] font-mono text-slate-500">{[d.model, d.media_type].filter(Boolean).join(' - ')}</div>
                </div>
                <Section>
                  <Stat large label="Active time" value={`${d.active_time_pct.toFixed(0)}%`} />
                  <Stat large label="Average response time" value={`${d.avg_response_ms.toFixed(1)} ms`} />
                  <Stat large label="Read speed" value={formatBytesRate(d.read_bytes_sec)} />
                  <Stat large label="Write speed" value={formatBytesRate(d.write_bytes_sec)} />
                  <Stat label="Capacity" value={d.capacity_bytes > 0 ? formatBytes(d.capacity_bytes) : details.static_ready ? 'N/A' : 'Loading...'} />
                  <Stat label="Formatted" value={d.formatted_bytes > 0 ? formatBytes(d.formatted_bytes) : details.static_ready ? 'N/A' : 'Loading...'} />
                  <Stat label="System disk" value={d.is_system_disk ? 'Yes' : 'No'} />
                  <Stat label="Page file" value={d.has_page_file ? 'Yes' : 'No'} />
                  <Stat label="Type" value={d.media_type || (details.static_ready ? 'N/A' : 'Loading...')} />
                </Section>
              </div>
            ))}
          </div>
        );
      case 'ethernet':
      case 'wifi': {
        const list = tab === 'ethernet' ? ethernet : wifi;
        const n = pick(tab, list);
        if (!n) return <div className="text-xs text-slate-500 font-mono py-4 text-center">No {tab === 'wifi' ? 'Wi-Fi' : 'Ethernet'} adapters found.</div>;
        return (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{n.name}</div>
              {selector(tab, list.map((a) => a.name))}
            </div>
            <div className="text-[11px] font-mono text-slate-500 -mt-1">{n.description || (details.static_ready ? '' : 'Loading adapter description...')}</div>
            <Section>
              <Stat large label="Send" value={formatBitsRate(n.send_bytes_sec)} />
              <Stat large label="Receive" value={formatBitsRate(n.recv_bytes_sec)} />
              <Stat large label="Link speed" value={formatLinkSpeed(n.link_speed_bps)} />
              <Stat large label="Status" value={n.connected ? 'Connected' : 'Disconnected'} />
            </Section>
            <Section title="Adapter">
              {tab === 'wifi' && <Stat label="SSID" value={n.ssid || 'N/A'} />}
              {tab === 'wifi' && <Stat label="Signal strength" value={n.signal_pct != null ? `${n.signal_pct}%` : 'N/A'} />}
              <Stat label="Connection type" value={tab === 'wifi' ? 'Wi-Fi' : n.adapter_type === 'virtual' ? 'Virtual' : 'Ethernet'} />
              <Stat label="IPv4 address" value={n.ipv4.join(', ') || 'N/A'} />
              <Stat label="IPv6 address" value={n.ipv6.join(', ') || 'N/A'} />
              <Stat label="MAC address" value={n.mac_address || 'N/A'} />
              <Stat label="Total sent" value={formatBytes(n.total_sent_bytes)} />
              <Stat label="Total received" value={formatBytes(n.total_received_bytes)} />
            </Section>
          </div>
        );
      }
      case 'gpu': {
        const g = pick('gpu', details.gpus);
        if (!g) return <div className="text-xs text-slate-500 font-mono py-4 text-center">No GPU data yet.</div>;
        return (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{g.name}</div>
              {selector('gpu', details.gpus.map((x) => x.name))}
            </div>
            <Section>
              <Stat large label="Utilization" value={`${g.utilization_pct.toFixed(0)}%`} />
              <Stat large label="Dedicated GPU memory" value={formatUsedOfTotal(g.dedicated_used_bytes, g.dedicated_total_bytes)} />
              <Stat large label="Shared GPU memory" value={formatUsedOfTotal(g.shared_used_bytes, g.shared_total_bytes)} />
              <Stat large label="GPU memory" value={formatBytes(g.dedicated_used_bytes + g.shared_used_bytes)} />
            </Section>
            {g.engines.length > 0 && (
              <Section title="Engines (busiest engine type = utilization)">
                {g.engines.slice(0, 8).map((e) => (
                  <Stat key={e.name} label={e.name} value={`${e.pct.toFixed(0)}%`} />
                ))}
              </Section>
            )}
            <Section title="Driver">
              <Stat label="Driver version" value={g.driver_version || (details.static_ready ? 'N/A' : 'Loading...')} />
              <Stat label="Driver date" value={g.driver_date || (details.static_ready ? 'N/A' : 'Loading...')} />
              <Stat label="Physical location" value={g.physical_location || (details.static_ready ? 'N/A' : 'Loading...')} />
            </Section>
          </div>
        );
      }
    }
  };

  return (
    <div id="system-details" className="scroll-mt-4 bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">System Hardware Details</h3>
        <div role="tablist" className="flex items-center gap-1 flex-wrap">
          {TABS.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold font-mono transition-colors ${
                tab === t.key
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="p-4">{renderBody()}</div>
    </div>
  );
};
