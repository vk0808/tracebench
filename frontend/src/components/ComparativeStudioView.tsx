import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ProcessInfo, TelemetrySample, BenchmarkSession, ComparisonResult } from '../types';
import { fetchSessions, compareSessions, fetchProcesses } from '../api';
import { MetricCard } from './MetricCard';
import { AppIcon } from './AppIcon';
import { findInstance, identityOf, samplesAcrossRestarts } from './appIdentity';
import {
  formatBytes,
  formatBytesRate,
  formatMemoryMb,
  formatCpu,
  formatCount,
  formatDuration,
} from '../utils/formatters';
import {
  GitCompare,
  Plus,
  X,
  Search,
  Activity,
  Cpu,
  Database,
  HardDrive,
  Award,
  Layers,
  Clock,
  RotateCcw,
  Sliders,
  ChevronRight,
  TrendingDown,
  TrendingUp,
  LayoutGrid,
  Maximize2,
} from 'lucide-react';

interface ComparedApp {
  /** Current process; changes when the application restarts. */
  pid: number;
  pastPids?: number[];
  path?: string;
  detail?: string;
  name: string;
  color: string;
  fillColor: string;
}

const PALETTE = [
  { color: '#0ea5e9', fill: 'rgba(14, 165, 233, 0.08)', name: 'Sky' },
  { color: '#10b981', fill: 'rgba(16, 185, 129, 0.08)', name: 'Emerald' },
  { color: '#f59e0b', fill: 'rgba(245, 158, 11, 0.08)', name: 'Amber' },
  { color: '#a855f7', fill: 'rgba(168, 85, 247, 0.08)', name: 'Purple' },
  { color: '#f43f5e', fill: 'rgba(244, 63, 94, 0.08)', name: 'Rose' },
  { color: '#06b6d4', fill: 'rgba(6, 182, 212, 0.08)', name: 'Cyan' },
  { color: '#8b5cf6', fill: 'rgba(139, 92, 246, 0.08)', name: 'Violet' },
  { color: '#ec4899', fill: 'rgba(236, 72, 153, 0.08)', name: 'Pink' },
  { color: '#22c55e', fill: 'rgba(34, 197, 94, 0.08)', name: 'Green' },
  { color: '#f97316', fill: 'rgba(249, 115, 22, 0.08)', name: 'Orange' },
  { color: '#3b82f6', fill: 'rgba(59, 130, 246, 0.08)', name: 'Blue' },
  { color: '#14b8a6', fill: 'rgba(20, 184, 166, 0.08)', name: 'Teal' },
];

