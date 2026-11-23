import React, { useState, useMemo, useEffect } from 'react';
import { BenchmarkSession, HardwareSystemInfo, ProcessInfo, TelemetrySample } from '../types';
import { MetricCard } from './MetricCard';
import { SystemDetailsPanel } from './SystemDetailsPanel';
import { AppIcon } from './AppIcon';
import {
  formatBytes,
  formatBytesRate,
  formatMemoryMb,
  formatCpu,
  formatCount,
} from '../utils/formatters';
import {
  Square,
  Bookmark,
  Play,
  Layers,
  ChevronDown,
  Search,
  X,
  Cpu,
  Database,
  HardDrive,
  Activity,
  Check,
  Wifi,
  Radio,
  Tv,
  History,
} from 'lucide-react';
import { addSessionAnnotation, fetchHardwareInfo } from '../api';

interface LiveTelemetryViewProps {
  activeSession: BenchmarkSession | null;
  replaySession?: { session: BenchmarkSession; samples: TelemetrySample[] } | null;
  onExitReplay?: () => void;
  samples: TelemetrySample[];
  processes: ProcessInfo[];
  selectedPid: number;
  onSelectTargetPid: (pid: number) => void;
  onRequestStartRecord: () => void;
  onStopRecording: () => void;
  onInspectProcess?: (pid: number) => void;
  isDarkTheme?: boolean;
  isActive?: boolean;
}

