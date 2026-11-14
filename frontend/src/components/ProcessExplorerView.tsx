import React, { useState } from 'react';
import { ProcessDumpResult, ProcessInfo } from '../types';
import { AppIcon } from './AppIcon';
import { captureProcessDump } from '../api';
import { DumpInspectorModal } from './DumpInspectorModal';
import { Search, Play, Info, RefreshCw, Eye, Layers, Camera } from 'lucide-react';
import { formatBytes, formatCpu, formatCount } from '../utils/formatters';

interface ProcessExplorerViewProps {
  processes: ProcessInfo[];
  onSelectProcessForInspect: (pid: number) => void;
  onRequestRecordProcess: (proc: ProcessInfo) => void;
  onLiveStreamProcess: (pid: number) => void;
  onRefresh?: () => void;
}

const ProcessExplorerViewComponent: React.FC<ProcessExplorerViewProps> = ({
  processes,
  onSelectProcessForInspect,
  onRequestRecordProcess,
  onLiveStreamProcess,
  onRefresh,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'foreground' | 'high_cpu' | 'high_mem'>('all');
  const [activeDumpResult, setActiveDumpResult] = useState<ProcessDumpResult | null>(null);
  const [dumpingPid, setDumpingPid] = useState<number | null>(null);

  const filtered = processes.filter((p) => {
    const matchesSearch =
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.pid.toString().includes(searchTerm) ||
      p.executable_path.toLowerCase().includes(searchTerm.toLowerCase());

    if (!matchesSearch) return false;

    if (filterType === 'foreground') return p.is_foreground;
    if (filterType === 'high_cpu') return p.cpu_usage > 1.0;
    if (filterType === 'high_mem') return p.memory_rss > 100 * 1024 * 1024;
    return true;
  });

  return (
    <div className="space-y-4 w-full">
      {/* Search & Filter Bar */}
      <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-col md:flex-row gap-4 items-center justify-between">
        {/* Search Input */}
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3.5 top-2.5 text-slate-400" size={16} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search processes by Name, PID, or Executable path... (Ctrl+F)"
            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono transition"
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
              All Workloads ({processes.length})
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
      <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden w-full">
        <div className="overflow-x-auto w-full">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-[10px] font-bold text-slate-500 uppercase tracking-wider font-mono">
                <th className="py-3 px-4">State</th>
                <th className="py-3 px-4">Application &amp; PID</th>
                <th className="py-3 px-4">Executable Path</th>
                <th className="py-3 px-4">CPU Utilization</th>
                <th className="py-3 px-4">Memory RSS</th>
                <th className="py-3 px-4">Threads / Tree</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No active processes matching the criteria
                  </td>
                </tr>
              ) : (
                filtered.slice(0, 100).map((proc) => {
                  const memMb = (proc.memory_rss / (1024 * 1024)).toFixed(1);
                  return (
                    <tr
                      key={proc.pid}
                      className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors group cursor-pointer"
                      onClick={() => onSelectProcessForInspect(proc.pid)}
                    >
                      {/* State Badge */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        {proc.is_foreground ? (
                          <span className="inline-flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 text-[10px] px-2 py-0.5 rounded-full font-bold">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            FOREGROUND
                          </span>
                        ) : (
                          <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] px-2 py-0.5 rounded-full font-medium">
                            BACKGROUND
                          </span>
                        )}
                      </td>

                      {/* Process Name with Real App Logo & PID */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                            <AppIcon name={proc.name} pid={proc.pid} size={18} />
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-slate-100 group-hover:text-blue-500 transition">
                              {proc.name}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400 font-normal">
                              PID {proc.pid}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Executable Path */}
                      <td
                        className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 max-w-sm truncate"
                        title={proc.executable_path}
                      >
                        {proc.executable_path || '<Kernel Subsystem>'}
                      </td>

                      {/* CPU Usage */}
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-bold ${
                              proc.cpu_usage > 10
                                ? 'text-rose-600 dark:text-rose-400'
                                : proc.cpu_usage > 2
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {formatCpu(proc.cpu_usage)}
                          </span>
                          <div className="w-16 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden hidden sm:block">
                            <div
                              className="h-full bg-blue-600 rounded-full"
                              style={{ width: `${Math.min(Math.max(proc.cpu_usage, 0), 100)}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Memory RSS */}
                      <td className="py-3 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {formatBytes(proc.memory_rss)}
                      </td>

                      {/* Threads & Children */}
                      <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">
                          {formatCount(proc.thread_count)}
                        </span>{' '}
                        th
                        {proc.children_pids.length > 0 && (
                          <span className="ml-2 text-blue-600 dark:text-blue-400 text-[11px] font-semibold">
                            (+{proc.children_pids.length} child)
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => onLiveStreamProcess(proc.pid)}
                            className="p-1.5 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition cursor-pointer"
                            title="Stream Live in Telemetry View"
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            onClick={() => onSelectProcessForInspect(proc.pid)}
                            className="p-1.5 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition cursor-pointer"
                            title="Open Dedicated Process Inspector Page"
                          >
                            <Info size={14} />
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
                            className="p-1.5 text-slate-500 hover:text-purple-600 dark:hover:text-purple-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition cursor-pointer"
                            title="Capture Diagnostic Minidump (.dmp) for Engineering Debugging"
                          >
                            <Camera size={14} className={dumpingPid === proc.pid ? 'animate-spin text-purple-600' : ''} />
                          </button>
                          <button
                            onClick={() => onRequestRecordProcess(proc)}
                            className="flex items-center gap-1 px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer active:scale-95"
                            title="Configure & Record Benchmark"
                          >
                            <Play size={11} fill="currentColor" />
                            Record Benchmark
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