const RunComparison: React.FC<{ result: ComparisonResult }> = ({ result: r }) => {
  const avgA = r.session_a.avg_cpu_pct ?? 0;
  const avgB = r.session_b.avg_cpu_pct ?? 0;
  const signed = (v: number) => {
    const text = v.toFixed(1);
    return Number(text) === 0 ? '0.0' : v > 0 ? `+${text}` : text;
  };
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  const rows: [label: string, a: string, b: string, change: string][] = [
    ['Average CPU', `${avgA.toFixed(1)}%`, `${avgB.toFixed(1)}%`, `${signed(avgB - avgA)} points`],
    ['CPU time (core-seconds)', r.cpu_core_seconds_a.toFixed(1), r.cpu_core_seconds_b.toFixed(1), `${signed(r.cpu_core_seconds_delta_pct)}%`],
    ['Peak memory', formatBytes(r.peak_rss_a), formatBytes(r.peak_rss_b), `${signed(r.peak_rss_delta_pct)}%`],
    ['Recording length', seconds(r.session_a.duration_ms), seconds(r.session_b.duration_ms), `${signed(r.duration_delta_ms / 1000)} s`],
  ];
  const a = r.session_a.hardware_snapshot ?? {};
  const b = r.session_b.hardware_snapshot ?? {};
  const exe = (path?: string) => path?.split(/[\\/]/).pop() ?? '';
  const known = (h?: string) => !!h && /^[0-9a-f]{64}$/.test(h);
  const identity =
    known(a.target_sha256) && a.target_sha256 === b.target_sha256
      ? `Same binary: ${exe(a.target_path)} (SHA-256 ${a.target_sha256.slice(0, 12)}).`
      : a.target_path && b.target_path && exe(a.target_path).toLowerCase() === exe(b.target_path).toLowerCase()
        ? `Different builds of ${exe(a.target_path)}: SHA-256 ${String(a.target_sha256).slice(0, 12)} against ${String(b.target_sha256).slice(0, 12)}.`
        : a.target_path && b.target_path
          ? `Different programs: ${exe(a.target_path)} against ${exe(b.target_path)}.`
          : 'At least one run has no executable information (imported or whole-system), so TraceBench cannot say whether they match.';

  return (
    <div className="space-y-2">
      <p className="text-[13px] font-semibold">{identity}</p>
      <table className="w-full text-left text-[13px]">
        <thead className="text-xs text-slate-500">
          <tr>
            <th className="py-1.5 font-normal">Measure</th>
            <th className="py-1.5 text-right font-normal">Run A</th>
            <th className="py-1.5 text-right font-normal">Run B</th>
            <th className="py-1.5 text-right font-normal">B vs A</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map(([label, a, b, change]) => (
            <tr key={label}>
              <td className="py-1.5">{label}</td>
              <td className="readout py-1.5 text-right">{a}</td>
              <td className="readout py-1.5 text-right">{b}</td>
              <td className="readout py-1.5 text-right font-semibold">{change}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-slate-500">
        TraceBench does not know when your workload started or finished, so recording length is not a speed result. CPU time
        compares fairly only when both recordings cover the same work.
      </p>
    </div>
  );
};

interface ComparativeStudioViewProps {
  processes: ProcessInfo[];
  samplesByPid: Record<number, TelemetrySample[]>;
  isDarkTheme?: boolean;
  onTargetsChange: (pids: number[]) => void;
}

const ComparativeStudioViewComponent: React.FC<ComparativeStudioViewProps> = ({
  processes,
  samplesByPid,
  isDarkTheme = true,
  onTargetsChange,
}) => {
  // Mode toggle: Live Running Apps vs Saved Benchmark Traces
  const [mode, setMode] = useState<'live' | 'historical'>('live');

  // Presentation layout: Overlaid vs Individual Running Cards (persisted)
  const [viewLayout, setViewLayout] = useState<'overlaid' | 'individual'>(() => {
    return (localStorage.getItem('tb_comparative_layout') as any) || 'overlaid';
  });

  useEffect(() => {
    localStorage.setItem('tb_comparative_layout', viewLayout);
  }, [viewLayout]);

  // Multi-App Comparison State (persisted in localStorage)
  const [comparedApps, setComparedApps] = useState<ComparedApp[]>(() => {
    try {
      const saved = localStorage.getItem('tb_compared_apps');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  });
  const [showAddModal, setShowAddModal] = useState(false);
  const [addSearchTerm, setAddSearchTerm] = useState('');
  const [windowPoints, setWindowPoints] = useState<number>(40); // Smooth fixed rolling window of 40 samples
  const [isLiveTail, setIsLiveTail] = useState<boolean>(true);
  const [sliderOffsetIndex, setSliderOffsetIndex] = useState<number>(0);
  const [colorPickerPid, setColorPickerPid] = useState<number | null>(null);

  // Close color picker on outside click
  useEffect(() => {
    const handleClickOutside = () => setColorPickerPid(null);
    if (colorPickerPid !== null) {
      window.addEventListener('click', handleClickOutside);
      return () => window.removeEventListener('click', handleClickOutside);
    }
  }, [colorPickerPid]);

  // Historical Comparison State
  const [sessions, setSessions] = useState<BenchmarkSession[]>([]);
  const [sessionAId, setSessionAId] = useState<string>('');
  const [sessionBId, setSessionBId] = useState<string>('');
  const [historicalComparison, setHistoricalComparison] = useState<ComparisonResult | null>(null);
  const [historicalLoading, setHistoricalLoading] = useState(false);

  // Initialize with top 2 running processes if none chosen & nothing saved
  useEffect(() => {
    if (comparedApps.length === 0 && processes.length >= 2) {
      try {
        const saved = localStorage.getItem('tb_compared_apps');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const valid = parsed.filter((p: any) => processes.some((pr) => pr.pid === p.pid));
            if (valid.length > 0) {
              setComparedApps(valid);
              syncMonitoredTargets(valid);
              return;
            }
          }
        }
      } catch {}

      const topApps = processes
        .filter((p) => p.pid > 0 && p.cpu_usage > 0.1)
        .slice(0, 2);

      const defaults = (topApps.length >= 2 ? topApps : processes.slice(0, 2)).map(
        (p, idx) => ({
          pid: p.pid,
          name: p.name,
          color: PALETTE[idx % PALETTE.length].color,
          fillColor: PALETTE[idx % PALETTE.length].fill,
        })
      );
      setComparedApps(defaults);
      syncMonitoredTargets(defaults);
      localStorage.setItem('tb_compared_apps', JSON.stringify(defaults));
      localStorage.setItem('tb_compared_pids', JSON.stringify(defaults.map((d) => d.pid)));
    }
  }, [processes]);

  const running = useMemo(() => new Set(processes.map((p) => p.pid)), [processes]);
  const latest = useRef({ comparedApps, samplesByPid });
  latest.current = { comparedApps, samplesByPid };

  // Process ids go stale when an app restarts. An app counts as gone only when its samples have stopped
  // and a freshly read process list no longer has its id; then the same program is followed.
  useEffect(() => {
    let cancelled = false;
    const follow = async () => {
      const silent = latest.current.comparedApps.filter((app) => {
        const last = latest.current.samplesByPid[app.pid]?.at(-1)?.wall_clock_ms ?? 0;
        return Date.now() - last > 4000;
      });
      if (silent.length === 0) return;
      const list = await fetchProcesses();
      if (cancelled) return;
      const alive = new Set(list.map((p) => p.pid));
      const apps = latest.current.comparedApps;
      const used = new Set(apps.map((a) => a.pid));
      let changed = false;
      const next = apps.map((app) => {
        if (alive.has(app.pid)) return app;
        const found = findInstance(app, list, used);
        if (!found) return app;
        used.add(found.pid);
        changed = true;
        return { ...app, ...identityOf(found), pid: found.pid, pastPids: [...(app.pastPids ?? []), app.pid].slice(-5) };
      });
      if (changed) {
        setComparedApps(next);
        syncMonitoredTargets(next);
      }
    };
    const timer = setInterval(() => follow().catch(() => {}), 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // Synchronize backend monitoring when compared apps change
  const syncMonitoredTargets = (apps: ComparedApp[]) => {
    const pids = apps.map((a) => a.pid);
    localStorage.setItem('tb_compared_apps', JSON.stringify(apps));
    localStorage.setItem('tb_compared_pids', JSON.stringify(pids));
    onTargetsChange(pids);
  };

  // remember what each entry is, so it can be found again after a restart
  useEffect(() => {
    const unknown = comparedApps.some((a) => a.path === undefined && processes.some((p) => p.pid === a.pid));
    if (!unknown) return;
    const next = comparedApps.map((a) => {
      const p = processes.find((x) => x.pid === a.pid);
      return a.path === undefined && p ? { ...a, ...identityOf(p) } : a;
    });
    setComparedApps(next);
    syncMonitoredTargets(next);
  }, [processes, comparedApps]);

  const handleAddApp = (proc: ProcessInfo) => {
    if (comparedApps.some((a) => a.pid === proc.pid)) return;
    const nextIdx = comparedApps.length;
    const newApp: ComparedApp = {
      pid: proc.pid,
      ...identityOf(proc),
      color: PALETTE[nextIdx % PALETTE.length].color,
      fillColor: PALETTE[nextIdx % PALETTE.length].fill,
    };
    const next = [...comparedApps, newApp];
    setComparedApps(next);
    syncMonitoredTargets(next);
    setShowAddModal(false);
    setAddSearchTerm('');
  };

  const handleRemoveApp = (pid: number) => {
    const next = comparedApps.filter((a) => a.pid !== pid);
    setComparedApps(next);
    syncMonitoredTargets(next);
  };

  const handleUpdateAppColor = (pid: number, color: string, fill?: string) => {
    const fillColor = fill || `${color}14`;
    const next = comparedApps.map((a) =>
      a.pid === pid ? { ...a, color, fillColor } : a
    );
    setComparedApps(next);
    syncMonitoredTargets(next);
    setColorPickerPid(null);
  };

  // Compute stats for each compared app (Maintains STABLE order of comparedApps)
  const appStats = useMemo(() => {
    return comparedApps.map((app) => {
      const samples = samplesAcrossRestarts(app, samplesByPid);
      if (samples.length === 0) {
        return {
          ...app,
          currentCpu: 0,
          peakCpu: 0,
          avgCpu: 0,
          currentRssMb: 0,
          peakRssMb: 0,
          diskRateMb: 0,
          sampleCount: 0,
        };
      }
      let totalCpu = 0;
      let peakCpu = 0;
      let peakRss = 0;
      for (const s of samples) {
        totalCpu += s.cpu_total_pct;
        if (s.cpu_total_pct > peakCpu) peakCpu = s.cpu_total_pct;
        if (s.memory_rss_bytes > peakRss) peakRss = s.memory_rss_bytes;
      }
      const latest = samples[samples.length - 1];
      return {
        ...app,
        currentCpu: latest.cpu_total_pct,
        peakCpu,
        avgCpu: totalCpu / samples.length,
        currentRssMb: latest.memory_rss_bytes / (1024 * 1024),
        peakRssMb: peakRss / (1024 * 1024),
        diskRateMb: (latest.disk_read_bytes_sec + latest.disk_write_bytes_sec) / (1024 * 1024),
        sampleCount: samples.length,
      };
    });
  }, [comparedApps, samplesByPid]);

  // Maximum scrollable offset across all compared apps
  const maxRefSamplesLen = useMemo(() => {
    let max = 0;
    for (const app of comparedApps) {
      const len = (samplesAcrossRestarts(app, samplesByPid)).length;
      if (len > max) max = len;
    }
    return max;
  }, [comparedApps, samplesByPid]);

  const maxSliderOffset = Math.max(0, maxRefSamplesLen - windowPoints);

  // Smooth, non-jumping rolling time series alignment with scrollable historical window
  const { labels, streamDataByPid } = useMemo(() => {
    // Determine the reference sample stream (the one with the most samples)
    let refSamples: TelemetrySample[] = [];
    for (const app of comparedApps) {
      const s = samplesAcrossRestarts(app, samplesByPid);
      if (s.length > refSamples.length) {
        refSamples = s;
      }
    }

    // Take either live tail or past slice smoothly
    let visibleRef: TelemetrySample[] = [];
    if (isLiveTail || refSamples.length <= windowPoints) {
      visibleRef = refSamples.slice(-windowPoints);
    } else {
      const safeOffset = Math.max(0, Math.min(sliderOffsetIndex, Math.max(0, refSamples.length - windowPoints)));
      visibleRef = refSamples.slice(safeOffset, safeOffset + windowPoints);
    }

    // Format smooth wall-clock labels from the reference stream
    const smoothLabels = visibleRef.map((s, idx) => {
      const wallTime = s.wall_clock_ms || Date.now() - (visibleRef[visibleRef.length - 1].timestamp_ms - s.timestamp_ms);
      const d = new Date(wallTime);
      const h = d.getHours().toString().padStart(2, '0');
      const m = d.getMinutes().toString().padStart(2, '0');
      const sec = d.getSeconds().toString().padStart(2, '0');
      return `${h}:${m}:${sec}`;
    });

    // Extract exact data arrays for each app aligned by length
    const dataMap: Record<
      number,
      {
        cpu: (number | null)[];
        memory: (number | null)[];
        disk: (number | null)[];
        threads: (number | null)[];
        rawCpu: number[];
        rawMemory: number[];
        rawDisk: number[];
        rawThreads: number[];
        labels: string[];
      }
    > = {};

    for (const app of comparedApps) {
      const allAppSamples = samplesAcrossRestarts(app, samplesByPid);
      let appSamples: TelemetrySample[] = [];
      if (isLiveTail || allAppSamples.length <= windowPoints) {
        appSamples = allAppSamples.slice(-windowPoints);
      } else {
        const safeOffset = Math.max(0, Math.min(sliderOffsetIndex, Math.max(0, allAppSamples.length - windowPoints)));
        appSamples = allAppSamples.slice(safeOffset, safeOffset + windowPoints);
      }
      
      const appLabels = appSamples.map((s) => {
        const wallTime = s.wall_clock_ms || Date.now();
        const d = new Date(wallTime);
        const h = d.getHours().toString().padStart(2, '0');
        const m = d.getMinutes().toString().padStart(2, '0');
        const sec = d.getSeconds().toString().padStart(2, '0');
        return `${h}:${m}:${sec}`;
      });

      const rawCpu = appSamples.map((s) => Number(Math.min(s.cpu_total_pct, 100.0).toFixed(1)));
      const rawMemory = appSamples.map((s) => Number((s.memory_rss_bytes / (1024 * 1024)).toFixed(1)));
      const rawDisk = appSamples.map((s) =>
        Number(((s.disk_read_bytes_sec + s.disk_write_bytes_sec) / (1024 * 1024)).toFixed(2))
      );
      const rawThreads = appSamples.map((s) => s.thread_count);

      // In Overlaid mode, right-align data points by prefixing nulls so data array matches smoothLabels length exactly!
      // This prevents the line from starting at the far left and jumping when new points arrive.
      const padLen = Math.max(0, smoothLabels.length - rawCpu.length);
      const prefixNulls: null[] = new Array(padLen).fill(null);

      const alignedCpu: (number | null)[] = [...prefixNulls, ...rawCpu];
      const alignedMemory: (number | null)[] = [...prefixNulls, ...rawMemory];
      const alignedDisk: (number | null)[] = [...prefixNulls, ...rawDisk];
      const alignedThreads: (number | null)[] = [...prefixNulls, ...rawThreads];

      dataMap[app.pid] = {
        cpu: alignedCpu,
        memory: alignedMemory,
        disk: alignedDisk,
        threads: alignedThreads,
        rawCpu,
        rawMemory,
        rawDisk,
        rawThreads,
        labels: appLabels,
      };
    }

    return { labels: smoothLabels, streamDataByPid: dataMap };
  }, [comparedApps, samplesByPid, windowPoints, isLiveTail, sliderOffsetIndex]);

  // Historical runs loader
  useEffect(() => {
    if (mode === 'historical') {
      fetchSessions().then((data) => {
        setSessions(data);
        if (data.length >= 2 && !sessionAId) {
          setSessionAId(data[1].session_id);
          setSessionBId(data[0].session_id);
        }
      });
    }
  }, [mode]);

  const handleRunHistoricalComparison = async () => {
    if (!sessionAId || !sessionBId || sessionAId === sessionBId) return;
    setHistoricalLoading(true);
    try {
      const res = await compareSessions(sessionAId, sessionBId);
      setHistoricalComparison(res);
    } catch (err) {
      console.error('Historical compare failed:', err);
    } finally {
      setHistoricalLoading(false);
    }
  };

  return (
    <div className="space-y-4 w-full">
      {/* Top Header, Mode Switcher & View Layout Switcher */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <GitCompare size={18} className="text-blue-500" />
              Comparative Benchmark Studio
            </h2>
            <span className="text-[10px] bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-2 py-0.5 rounded-full font-semibold uppercase">
              Live Multi-App (2+)
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Compare 2 or more running applications in real time, overlaid or running side-by-side individually
          </p>
        </div>

        {/* View Switchers: Mode & Layout */}
        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          {/* Overlaid vs Individual Running Toggle */}
          {mode === 'live' && (
            <div className="flex items-center bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold">
              <button
                onClick={() => setViewLayout('overlaid')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                  viewLayout === 'overlaid'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Overlay all applications on single shared graphs"
              >
                <GitCompare size={13} />
                <span>Overlaid Charts</span>
              </button>
              <button
                onClick={() => setViewLayout('individual')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                  viewLayout === 'individual'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="View each application running on its own dedicated individual card"
              >
                <LayoutGrid size={13} />
                <span>Running Individual Cards</span>
              </button>
            </div>
          )}

          {/* Mode Pill Toggle: Live vs Historical */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold">
            <button
              onClick={() => setMode('live')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                mode === 'live'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Live Running Apps ({comparedApps.length})
            </button>
            <button
              onClick={() => setMode('historical')}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                mode === 'historical'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Historical Traces
            </button>
          </div>
        </div>
      </div>

      {mode === 'live' ? (
        <>
          {/* Compared Apps Selection & Management Strip */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Active Comparative Candidates ({comparedApps.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowAddModal(true)}
                  className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3 py-1.5 rounded-xl transition shadow-xs active:scale-95 cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Add App to Compare</span>
                </button>
                {comparedApps.length > 0 && (
                  <button
                    onClick={() => {
                      setComparedApps([]);
                      syncMonitoredTargets([]);
                    }}
                    className="text-xs text-slate-500 hover:text-rose-500 font-semibold px-2 py-1 transition cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>

            {/* App Chips Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {appStats.map((app) => (
                <div
                  key={app.pid}
                  className="bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800/80 rounded-xl p-3 flex items-center justify-between gap-2 shadow-2xs relative"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {/* App Icon with Embedded Clickable Color Swatch */}
                    <div className="relative shrink-0">
                      <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
                        <AppIcon name={app.name} pid={app.pid} size={18} />
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setColorPickerPid(colorPickerPid === app.pid ? null : app.pid);
                        }}
                        className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white dark:border-slate-900 shadow-sm hover:scale-125 transition cursor-pointer"
                        style={{ backgroundColor: app.color }}
                        title="Click to change application trace color"
                      />
                      {colorPickerPid === app.pid && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute top-full left-0 mt-2 p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl z-50 w-48 animate-in fade-in zoom-in-95"
                        >
                          <div className="text-[10px] font-bold uppercase text-slate-400 mb-1.5 font-mono">Trace Color</div>
                          <div className="grid grid-cols-4 gap-1.5 mb-2">
                            {PALETTE.map((pal) => (
                              <button
                                key={pal.color}
                                type="button"
                                onClick={() => handleUpdateAppColor(app.pid, pal.color, pal.fill)}
                                className={`w-6 h-6 rounded-lg transition hover:scale-110 cursor-pointer flex items-center justify-center ${
                                  app.color === pal.color
                                    ? 'ring-2 ring-blue-500 ring-offset-1 dark:ring-offset-slate-900'
                                    : ''
                                }`}
                                style={{ backgroundColor: pal.color }}
                                title={pal.name}
                              />
                            ))}
                          </div>
                          <label className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300 pt-1.5 border-t border-slate-100 dark:border-slate-800 cursor-pointer">
                            <span>Custom:</span>
                            <input
                              type="color"
                              value={app.color}
                              onChange={(e) => handleUpdateAppColor(app.pid, e.target.value)}
                              className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {app.name}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono flex items-center gap-2 mt-0.5">
                        <span title={app.path}>PID {app.pid}</span>
                        {app.detail && <span className="max-w-40 truncate">{app.detail}</span>}
                        {!!app.pastPids?.length && <span title={`Earlier process ids: ${app.pastPids.join(', ')}`}>restarted {app.pastPids.length}×</span>}
                        {!running.has(app.pid) && <span className="text-amber-500">not running</span>}
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {formatCpu(app.currentCpu)} CPU
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => handleRemoveApp(app.pid)}
                    title="Remove from comparison"
                    className="p-1 text-slate-400 hover:text-rose-500 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg transition shrink-0 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}

              {comparedApps.length === 0 && (
                <div className="col-span-full py-6 text-center text-slate-400 text-xs">
                  No applications selected. Click{' '}
                  <span className="font-bold text-blue-500">"Add App to Compare"</span> to add 2 or
                  more running applications.
                </div>
              )}
            </div>
          </div>

          {/* Time Window Presets & Historical Timeline Scrubber Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-xs flex flex-col md:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Buffer:
              </span>
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl text-xs font-semibold">
                {[
                  { label: '20 pts (~10s)', pts: 20 },
                  { label: '40 pts (~30s)', pts: 40 },
                  { label: '80 pts (~1m)', pts: 80 },
                  { label: '150 pts (~3m)', pts: 150 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    onClick={() => {
                      setWindowPoints(preset.pts);
                      setIsLiveTail(true);
                    }}
                    className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                      windowPoints === preset.pts && isLiveTail
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive Timeline Scrubber (Scroll to Past) */}
            <div className="flex-1 w-full flex items-center gap-3 px-2">
              <span className="text-xs font-mono text-slate-400 shrink-0">
                {isLiveTail ? 'Live (Latest)' : `-${Math.max(0, Math.round((maxSliderOffset - sliderOffsetIndex) / 10))}s ago`}
              </span>
              <input
                type="range"
                min={0}
                max={maxSliderOffset}
                value={isLiveTail ? maxSliderOffset : sliderOffsetIndex}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setSliderOffsetIndex(val);
                  if (val >= maxSliderOffset) {
                    setIsLiveTail(true);
                  } else {
                    setIsLiveTail(false);
                  }
                }}
                disabled={maxSliderOffset === 0}
                className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-600 disabled:opacity-40"
              />
              <span className="text-xs font-mono text-slate-400 shrink-0">
                {Math.round(maxRefSamplesLen / 10)}s Trace
              </span>
            </div>

            {/* Live Tail Toggle Button */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setIsLiveTail(true)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold font-mono border transition cursor-pointer ${
                  isLiveTail
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800/80 shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 hover:bg-slate-200'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${isLiveTail ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                {isLiveTail ? 'LIVE STREAMING' : 'PAUSED (Click for Live)'}
              </button>
            </div>
          </div>

          {/* VIEW MODE 1: OVERLAID VIEW */}
          {viewLayout === 'overlaid' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* 1. CPU Utilization Overlay */}
              <MetricCard
                title="Live Comparative CPU Utilization %"
                labels={labels}
                currentValue={`${comparedApps.length} Apps Overlaid`}
                unit="percent"
                datasets={comparedApps.map((app) => ({
                  label: `${app.name} (#${app.pid})`,
                  data: streamDataByPid[app.pid]?.cpu || [],
                  borderColor: app.color,
                  backgroundColor: app.fillColor,
                  fill: false,
                  borderWidth: 2,
                }))}
                isDarkTheme={isDarkTheme}
              />

              {/* 2. Memory Footprint Overlay */}
              <MetricCard
                title="Live Comparative Memory Footprint"
                labels={labels}
                currentValue={`${comparedApps.length} Apps Overlaid`}
                unit="memoryMb"
                datasets={comparedApps.map((app) => ({
                  label: `${app.name} (#${app.pid})`,
                  data: streamDataByPid[app.pid]?.memory || [],
                  borderColor: app.color,
                  backgroundColor: app.fillColor,
                  fill: false,
                  borderWidth: 2,
                }))}
                isDarkTheme={isDarkTheme}
              />

              {/* 3. Disk I/O Rate Overlay */}
              <MetricCard
                title="Live Comparative Disk Throughput"
                labels={labels}
                currentValue={`${comparedApps.length} Apps Overlaid`}
                unit="diskMbSec"
                datasets={comparedApps.map((app) => ({
                  label: `${app.name} (#${app.pid})`,
                  data: streamDataByPid[app.pid]?.disk || [],
                  borderColor: app.color,
                  backgroundColor: app.fillColor,
                  fill: false,
                  borderWidth: 2,
                }))}
                isDarkTheme={isDarkTheme}
              />

              {/* 4. Concurrency & Thread Density Overlay */}
              <MetricCard
                title="Live Comparative Thread & Concurrency Count"
                labels={labels}
                currentValue={`${comparedApps.length} Apps Overlaid`}
                unit="count"
                datasets={comparedApps.map((app) => ({
                  label: `${app.name} (#${app.pid})`,
                  data: streamDataByPid[app.pid]?.threads || [],
                  borderColor: app.color,
                  backgroundColor: app.fillColor,
                  fill: false,
                  borderWidth: 2,
                }))}
                isDarkTheme={isDarkTheme}
              />
            </div>
          )}

          {/* VIEW MODE 2: INDIVIDUAL RUNNING CARDS (Side-by-Side per Application) */}
          {viewLayout === 'individual' && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {comparedApps.map((app, idx) => {
                const appData = streamDataByPid[app.pid] || { cpu: [], memory: [], disk: [], threads: [], labels: [] };
                const stat = appStats.find((s) => s.pid === app.pid);
                return (
                  <div
                    key={app.pid}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4"
                  >
                    {/* App Card Header */}
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0">
                          <AppIcon name={app.name} pid={app.pid} size={22} />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <span>{app.name}</span>
                            <span className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded font-mono">
                              PID {app.pid}{!running.has(app.pid) && " · not running"}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                            Candidate Workload #{idx + 1}
                          </div>
                        </div>
                      </div>

                      {/* Mini Live Stat Badges */}
                      <div className="flex items-center gap-2 font-mono text-xs">
                        <div className="bg-slate-50 dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 text-right">
                          <span className="text-[9px] text-slate-400 uppercase block">CPU</span>
                          <span className="font-bold text-cyan-600 dark:text-cyan-400">
                            {stat ? formatCpu(stat.currentCpu) : '0.0%'}
                          </span>
                        </div>
                        <div className="bg-slate-50 dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 text-right">
                          <span className="text-[9px] text-slate-400 uppercase block">RAM</span>
                          <span className="font-bold text-indigo-600 dark:text-indigo-400">
                            {stat ? formatMemoryMb(stat.currentRssMb) : '0 MB'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* App Individual CPU & Memory Chart */}
                    <div className="space-y-3">
                      <MetricCard
                        title={`${app.name} — Individual CPU Utilization`}
                        labels={appData.labels.length > 0 ? appData.labels : labels}
                        currentValue={stat ? formatCpu(stat.currentCpu) : '0.0%'}
                        peakValue={stat ? formatCpu(stat.peakCpu) : '0.0%'}
                        avgValue={stat ? formatCpu(stat.avgCpu) : '0.0%'}
                        unit="percent"
                        datasets={[
                          {
                            label: `${app.name} CPU %`,
                            data: appData.rawCpu?.length > 0 ? appData.rawCpu : appData.cpu,
                            borderColor: app.color,
                            backgroundColor: app.fillColor,
                            fill: true,
                            borderWidth: 2,
                          },
                        ]}
                        heightClass="h-[220px]"
                        isDarkTheme={isDarkTheme}
                      />

                      <MetricCard
                        title={`${app.name} — Individual Memory Footprint`}
                        labels={appData.labels.length > 0 ? appData.labels : labels}
                        currentValue={stat ? formatMemoryMb(stat.currentRssMb) : '0 MB'}
                        peakValue={stat ? formatMemoryMb(stat.peakRssMb) : '0 MB'}
                        unit="memoryMb"
                        datasets={[
                          {
                            label: `${app.name} RAM`,
                            data: appData.rawMemory?.length > 0 ? appData.rawMemory : appData.memory,
                            borderColor: '#818cf8',
                            backgroundColor: 'rgba(129, 140, 248, 0.08)',
                            fill: true,
                            borderWidth: 2,
                          },
                        ]}
                        heightClass="h-[200px]"
                        isDarkTheme={isDarkTheme}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* STABLE, NON-FLICKERING Performance Comparison Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-4 flex items-center gap-2">
              <Award size={16} className="text-amber-500" />
              Live Comparative Resource Footprint & Telemetry Matrix
            </h3>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 text-slate-400 font-mono text-[10px] uppercase">
                    <th className="py-2.5 px-3">CANDIDATE APPLICATION</th>
                    <th className="py-2.5 px-3">CURRENT CPU</th>
                    <th className="py-2.5 px-3">PEAK CPU</th>
                    <th className="py-2.5 px-3">AVERAGE CPU</th>
                    <th className="py-2.5 px-3">CURRENT RAM</th>
                    <th className="py-2.5 px-3">PEAK RAM</th>
                    <th className="py-2.5 px-3">DISK I/O RATE</th>
                    <th className="py-2.5 px-3">MONITOR ROLE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
                  {/* Stable order by comparedApps index without jitter */}
                  {appStats.map((app, idx) => (
                    <tr
                      key={app.pid}
                      className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                    >
                      <td className="py-3 px-3 flex items-center gap-2.5 font-sans font-bold text-slate-900 dark:text-slate-100">
                        <div className="w-6 h-6 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                          <AppIcon name={app.name} pid={app.pid} size={15} />
                        </div>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: app.color }}
                        />
                        <span className="truncate">{app.name}</span>
                        <span className="text-[10px] text-slate-400 font-mono font-normal">
                          #{app.pid}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-bold text-cyan-600 dark:text-cyan-400">
                        {formatCpu(app.currentCpu)}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {formatCpu(app.peakCpu)}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {formatCpu(app.avgCpu)}
                      </td>
                      <td className="py-3 px-3 font-bold text-indigo-600 dark:text-indigo-400">
                        {formatMemoryMb(app.currentRssMb)}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {formatMemoryMb(app.peakRssMb)}
                      </td>
                      <td className="py-3 px-3 text-emerald-600 dark:text-emerald-400">
                        {formatBytesRate(app.diskRateMb * 1024 * 1024)}
                      </td>
                      <td className="py-3 px-3">
                        <span className="text-[10px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-slate-700">
                          {idx === 0 ? 'Primary Benchmark Target' : `Candidate Run #${idx + 1}`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Historical SQLite Benchmark Traces Comparison */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">
                Baseline Run (Run A)
              </label>
              <select
                value={sessionAId}
                onChange={(e) => setSessionAId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold"
              >
                {sessions.map((s) => (
                  <option key={s.session_id} value={s.session_id}>
                    {s.app_name} [{s.variant_tag}] — {s.session_name} ({new Date(s.start_time_iso).toLocaleString()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">
                Candidate Run (Run B)
              </label>
              <select
                value={sessionBId}
                onChange={(e) => setSessionBId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold"
              >
                {sessions.map((s) => (
                  <option key={s.session_id} value={s.session_id}>
                    {s.app_name} [{s.variant_tag}] — {s.session_name} ({new Date(s.start_time_iso).toLocaleString()})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            onClick={handleRunHistoricalComparison}
            disabled={historicalLoading || !sessionAId || !sessionBId}
            className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold py-2.5 rounded-xl text-xs transition shadow-xs cursor-pointer"
          >
            {historicalLoading ? 'Comparing…' : 'Compare runs'}
          </button>

          {historicalComparison && (
            <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
              <RunComparison result={historicalComparison} />
            </div>
          )}
        </div>
      )}

      {/* Add App to Compare Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[80vh] animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Plus size={16} className="text-blue-500" />
                Select Running App to Add to Comparison
              </h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Search Input */}
            <div className="p-3 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50 dark:bg-slate-900/50">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search processes by Name or PID..."
                  value={addSearchTerm}
                  onChange={(e) => setAddSearchTerm(e.target.value)}
                  autoFocus
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                />
              </div>
            </div>

            {/* Processes List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {processes
                .filter((p) => {
                  const match =
                    p.name.toLowerCase().includes(addSearchTerm.toLowerCase()) ||
                    p.pid.toString().includes(addSearchTerm);
                  const notAlreadyAdded = !comparedApps.some((a) => a.pid === p.pid);
                  return match && notAlreadyAdded;
                })
                .slice(0, 50)
                .map((proc) => (
                  <div
                    key={proc.pid}
                    onClick={() => handleAddApp(proc)}
                    className="p-2.5 rounded-xl hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-transparent hover:border-blue-200 dark:hover:border-blue-800/60 cursor-pointer transition flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                        <AppIcon name={proc.name} pid={proc.pid} size={18} />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                          <span>{proc.name}</span>
                          {proc.is_foreground && (
                            <span className="text-[9px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 px-1.5 py-0.2 rounded font-semibold">
                              FG
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono truncate max-w-sm">
                          PID {proc.pid} · {proc.executable_path}
                        </div>
                      </div>
                    </div>
                    <div className="text-right font-mono text-xs">
                      <div className="font-bold text-cyan-600 dark:text-cyan-400">
                        {proc.cpu_usage.toFixed(1)}% CPU
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {(proc.memory_rss / (1024 * 1024)).toFixed(0)} MB
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const ComparativeStudioView = React.memo(ComparativeStudioViewComponent);