export const LiveTelemetryView: React.FC<LiveTelemetryViewProps> = ({
  activeSession,
  replaySession,
  onExitReplay,
  samples,
  processes,
  selectedPid,
  onSelectTargetPid,
  onRequestStartRecord,
  onStopRecording,
  onInspectProcess,
  isDarkTheme = true,
  isActive = true,
}) => {
  // Persisted Window Preset State: '10s' | '30s' | '1m' | '5m' | 'all'
  const [windowPreset, setWindowPreset] = useState<'10s' | '30s' | '1m' | '5m' | 'all'>(() => {
    const saved = localStorage.getItem('tb_window_preset');
    if (saved && ['10s', '30s', '1m', '5m', 'all'].includes(saved)) {
      return saved as any;
    }
    return '30s';
  });

  React.useEffect(() => {
    localStorage.setItem('tb_window_preset', windowPreset);
  }, [windowPreset]);

  const pointsNeeded = useMemo(() => {
    switch (windowPreset) {
      case '10s': return 100;
      case '30s': return 300;
      case '1m': return 600;
      case '5m': return 3000;
      case 'all': return Infinity;
    }
  }, [windowPreset]);

  const [sliderOffsetIndex, setSliderOffsetIndex] = useState<number>(0);
  const [isLiveTail, setIsLiveTail] = useState<boolean>(true);
  const [, setHoveredTimeIndex] = useState<number | null>(null);
  const [maximizedCard, setMaximizedCard] = useState<string | null>(null);
  const [annotationText, setAnnotationText] = useState('');
  const [hardwareInfo, setHardwareInfo] = useState<HardwareSystemInfo | null>(null);
  const [ethFilter, setEthFilter] = useState<string>('ALL');
  const [wifiFilter, setWifiFilter] = useState<string>('ALL');
  const [virtFilter, setVirtFilter] = useState<string>('ALL');
  const [gpuFilter, setGpuFilter] = useState<string>('ALL');

  useEffect(() => {
    if (!isActive) return;
    fetchHardwareInfo().then(setHardwareInfo).catch(() => {});
    const interval = setInterval(() => {
      if (!document.hidden) {
        fetchHardwareInfo().then(setHardwareInfo).catch(() => {});
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [isActive]);

  const ethernetInterfaces = useMemo(
    () => (hardwareInfo?.network_interfaces || []).filter((i) => (i.interface_type || '').toLowerCase() === 'ethernet'),
    [hardwareInfo]
  );
  const wifiInterfaces = useMemo(
    () => (hardwareInfo?.network_interfaces || []).filter((i) => (i.interface_type || '').toLowerCase() === 'wifi'),
    [hardwareInfo]
  );
  const virtualInterfaces = useMemo(
    () => (hardwareInfo?.network_interfaces || []).filter((i) => (i.interface_type || '').toLowerCase() === 'virtual'),
    [hardwareInfo]
  );

  const selectedEthIface = useMemo(
    () => (ethFilter === 'ALL' ? null : ethernetInterfaces.find((i) => i.name === ethFilter) || null),
    [ethFilter, ethernetInterfaces]
  );
  const selectedWifiIface = useMemo(
    () => (wifiFilter === 'ALL' ? null : wifiInterfaces.find((i) => i.name === wifiFilter) || null),
    [wifiFilter, wifiInterfaces]
  );
  const selectedVirtIface = useMemo(
    () => (virtFilter === 'ALL' ? null : virtualInterfaces.find((i) => i.name === virtFilter) || null),
    [virtFilter, virtualInterfaces]
  );

  const ethernetThroughput = useMemo(() => {
    if (!hardwareInfo?.network_interfaces) return { rx: 0, tx: 0 };
    let rx = 0;
    let tx = 0;
    for (const iface of hardwareInfo.network_interfaces) {
      const type = (iface.interface_type || '').toLowerCase();
      const name = iface.name.toLowerCase();
      if (type === 'ethernet' || (!type && (name.includes('ethernet') || name.includes('eth')))) {
        rx += iface.current_recv_bytes_sec || 0;
        tx += iface.current_sent_bytes_sec || 0;
      }
    }
    return { rx, tx };
  }, [hardwareInfo]);

  const wifiThroughput = useMemo(() => {
    if (!hardwareInfo?.network_interfaces) return { rx: 0, tx: 0 };
    let rx = 0;
    let tx = 0;
    for (const iface of hardwareInfo.network_interfaces) {
      const type = (iface.interface_type || '').toLowerCase();
      const name = iface.name.toLowerCase();
      if (type === 'wifi' || (!type && (name.includes('wi-fi') || name.includes('wifi') || name.includes('wlan')))) {
        rx += iface.current_recv_bytes_sec || 0;
        tx += iface.current_sent_bytes_sec || 0;
      }
    }
    return { rx, tx };
  }, [hardwareInfo]);

  const virtualThroughput = useMemo(() => {
    if (!hardwareInfo?.network_interfaces) return { rx: 0, tx: 0, count: 0 };
    let rx = 0;
    let tx = 0;
    let count = 0;
    for (const iface of hardwareInfo.network_interfaces) {
      const type = (iface.interface_type || '').toLowerCase();
      if (type === 'virtual') {
        rx += iface.current_recv_bytes_sec || 0;
        tx += iface.current_sent_bytes_sec || 0;
        count += 1;
      }
    }
    return { rx, tx, count };
  }, [hardwareInfo]);

  // Target Selector Dropdown / Search Modal State
  const [showPicker, setShowPicker] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showPicker) setShowPicker(false);
        else if (maximizedCard) setMaximizedCard(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showPicker, maximizedCard]);

  // Always keep live tail active when switching selected targets
  const [liveTailPid, setLiveTailPid] = useState(selectedPid);
  if (liveTailPid !== selectedPid) {
    setLiveTailPid(selectedPid);
    setIsLiveTail(true);
  }

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const maxSliderOffset = useMemo(() => {
    if (samples.length === 0 || pointsNeeded === Infinity) return 0;
    return Math.max(0, samples.length - pointsNeeded);
  }, [samples.length, pointsNeeded]);

  const currentTargetName = useMemo(() => {
    if (replaySession) return replaySession.session.app_name;
    if (activeSession) return activeSession.app_name;
    if (selectedPid === 0) return 'Entire System (Operating System)';
    const p = processes.find((proc) => proc.pid === selectedPid);
    return p ? p.name : `Process #${selectedPid}`;
  }, [replaySession, activeSession, selectedPid, processes]);

  const visibleSamples = useMemo(() => {
    if (samples.length === 0) return [];
    if (pointsNeeded === Infinity) {
      return samples;
    }

    if (isLiveTail) {
      return samples.slice(-pointsNeeded);
    } else {
      const safeOffset = Math.max(0, Math.min(sliderOffsetIndex, maxSliderOffset));
      return samples.slice(safeOffset, safeOffset + pointsNeeded);
    }
  }, [samples, pointsNeeded, isLiveTail, sliderOffsetIndex, maxSliderOffset]);

  // Exact Wall-Clock Time of Day formatting (e.g. 14:26:15), using true recorded time during replay
  const labels = useMemo(() => {
    if (visibleSamples.length === 0) return [];
    if (replaySession) {
      const baseMs = new Date(replaySession.session.start_time_iso).getTime();
      return visibleSamples.map((s) => {
        const d = new Date(baseMs + s.timestamp_ms);
        const h = d.getHours().toString().padStart(2, '0');
        const m = d.getMinutes().toString().padStart(2, '0');
        const sec = d.getSeconds().toString().padStart(2, '0');
        return `${h}:${m}:${sec}`;
      });
    }
    return visibleSamples.map((s) => {
      const wallTime = s.wall_clock_ms || (nowMs - (visibleSamples[visibleSamples.length - 1].timestamp_ms - s.timestamp_ms));
      const d = new Date(wallTime);
      const h = d.getHours().toString().padStart(2, '0');
      const m = d.getMinutes().toString().padStart(2, '0');
      const sec = d.getSeconds().toString().padStart(2, '0');
      return `${h}:${m}:${sec}`;
    });
  }, [visibleSamples, replaySession, nowMs]);

  const activeSample = useMemo(() => {
    return samples.length > 0 ? samples[samples.length - 1] : null;
  }, [samples]);

  const stats = useMemo(() => {
    if (samples.length === 0) {
      return {
        peakCpu: 0,
        avgCpu: 0,
        peakRssMb: 0,
        currentCpu: 0,
        currentRssMb: 0,
        currentDiskBytesSec: 0,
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
      peakCpu,
      avgCpu: totalCpu / samples.length,
      peakRssMb: peakRss / (1024 * 1024),
      currentCpu: latest.cpu_total_pct,
      currentRssMb: latest.memory_rss_bytes / (1024 * 1024),
      currentDiskBytesSec: latest.disk_read_bytes_sec + latest.disk_write_bytes_sec,
    };
  }, [samples]);

  const handleAddAnnotation = async () => {
    if (!activeSession || !annotationText.trim() || samples.length === 0) return;
    const currentMs = samples[samples.length - 1].timestamp_ms;
    try {
      await addSessionAnnotation(activeSession.session_id, {
        timestamp_ms: currentMs,
        label: annotationText.trim(),
      });
      setAnnotationText('');
    } catch (err) {
      console.error('Failed to add annotation:', err);
    }
  };

  const handleSetPreset = (preset: '10s' | '30s' | '1m' | '5m' | 'all') => {
    setWindowPreset(preset);
    setIsLiveTail(true);
  };

  // Distinct High-Contrast Enterprise Palette
  const colors = {
    cpuTotal: '#06b6d4', // Cyan 500
    cpuTotalFill: 'rgba(6, 182, 212, 0.08)',
    cpuUser: '#10b981', // Emerald 500
    cpuKernel: '#f43f5e', // Rose 500
    memRss: '#818cf8', // Indigo 400
    memRssFill: 'rgba(129, 140, 248, 0.08)',
    memVsz: '#94a3b8', // Slate 400
    diskRead: '#10b981', // Emerald 500
    diskWrite: '#f59e0b', // Amber 500
    threads: '#0ea5e9', // Sky 500
    handles: '#a855f7', // Purple 500
    netRecv: '#06b6d4', // Cyan 500
    netRecvFill: 'rgba(6, 182, 212, 0.08)',
    netSent: '#3b82f6', // Blue 500
    gpuUtil: '#8b5cf6', // Violet 500
    gpuUtilFill: 'rgba(139, 92, 246, 0.08)',
    gpuMem: '#ec4899', // Pink 500
  };

  // Top candidate processes for quick switcher
  const quickCandidates = useMemo(() => {
    const list: { pid: number; name: string }[] = [{ pid: 0, name: 'Entire System' }];
    const fg = processes.find((p) => p.is_foreground && p.pid > 0);
    if (fg && !list.some((i) => i.pid === fg.pid)) list.push({ pid: fg.pid, name: fg.name });

    const topCpu = processes
      .filter((p) => p.pid > 0 && p.cpu_usage > 0.5 && p.pid !== fg?.pid)
      .slice(0, 3);
    for (const t of topCpu) {
      if (!list.some((i) => i.pid === t.pid)) list.push({ pid: t.pid, name: t.name });
    }
    return list;
  }, [processes]);

  return (
    <div className="space-y-4 w-full">
      {/* Historical Replay Mode Banner */}
      {replaySession && (
        <div className="bg-gradient-to-r from-amber-500/15 via-blue-500/15 to-purple-500/15 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs animate-in slide-in-from-top-2">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center font-bold shrink-0">
              <History size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm text-slate-900 dark:text-white font-mono">
                  Replay Archive: {replaySession.session.session_name}
                </span>
                <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 font-bold border border-blue-200 dark:border-blue-800">
                  {replaySession.session.variant_tag}
                </span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  v{replaySession.session.version_string}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                Recorded on {new Date(replaySession.session.start_time_iso).toLocaleDateString()} at{' '}
                {new Date(replaySession.session.start_time_iso).toLocaleTimeString()} &bull; {replaySession.samples.length} historical samples
              </p>
            </div>
          </div>
          <button
            onClick={onExitReplay}
            className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-bold text-xs rounded-xl shadow-xs hover:opacity-90 transition cursor-pointer shrink-0 active:scale-95"
          >
            <X size={14} />
            <span>Exit Replay (Return to Live)</span>
          </button>
        </div>
      )}

      {/* Target Selection & Quick Switcher Bar */}
      <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        {/* Left: Interactive Target Trigger & Quick Selector */}
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
          {/* Main Target Selector Button */}
          <button
            onClick={() => setShowPicker(true)}
            disabled={activeSession !== null || replaySession !== null}
            className="flex items-center gap-3 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3.5 py-2 transition text-left cursor-pointer disabled:opacity-60 shadow-2xs group"
          >
            <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
              <AppIcon name={currentTargetName} pid={selectedPid} size={20} />
            </div>
            <div className="min-w-0 pr-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 group-hover:text-blue-500 transition">
                Target Telemetry Source
              </div>
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate max-w-xs flex items-center gap-1.5">
                <span>{currentTargetName}</span>
                {selectedPid === 0 ? (
                  <span className="text-[9px] bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 px-1.5 py-0.2 rounded font-mono">
                    GLOBAL
                  </span>
                ) : (
                  <span className="text-[9px] bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-1.5 py-0.2 rounded font-mono">
                    #{selectedPid}
                  </span>
                )}
              </div>
            </div>
            <ChevronDown size={14} className="text-slate-400 group-hover:text-slate-700 dark:group-hover:text-white transition shrink-0 ml-1" />
          </button>

          {/* Quick 1-Click Pinned Targets Switcher */}
          <div className="hidden sm:flex items-center gap-1.5 overflow-x-auto py-1">
            <span className="text-[10px] font-mono uppercase text-slate-400 mr-1">Quick:</span>
            {quickCandidates.map((cand) => (
              <button
                key={cand.pid}
                onClick={() => onSelectTargetPid(cand.pid)}
                disabled={activeSession !== null || replaySession !== null}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition shrink-0 ${
                  selectedPid === cand.pid
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border-blue-300 dark:border-blue-800 shadow-2xs'
                    : 'bg-white dark:bg-slate-900/90 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <AppIcon name={cand.name} pid={cand.pid} size={15} />
                <span className="truncate max-w-[120px]">{cand.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Right: Actions (Direct Inspect Details CTA + Record CTA Button) */}
        <div className="flex items-center gap-2.5 shrink-0 self-start lg:self-auto">
          {selectedPid > 0 && onInspectProcess && (
            <button
              onClick={() => onInspectProcess(selectedPid)}
              className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 px-3.5 py-2.5 rounded-xl font-bold text-xs border border-slate-200 dark:border-slate-700/80 transition cursor-pointer shadow-2xs hover:border-blue-400 dark:hover:border-blue-500"
              title={`Inspect Deep Hierarchy, SHA-256 Checksum and Environment for PID ${selectedPid}`}
            >
              <Layers size={14} className="text-blue-500" />
              <span>Inspect Details</span>
            </button>
          )}

          {selectedPid === 0 && !replaySession && (
            <button
              onClick={() => document.getElementById('system-details')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 px-3.5 py-2.5 rounded-xl font-bold text-xs border border-slate-200 dark:border-slate-700/80 transition cursor-pointer shadow-2xs hover:border-blue-400 dark:hover:border-blue-500"
              title="CPU, Memory, Disk, Ethernet, Wi-Fi and GPU details (Task Manager style)"
            >
              <Layers size={14} className="text-blue-500" />
              <span>Hardware Details</span>
            </button>
          )}

          {replaySession ? (
            <button
              onClick={onExitReplay}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl shadow-xs transition active:scale-95 cursor-pointer"
            >
              <X size={14} />
              <span>Exit Replay</span>
            </button>
          ) : activeSession ? (
            <button
              onClick={onStopRecording}
              className="flex items-center gap-2 bg-rose-600 hover:bg-rose-700 text-white px-5 py-2.5 rounded-xl font-bold text-xs shadow-md shadow-rose-600/25 transition active:scale-95 animate-pulse cursor-pointer"
            >
              <Square size={14} fill="currentColor" />
              <span>Stop Benchmark Recording</span>
            </button>
          ) : (
            <button
              onClick={onRequestStartRecord}
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-bold text-xs shadow-md shadow-blue-600/25 transition active:scale-95 cursor-pointer"
            >
              <Play size={14} fill="currentColor" />
              <span>Start Benchmark Recording</span>
            </button>
          )}
        </div>
      </div>

      {/* Hardware Ports & Network Status Ribbon */}
      <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-3 px-4 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl">
            <Radio size={13} className="text-amber-500" />
            <span className="text-[10px] uppercase font-bold text-slate-400">Serial/COM:</span>
            <span className="font-bold text-slate-800 dark:text-slate-200">
              {hardwareInfo?.serial_ports && hardwareInfo.serial_ports.length > 0
                ? hardwareInfo.serial_ports.join(', ')
                : 'COM3 (Available)'}
            </span>
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse ml-0.5" />
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl">
            <Activity size={13} className="text-cyan-500" />
            <span className="text-[10px] uppercase font-bold text-slate-400">Ethernet:</span>
            <span className="font-bold text-slate-800 dark:text-slate-200">
              ↓ {formatBytesRate(activeSample?.net_eth_recv_bytes_sec ?? ethernetThroughput.rx)}  ↑ {formatBytesRate(activeSample?.net_eth_sent_bytes_sec ?? ethernetThroughput.tx)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl">
            <Wifi size={13} className="text-amber-500" />
            <span className="text-[10px] uppercase font-bold text-slate-400">Wi-Fi:</span>
            <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
              ↓ {formatBytesRate(activeSample?.net_wifi_recv_bytes_sec ?? wifiThroughput.rx)}  ↑ {formatBytesRate(activeSample?.net_wifi_sent_bytes_sec ?? wifiThroughput.tx)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl">
            <Layers size={13} className="text-violet-500" />
            <span className="text-[10px] uppercase font-bold text-slate-400">Virtual ({virtualThroughput.count}):</span>
            <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums">
              ↓ {formatBytesRate(activeSample?.net_virt_recv_bytes_sec ?? virtualThroughput.rx)}  ↑ {formatBytesRate(activeSample?.net_virt_sent_bytes_sec ?? virtualThroughput.tx)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl">
            <Tv size={13} className="text-purple-500" />
            <span className="text-[10px] uppercase font-bold text-slate-400">GPU Engine:</span>
            <span className="font-bold text-purple-600 dark:text-purple-400 tabular-nums">
              {hardwareInfo?.gpu_adapters && hardwareInfo.gpu_adapters.length > 0
                ? `${hardwareInfo.gpu_adapters[0].name} (${activeSample ? formatCpu(activeSample.gpu_util_pct || 0) : '0.0%'} Util)`
                : `System GPU (${activeSample ? formatCpu(activeSample.gpu_util_pct || 0) : '0.0%'} Util)`}
            </span>
          </div>
        </div>

        <span className="text-[11px] text-slate-400 hidden xl:inline">
          Continuous 100ms Telemetry Stream &bull; Low-Overhead Native FFI
        </span>
      </div>

      {/* Primary KPI Strip: 4 High-Precision Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* CPU Card */}
        <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              CPU Utilization
            </span>
            <div className="p-1.5 rounded-lg bg-cyan-50 dark:bg-cyan-950/50 text-cyan-600 dark:text-cyan-400">
              <Cpu size={14} />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-cyan-600 dark:text-cyan-400 font-mono tracking-tight tabular-nums">
              {activeSample ? formatCpu(activeSample.cpu_total_pct) : formatCpu(stats.currentCpu)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Peak {formatCpu(stats.peakCpu)}
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
            <span>User {activeSample ? formatCpu(activeSample.cpu_user_pct) : '0.0%'}</span>
            <span className="inline-block w-2 h-2 rounded-full bg-rose-500 ml-1" />
            <span>Kernel {activeSample ? formatCpu(activeSample.cpu_kernel_pct) : '0.0%'}</span>
          </div>
        </div>

        {/* Memory Card (Self vs Tree Aggregation) */}
        <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Memory Footprint (RSS)
            </span>
            <div className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400">
              <Database size={14} />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-indigo-600 dark:text-indigo-400 font-mono tracking-tight">
              {activeSample
                ? (activeSample.self_memory_rss_bytes && activeSample.self_memory_rss_bytes > 0 && selectedPid !== 0
                    ? formatBytes(activeSample.self_memory_rss_bytes)
                    : formatBytes(activeSample.memory_rss_bytes))
                : formatMemoryMb(stats.currentRssMb)}
            </span>
            <span className="text-xs text-slate-400 font-mono">
              Peak {formatMemoryMb(stats.peakRssMb)}
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono flex items-center justify-between gap-1 truncate">
            {selectedPid !== 0 && activeSample?.tree_process_count && activeSample.tree_process_count > 1 ? (
              <span className="text-indigo-500 dark:text-indigo-400 font-semibold" title="Combined tree private working set across all family processes">
                Aggregated Tree: {formatBytes(activeSample.memory_rss_bytes)} ({activeSample.tree_process_count} procs)
              </span>
            ) : (
              <span>Commit: <span className="font-semibold text-slate-700 dark:text-slate-300">{activeSample ? formatBytes(activeSample.memory_vsz_bytes) : '—'}</span></span>
            )}
            <span className="text-[10px] text-slate-400">Self vs Tree</span>
          </div>
        </div>

        {/* Disk I/O Card */}
        <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Storage Disk I/O
            </span>
            <div className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
              <HardDrive size={14} />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 font-mono tracking-tight">
              {activeSample
                ? formatBytesRate(activeSample.disk_read_bytes_sec + activeSample.disk_write_bytes_sec)
                : formatBytesRate(stats.currentDiskBytesSec)}
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono flex items-center gap-2">
            <span className="text-emerald-600 dark:text-emerald-400">
              R: {activeSample ? formatBytesRate(activeSample.disk_read_bytes_sec) : '0 B/s'}
            </span>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className="text-amber-600 dark:text-amber-400">
              W: {activeSample ? formatBytesRate(activeSample.disk_write_bytes_sec) : '0 B/s'}
            </span>
          </div>
        </div>

        {/* Threads & Tasks Card */}
        <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Threads & Kernel Load
            </span>
            <div className="p-1.5 rounded-lg bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400">
              <Activity size={14} />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-purple-600 dark:text-purple-400 font-mono tracking-tight">
              {activeSample ? `${formatCount(activeSample.thread_count)}` : '0'}
            </span>
            <span className="text-xs text-slate-400 font-mono">
              Threads
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono flex items-center gap-1">
            <span>Handles / Procs: </span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {activeSample ? formatCount(activeSample.handle_count) : '0'}
            </span>
          </div>
        </div>
      </div>

      {/* Unified Timeline Scrubber & Streaming Controls */}
      <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 shadow-xs flex flex-col md:flex-row items-center justify-between gap-3">
        {/* Preset Range Buttons */}
        <div className="flex items-center gap-1.5 w-full md:w-auto">
          <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mr-1">
            Window:
          </span>
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
            {[
              { label: '10s', key: '10s' as const },
              { label: '30s', key: '30s' as const },
              { label: '1m', key: '1m' as const },
              { label: '5m', key: '5m' as const },
              { label: 'All', key: 'all' as const },
            ].map((preset) => (
              <button
                key={preset.key}
                onClick={() => handleSetPreset(preset.key)}
                className={`px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer ${
                  windowPreset === preset.key && isLiveTail
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Time Window Slider */}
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
            {Math.round(samples.length / 10)}s Buffer
          </span>
        </div>

        {/* Live Tail Status Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setIsLiveTail(true)}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold font-mono border transition ${
              isLiveTail
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800/80 shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 hover:bg-slate-200'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isLiveTail ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
              }`}
            />
            {isLiveTail ? 'LIVE STREAMING (100ms)' : 'PAUSED (Click for Live)'}
          </button>
        </div>
      </div>

      {/* High-Visibility 2x2 Telemetry Canvas Grid with Exact Wall-Clock Timestamps */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. CPU Utilization % */}
        <MetricCard
          title={selectedPid === 0 ? 'Total Operating System CPU %' : `${currentTargetName} CPU %`}
          labels={labels}
          currentValue={activeSample ? formatCpu(activeSample.cpu_total_pct) : '0.0%'}
          peakValue={formatCpu(stats.peakCpu)}
          avgValue={formatCpu(stats.avgCpu)}
          unit="percent"
          datasets={[
            {
              label: 'Total CPU %',
              data: visibleSamples.map((s) => s.cpu_total_pct),
              borderColor: colors.cpuTotal,
              backgroundColor: colors.cpuTotalFill,
              fill: true,
              borderWidth: 2,
            },
            {
              label: 'User Space %',
              data: visibleSamples.map((s) => s.cpu_user_pct),
              borderColor: colors.cpuUser,
              fill: false,
              borderWidth: 1.5,
            },
            {
              label: 'Kernel / Privileged %',
              data: visibleSamples.map((s) => s.cpu_kernel_pct),
              borderColor: colors.cpuKernel,
              fill: false,
              borderWidth: 1.5,
            },
          ]}
          onHoverTimeIndex={setHoveredTimeIndex}
          isMaximized={maximizedCard === 'cpu'}
          onToggleMaximize={() =>
            setMaximizedCard(maximizedCard === 'cpu' ? null : 'cpu')
          }
          isDarkTheme={isDarkTheme}
        />

        {/* 2. Memory Footprint */}
        <MetricCard
          title={selectedPid === 0 ? 'Total System RAM Allocation' : `${currentTargetName} Private Working Set`}
          labels={labels}
          currentValue={
            activeSample
              ? formatBytes(activeSample.memory_rss_bytes)
              : '0 B'
          }
          peakValue={formatMemoryMb(stats.peakRssMb)}
          unit="memoryMb"
          datasets={[
            {
              label: selectedPid === 0 ? 'RAM Used' : 'Private Working Set (RSS)',
              data: visibleSamples.map((s) => Number((s.memory_rss_bytes / (1024 * 1024)).toFixed(1))),
              borderColor: colors.memRss,
              backgroundColor: colors.memRssFill,
              fill: true,
              borderWidth: 2,
            },
            {
              label: selectedPid === 0 ? 'Total OS Commit' : 'Private Commit',
              data: visibleSamples.map((s) => Number((s.memory_vsz_bytes / (1024 * 1024)).toFixed(1))),
              borderColor: colors.memVsz,
              fill: false,
              borderDash: [5, 5],
              borderWidth: 1.5,
            },
          ]}
          onHoverTimeIndex={setHoveredTimeIndex}
          isMaximized={maximizedCard === 'memory'}
          onToggleMaximize={() =>
            setMaximizedCard(maximizedCard === 'memory' ? null : 'memory')
          }
          isDarkTheme={isDarkTheme}
        />

        {/* 3. Disk I/O Throughput */}
        <MetricCard
          title="Storage Disk I/O Throughput"
          labels={labels}
          currentValue={
            activeSample
              ? `R: ${formatBytesRate(activeSample.disk_read_bytes_sec)} | W: ${formatBytesRate(activeSample.disk_write_bytes_sec)}`
              : '0 B/s'
          }
          unit="diskMbSec"
          datasets={[
            {
              label: 'Disk Read',
              data: visibleSamples.map((s) =>
                Number((s.disk_read_bytes_sec / (1024 * 1024)).toFixed(2))
              ),
              borderColor: colors.diskRead,
              fill: false,
              borderWidth: 2,
            },
            {
              label: 'Disk Write',
              data: visibleSamples.map((s) =>
                Number((s.disk_write_bytes_sec / (1024 * 1024)).toFixed(2))
              ),
              borderColor: colors.diskWrite,
              fill: false,
              borderWidth: 2,
            },
          ]}
          onHoverTimeIndex={setHoveredTimeIndex}
          isMaximized={maximizedCard === 'disk'}
          onToggleMaximize={() =>
            setMaximizedCard(maximizedCard === 'disk' ? null : 'disk')
          }
          isDarkTheme={isDarkTheme}
        />

        {/* 4. Threads & Handles */}
        <MetricCard
          title="Threads & Kernel Load"
          labels={labels}
          currentValue={
            activeSample
              ? `${formatCount(activeSample.thread_count)} Threads | ${formatCount(activeSample.handle_count)} Handles`
              : '0 Threads'
          }
          unit="count"
          datasets={[
            {
              label: 'Thread Count',
              data: visibleSamples.map((s) => s.thread_count),
              borderColor: colors.threads,
              fill: false,
              borderWidth: 2,
            },
            {
              label: selectedPid === 0 ? 'Active System Processes' : 'Open Handles / FDs',
              data: visibleSamples.map((s) => s.handle_count),
              borderColor: colors.handles,
              fill: false,
              borderDash: [4, 4],
              borderWidth: 1.5,
            },
          ]}
          onHoverTimeIndex={setHoveredTimeIndex}
          isMaximized={maximizedCard === 'threads'}
          onToggleMaximize={() =>
            setMaximizedCard(maximizedCard === 'threads' ? null : 'threads')
          }
          isDarkTheme={isDarkTheme}
        />

        {/* 5. Ethernet Network Throughput (Dedicated Graph) */}
        <MetricCard
          title={selectedEthIface ? `Ethernet (${selectedEthIface.name})` : 'Ethernet Network Throughput'}
          labels={labels}
          currentValue={
            selectedEthIface
              ? `↓ ${formatBytesRate(selectedEthIface.current_recv_bytes_sec)} | ↑ ${formatBytesRate(selectedEthIface.current_sent_bytes_sec)}`
              : activeSample
              ? `↓ ${formatBytesRate(activeSample.net_eth_recv_bytes_sec ?? ethernetThroughput.rx)} | ↑ ${formatBytesRate(activeSample.net_eth_sent_bytes_sec ?? ethernetThroughput.tx)}`
              : '0 B/s'
          }
          unit="bytesRate"
          selector={
            ethernetInterfaces.length > 0 ? (
              <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-900/80 p-0.5 px-2 rounded-xl border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono">
                <select
                  aria-label="Select Ethernet Adapter"
                  value={ethFilter}
                  onChange={(e) => setEthFilter(e.target.value)}
                  className="bg-transparent text-slate-700 dark:text-slate-300 font-semibold cursor-pointer outline-none text-[11px] max-w-[140px]"
                >
                  <option value="ALL">All Ethernet ({ethernetInterfaces.length})</option>
                  {ethernetInterfaces.map((iface) => (
                    <option key={iface.name} value={iface.name}>
                      {iface.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : undefined
          }
          datasets={[
            {
              label: 'Ethernet RX (Down)',
              data: visibleSamples.map((s) =>
                selectedEthIface ? selectedEthIface.current_recv_bytes_sec : (s.net_eth_recv_bytes_sec ?? 0)
              ),
              borderColor: '#06b6d4',
              backgroundColor: 'rgba(6, 182, 212, 0.08)',
              fill: true,
              borderWidth: 2,
            },
            {
              label: 'Ethernet TX (Up)',
              data: visibleSamples.map((s) =>
                selectedEthIface ? selectedEthIface.current_sent_bytes_sec : (s.net_eth_sent_bytes_sec ?? 0)
              ),
              borderColor: '#0284c7',
              fill: false,
              borderWidth: 2,
            },
          ]}
          isMaximized={maximizedCard === 'ethernet'}
          onToggleMaximize={() =>
            setMaximizedCard(maximizedCard === 'ethernet' ? null : 'ethernet')
          }
          isDarkTheme={isDarkTheme}
        />

        {/* 6. Wi-Fi Network Throughput (Dedicated Graph) */}
        <MetricCard
          title={selectedWifiIface ? `Wi-Fi (${selectedWifiIface.name})` : 'Wi-Fi Network Throughput'}
          labels={labels}
          currentValue={
            selectedWifiIface
              ? `↓ ${formatBytesRate(selectedWifiIface.current_recv_bytes_sec)} | ↑ ${formatBytesRate(selectedWifiIface.current_sent_bytes_sec)}`
              : activeSample
              ? `↓ ${formatBytesRate(activeSample.net_wifi_recv_bytes_sec ?? wifiThroughput.rx)} | ↑ ${formatBytesRate(activeSample.net_wifi_sent_bytes_sec ?? wifiThroughput.tx)}`
              : '0 B/s'
          }
          unit="bytesRate"
          selector={
            wifiInterfaces.length > 0 ? (
              <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-900/80 p-0.5 px-2 rounded-xl border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono">
                <select
                  aria-label="Select Wi-Fi Adapter"
                  value={wifiFilter}
                  onChange={(e) => setWifiFilter(e.target.value)}
                  className="bg-transparent text-slate-700 dark:text-slate-300 font-semibold cursor-pointer outline-none text-[11px] max-w-[140px]"
                >
                  <option value="ALL">All Wi-Fi ({wifiInterfaces.length})</option>
                  {wifiInterfaces.map((iface) => (
                    <option key={iface.name} value={iface.name}>
                      {iface.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : undefined
          }
          datasets={[
            {
              label: 'Wi-Fi RX (Down)',
              data: visibleSamples.map((s) =>
                selectedWifiIface ? selectedWifiIface.current_recv_bytes_sec : (s.net_wifi_recv_bytes_sec ?? 0)
              ),
              borderColor: '#f59e0b',
              backgroundColor: 'rgba(245, 158, 11, 0.08)',
              fill: true,
              borderWidth: 2,
            },
            {
              label: 'Wi-Fi TX (Up)',
              data: visibleSamples.map((s) =>
                selectedWifiIface ? selectedWifiIface.current_sent_bytes_sec : (s.net_wifi_sent_bytes_sec ?? 0)
              ),
              borderColor: '#ea580c',
              fill: false,
              borderWidth: 2,
            },
          ]}
          isMaximized={maximizedCard === 'wifi'}
          onToggleMaximize={() =>
            setMaximizedCard(maximizedCard === 'wifi' ? null : 'wifi')
          }
          isDarkTheme={isDarkTheme}
        />

        {/* 7. Virtual Drivers & VPN Throughput (Hyper-V, VMware, WSL, OpenVPN, WireGuard, Tailscale) */}
        <MetricCard
          title={selectedVirtIface ? `Virtual (${selectedVirtIface.name})` : 'Virtual Drivers & VPN Throughput'}
          labels={labels}
          currentValue={
            selectedVirtIface
              ? `↓ ${formatBytesRate(selectedVirtIface.current_recv_bytes_sec)} | ↑ ${formatBytesRate(selectedVirtIface.current_sent_bytes_sec)}`
              : activeSample
              ? `↓ ${formatBytesRate(activeSample.net_virt_recv_bytes_sec ?? virtualThroughput.rx)} | ↑ ${formatBytesRate(activeSample.net_virt_sent_bytes_sec ?? virtualThroughput.tx)}`
              : '0 B/s'
          }
          unit="bytesRate"
          selector={
            virtualInterfaces.length > 0 ? (
              <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-900/80 p-0.5 px-2 rounded-xl border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono">
                <select
                  aria-label="Select Virtual Adapter"
                  value={virtFilter}
                  onChange={(e) => setVirtFilter(e.target.value)}
                  className="bg-transparent text-slate-700 dark:text-slate-300 font-semibold cursor-pointer outline-none text-[11px] max-w-[140px]"
                >
                  <option value="ALL">All Virtual ({virtualInterfaces.length})</option>
                  {virtualInterfaces.map((iface) => (
                    <option key={iface.name} value={iface.name}>
                      {iface.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : undefined
          }
          datasets={[
            {
              label: 'Virtual RX (Down)',
              data: visibleSamples.map((s) =>
                selectedVirtIface ? selectedVirtIface.current_recv_bytes_sec : (s.net_virt_recv_bytes_sec ?? 0)
              ),
              borderColor: '#8b5cf6',
              backgroundColor: 'rgba(139, 92, 246, 0.08)',
              fill: true,
              borderWidth: 2,
            },
            {
              label: 'Virtual TX (Up)',
              data: visibleSamples.map((s) =>
                selectedVirtIface ? selectedVirtIface.current_sent_bytes_sec : (s.net_virt_sent_bytes_sec ?? 0)
              ),
              borderColor: '#d946ef',
              fill: false,
              borderWidth: 2,
            },
          ]}
          isMaximized={maximizedCard === 'virtual'}
          onToggleMaximize={() =>
            setMaximizedCard(maximizedCard === 'virtual' ? null : 'virtual')
          }
          isDarkTheme={isDarkTheme}
        />

        {/* 8. GPU Acceleration & Video RAM */}
        <MetricCard
          title={gpuFilter === 'ALL' ? 'GPU Acceleration Engine' : `${gpuFilter} Telemetry`}
          labels={labels}
          currentValue={
            activeSample
              ? `${formatCpu(activeSample.gpu_util_pct || 0)} Core | ${formatBytes(activeSample.gpu_mem_bytes || 0)} GPU Mem`
              : '0.0%'
          }
          unit="percent"
          selector={
            <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-900/80 p-0.5 px-2 rounded-xl border border-slate-200/80 dark:border-slate-800 text-[11px] font-mono">
              <Tv size={11} className="text-purple-500" />
              <select
                aria-label="Filter GPU Adapter"
                value={gpuFilter}
                onChange={(e) => setGpuFilter(e.target.value)}
                className="bg-transparent text-slate-700 dark:text-slate-300 font-semibold cursor-pointer outline-none text-[11px]"
              >
                <option value="ALL">All GPUs</option>
                {hardwareInfo?.gpu_adapters.map((gpu, idx) => (
                  <option key={gpu.id || idx} value={gpu.name}>
                    {gpu.name}
                  </option>
                ))}
              </select>
            </div>
          }
          datasets={[
            {
              label: 'GPU Core %',
              data: visibleSamples.map((s) => Number((s.gpu_util_pct || 0).toFixed(1))),
              borderColor: colors.gpuUtil,
              backgroundColor: colors.gpuUtilFill,
              fill: true,
              borderWidth: 2,
            },
          ]}
          isMaximized={maximizedCard === 'gpu'}
          onToggleMaximize={() =>
            setMaximizedCard(maximizedCard === 'gpu' ? null : 'gpu')
          }
          isDarkTheme={isDarkTheme}
        />
      </div>

      {selectedPid === 0 && <SystemDetailsPanel isActive={isActive} />}

      {/* Per-Adapter Network & Virtual Driver Breakdown Table */}
      {hardwareInfo?.network_interfaces && hardwareInfo.network_interfaces.length > 0 && (
        <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers size={15} className="text-violet-500" aria-hidden="true" />
              <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                Physical NICs &amp; Virtual Driver Adapters ({hardwareInfo.network_interfaces.length})
              </h3>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Per-Adapter Live RX/TX &amp; Cumulative Counters
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider font-mono">
                  <th className="py-2.5 px-4">Driver / Interface Name</th>
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Live RX (Down)</th>
                  <th className="py-2.5 px-4">Live TX (Up)</th>
                  <th className="py-2.5 px-4">Total Received</th>
                  <th className="py-2.5 px-4">Total Transmitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono">
                {hardwareInfo.network_interfaces.map((iface) => {
                  const t = (iface.interface_type || 'ethernet').toLowerCase();
                  const badgeStyle =
                    t === 'virtual'
                      ? 'bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300 border-violet-200 dark:border-violet-800'
                      : t === 'wifi'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                      : t === 'loopback'
                      ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                      : 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800';
                  return (
                    <tr key={iface.name} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                      <td className="py-2 px-4 font-semibold text-slate-800 dark:text-slate-200">
                        {iface.name}
                      </td>
                      <td className="py-2 px-4">
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${badgeStyle}`}>
                          {t}
                        </span>
                      </td>
                      <td className="py-2 px-4 text-cyan-600 dark:text-cyan-400 tabular-nums">
                        {formatBytesRate(iface.current_recv_bytes_sec)}
                      </td>
                      <td className="py-2 px-4 text-blue-600 dark:text-blue-400 tabular-nums">
                        {formatBytesRate(iface.current_sent_bytes_sec)}
                      </td>
                      <td className="py-2 px-4 text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatBytes(iface.total_received_bytes)}
                      </td>
                      <td className="py-2 px-4 text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatBytes(iface.total_transmitted_bytes)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Target App Picker Dialog Modal */}
      {showPicker && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[80vh] animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  Select Target Telemetry Application
                </h3>
                <p className="text-[11px] text-slate-400">
                  Choose an operating system level target or any running process
                </p>
              </div>
              <button
                onClick={() => setShowPicker(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg transition"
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
                  placeholder="Search applications by name or PID..."
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  autoFocus
                  className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-1.5 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {/* Option 0: Entire System */}
              {(!pickerSearch || 'entire system global operating'.includes(pickerSearch.toLowerCase())) && (
                <div
                  onClick={() => {
                    onSelectTargetPid(0);
                    setShowPicker(false);
                    setPickerSearch('');
                  }}
                  className={`p-2.5 rounded-xl cursor-pointer transition flex items-center justify-between border ${
                    selectedPid === 0
                      ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-900 border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950 flex items-center justify-center shrink-0">
                      <AppIcon name="Entire System" size={20} />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Entire System (Global OS Telemetry)
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        Hardware CPU cores, system RAM, storage read/write
                      </div>
                    </div>
                  </div>
                  {selectedPid === 0 && <Check size={16} className="text-blue-600 dark:text-blue-400" />}
                </div>
              )}

              {/* Running Processes */}
              {processes
                .filter((p) => {
                  if (!pickerSearch) return true;
                  return (
                    p.name.toLowerCase().includes(pickerSearch.toLowerCase()) ||
                    p.pid.toString().includes(pickerSearch) ||
                    p.executable_path.toLowerCase().includes(pickerSearch.toLowerCase())
                  );
                })
                .slice(0, 60)
                .map((proc) => (
                  <div
                    key={proc.pid}
                    onClick={() => {
                      onSelectTargetPid(proc.pid);
                      setShowPicker(false);
                      setPickerSearch('');
                    }}
                    className={`p-2.5 rounded-xl cursor-pointer transition flex items-center justify-between border ${
                      selectedPid === proc.pid
                        ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-900 border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                        <AppIcon name={proc.name} pid={proc.pid} size={20} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                          <span className="truncate">{proc.name}</span>
                          {proc.is_foreground && (
                            <span className="text-[9px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 px-1.5 py-0.2 rounded font-semibold">
                              FG
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono truncate">
                          PID {proc.pid} · {proc.executable_path}
                        </div>
                      </div>
                    </div>
                    <div className="text-right font-mono text-xs shrink-0 ml-2">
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

      {/* Active Recording Milestone Annotation Bar */}
      {activeSession && (
        <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex items-center gap-3">
          <Bookmark size={18} className="text-blue-500 shrink-0" />
          <input
            type="text"
            placeholder="Log live milestone marker (e.g. 'Warmup Completed', '500 RPS Spiked', 'Cache Evicted')..."
            value={annotationText}
            onChange={(e) => setAnnotationText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddAnnotation();
            }}
            className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            onClick={handleAddAnnotation}
            className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-semibold transition"
          >
            Mark
          </button>
        </div>
      )}
    </div>
  );
};
