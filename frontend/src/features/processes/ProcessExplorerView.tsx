import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ProcessDumpResult, ProcessInfo } from '../../types';
import { AppIcon } from '../../components/AppIcon';
import { captureProcessDump } from '../../api';
import { DumpInspectorModal } from '../../components/DumpInspectorModal';
import { Search, Play, Info, RefreshCw, Eye, Camera, ArrowUpDown, ArrowUp, ArrowDown, ChevronRight } from 'lucide-react';
import { groupByApp, type ProcessGroup } from './processGroups';
import { formatBytes, formatCpu, formatCount } from '../../utils/formatters';

interface ProcessExplorerViewProps {
  processes: ProcessInfo[];
  onSelectProcessForInspect: (pid: number) => void;
  onRequestRecordProcess: (proc: ProcessInfo) => void;
  onLiveStreamProcess: (pid: number) => void;
  onRefresh?: () => void;
  isActive?: boolean;
}

type SortKey = 'state' | 'name' | 'cpu' | 'mem' | 'threads';

const ProcessExplorerViewComponent: React.FC<ProcessExplorerViewProps> = ({
  processes,
  onSelectProcessForInspect,
  onRequestRecordProcess,
  onLiveStreamProcess,
  onRefresh,
  isActive = true,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'foreground' | 'high_cpu' | 'high_mem'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('cpu');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [showAllRows, setShowAllRows] = useState(false);
  const [activeDumpResult, setActiveDumpResult] = useState<ProcessDumpResult | null>(null);
  const [dumpingPid, setDumpingPid] = useState<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  // the backend pushes the table every 20s; keep it near Task Manager's pace only while it is on screen
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  useEffect(() => {
    if (!isActive) return;
    const load = () => !document.hidden && refresh.current?.();
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [isActive]);

  const toggle = (pid: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(pid)) next.add(pid);
      return next;
    });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if (searchInputRef.current && searchInputRef.current.offsetParent !== null) {
          e.preventDefault();
          searchInputRef.current.focus();
          searchInputRef.current.select();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const groups = useMemo(() => groupByApp(processes), [processes]);

  const filtered = useMemo(() => {
    const q = searchTerm.toLowerCase();
    const list = groups.filter((g) => {
      const matchesSearch =
        !q || g.members.some((p) => p.name.toLowerCase().includes(q) || p.pid.toString().includes(q) || p.executable_path.toLowerCase().includes(q));

      if (!matchesSearch) return false;

      if (filterType === 'foreground') return g.foreground;
      if (filterType === 'high_cpu') return g.cpu > 1.0;
      if (filterType === 'high_mem') return g.memory > 100 * 1024 * 1024;
      return true;
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    const compare = {
      name: (a: ProcessInfo, b: ProcessInfo) => a.name.localeCompare(b.name),
      mem: (a: ProcessInfo, b: ProcessInfo) => a.memory_rss - b.memory_rss,
      threads: (a: ProcessInfo, b: ProcessInfo) => a.thread_count - b.thread_count,
      cpu: (a: ProcessInfo, b: ProcessInfo) => a.cpu_usage - b.cpu_usage,
      state: (a: ProcessInfo, b: ProcessInfo) => Number(a.is_foreground) - Number(b.is_foreground),
    }[sortKey];
    const total = (g: ProcessGroup): ProcessInfo => ({ ...g.root, cpu_usage: g.cpu, memory_rss: g.memory, thread_count: g.threads, is_foreground: g.foreground });
    return list
      .map((g) => ({ ...g, members: [...g.members].sort((a, b) => compare(a, b) * mult) }))
      .sort((a, b) => compare(total(a), total(b)) * mult);
  }, [groups, searchTerm, filterType, sortKey, sortDir]);

  const shownGroups = showAllRows ? filtered : filtered.slice(0, 100);
  const rows = shownGroups.flatMap((g) => {
    const open = expanded.has(g.root.pid);
    const head = {
      proc: g.root,
      key: `app:${g.root.pid}`,
      child: false,
      open,
      count: g.members.length,
      cpu: g.cpu,
      memory: g.memory,
      threads: g.threads,
      foreground: g.foreground,
    };
    if (!open || g.members.length === 1) return [head];
    return [
      head,
      ...g.members.map((p) => ({
        proc: p,
        key: `pid:${p.pid}`,
        child: true,
        open: false,
        count: 1,
        cpu: p.cpu_usage,
        memory: p.memory_rss,
        threads: p.thread_count,
        foreground: p.is_foreground,
      })),
    ];
  });

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={11} className="opacity-40" aria-hidden="true" />;
    return sortDir === 'asc'
      ? <ArrowUp size={11} className="text-blue-500" aria-hidden="true" />
      : <ArrowDown size={11} className="text-blue-500" aria-hidden="true" />;
  };

  return (
    <div className="space-y-4 w-full">
      {/* Search & Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-col md:flex-row gap-4 items-center justify-between">
        {/* Search Input */}
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3.5 top-2.5 text-slate-400" size={16} aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            aria-label="Search processes by Name, PID, or Executable path"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search processes by Name, PID, or Path... (Ctrl+F)"
            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 font-mono transition"
          />
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
            <button
              onClick={() => setFilterType('all')}
              className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                filterType === 'all'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All ({groups.length} apps, {processes.length} processes)
            </button>
            <button
              onClick={() => setFilterType('foreground')}
              className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                filterType === 'foreground'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Active Focused
            </button>
            <button
              onClick={() => setFilterType('high_cpu')}
              className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                filterType === 'high_cpu'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              High CPU (&gt;1%)
            </button>
            <button
              onClick={() => setFilterType('high_mem')}
              className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                filterType === 'high_mem'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              High Memory (&gt;100MB)
            </button>
          </div>

          {onRefresh && (
            <button
              onClick={onRefresh}
              title="Refresh Process Hierarchy"
              className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl transition cursor-pointer"
            >
              <RefreshCw size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Full-Width Process Table with Real App Logos */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden w-full">
        <div className="overflow-x-auto w-full">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider font-mono">
                <th className="py-3 px-4">
                  <button onClick={() => handleSort('name')} className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                    Application &amp; PID {renderSortIcon('name')}
                  </button>
                </th>
                <th className="py-3 px-4">Executable Path</th>
                <th className="py-3 px-4">
                  <button onClick={() => handleSort('cpu')} className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                    CPU Utilization {renderSortIcon('cpu')}
                  </button>
                </th>
                <th className="py-3 px-4">
                  <button onClick={() => handleSort('mem')} className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                    Memory (Private WS) {renderSortIcon('mem')}
                  </button>
                </th>
                <th className="py-3 px-4">
                  <button onClick={() => handleSort('threads')} className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                    Threads {renderSortIcon('threads')}
                  </button>
                </th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-xs">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No active processes matching the criteria
                  </td>
                </tr>
              ) : (
                rows.map(({ proc, key, child, open, count, cpu, memory, threads, foreground }) => {
                  const isApp = count > 1;
                  return (
                    <tr
                      key={key}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors group cursor-pointer ${child ? 'bg-slate-50/60 dark:bg-slate-950/40' : ''}`}
                      onClick={() => (isApp ? toggle(proc.pid) : onSelectProcessForInspect(proc.pid))}
                    >
                      {/* Process Name with Real App Logo & PID */}
                      <td className="py-3 px-4">
                        <div className={`flex items-center gap-2.5 ${child ? 'pl-10' : ''}`}>
                          {!child &&
                            (isApp ? (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggle(proc.pid);
                                }}
                                aria-expanded={open}
                                aria-label={`${open ? 'Collapse' : 'Expand'} ${proc.name}`}
                                className="rounded p-0.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                              >
                                <ChevronRight size={14} aria-hidden="true" className={open ? 'rotate-90' : ''} />
                              </button>
                            ) : (
                              <span className="w-[18px] shrink-0" />
                            ))}
                          <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                            <AppIcon name={proc.name} pid={proc.pid} size={18} />
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5 font-semibold text-[13px] text-slate-900 dark:text-slate-100">
                              {proc.name}
                              {isApp && <span className="font-normal text-slate-500">({count})</span>}
                              {foreground && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Foreground window" />}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400 font-normal">
                              {isApp ? `${count} processes` : `PID ${proc.pid}${proc.detail ? ` · ${proc.detail}` : ''}`}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Executable Path */}
                      <td
                        className="w-full max-w-0 truncate py-3 px-4 text-xs text-slate-500 dark:text-slate-400"
                        title={proc.executable_path}
                      >
                        {proc.executable_path || 'Path not accessible'}
                      </td>

                      {/* CPU Usage */}
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-bold ${
                              cpu > 10
                                ? 'text-rose-600 dark:text-rose-400'
                                : cpu > 2
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {formatCpu(cpu)}
                          </span>
                          <div className="w-16 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden hidden sm:block">
                            <div
                              className="h-full bg-blue-600 rounded-full"
                              style={{ width: `${Math.min(Math.max(cpu, 0), 100)}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Memory RSS */}
                      <td className="py-3 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {formatBytes(memory)}
                      </td>

                      {/* Threads & Children */}
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">
                          {formatCount(threads)}
                        </span>{' '}
                        th
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => onLiveStreamProcess(proc.pid)}
                            aria-label={`Stream ${proc.name} (PID ${proc.pid}) live in Telemetry View`}
                            className="p-1.5 text-slate-500 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition cursor-pointer"
                            title="Stream Live in Telemetry View"
                          >
                            <Eye size={14} aria-hidden="true" />
                          </button>
                          <button
                            onClick={() => onSelectProcessForInspect(proc.pid)}
                            aria-label={`Inspect ${proc.name} (PID ${proc.pid})`}
                            className="p-1.5 text-slate-500 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition cursor-pointer"
                            title="Open Dedicated Process Inspector Page"
                          >
                            <Info size={14} aria-hidden="true" />
                          </button>
                          <button
                            onClick={async () => {
                              setDumpingPid(proc.pid);
                              try {
                                const dump = await captureProcessDump(proc.pid);
                                setActiveDumpResult(dump);
                              } catch (e: any) {
                                alert(e.message || 'Failed to capture memory dump');
                              } finally {
                                setDumpingPid(null);
                              }
                            }}
                            disabled={dumpingPid === proc.pid}
                            aria-label={`Capture minidump for ${proc.name} (PID ${proc.pid})`}
                            className="p-1.5 text-slate-500 dark:text-slate-300 hover:text-purple-600 dark:hover:text-purple-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition cursor-pointer"
                            title="Capture Diagnostic Minidump (.dmp) for Engineering Debugging"
                          >
                            <Camera size={14} aria-hidden="true" className={dumpingPid === proc.pid ? 'animate-spin text-purple-600' : ''} />
                          </button>
                          <button
                            onClick={() => onRequestRecordProcess(proc)}
                            className="flex items-center gap-1 px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer active:scale-95"
                            title={isApp ? 'Record this app: its main process and everything it started' : 'Configure & Record Benchmark'}
                          >
                            <Play size={11} fill="currentColor" aria-hidden="true" />
                            Record
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > 100 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
            <span>
              Showing <strong className="font-mono">{shownGroups.length}</strong> of{' '}
              <strong className="font-mono">{filtered.length}</strong> matching apps
            </span>
            <button
              onClick={() => setShowAllRows((prev) => !prev)}
              className="px-3 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 font-semibold transition cursor-pointer"
            >
              {showAllRows ? 'Show Top 100' : `Show All (${filtered.length})`}
            </button>
          </div>
        )}
      </div>

      {activeDumpResult && (
        <DumpInspectorModal
          dumpResult={activeDumpResult}
          onClose={() => setActiveDumpResult(null)}
        />
      )}
    </div>
  );
};

export const ProcessExplorerView = React.memo(ProcessExplorerViewComponent);
