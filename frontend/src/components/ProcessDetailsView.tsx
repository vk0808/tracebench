import React, { useEffect, useState } from 'react';
import { DetailedProcessStack, ProcessDumpResult } from '../types';
import { fetchProcessStack, captureProcessDump, startDiagnosticFlight, stopDiagnosticFlight } from '../api';
import { AppIcon } from './AppIcon';
import { DumpInspectorModal } from './DumpInspectorModal';
import { ProcessDiagnostics } from './ProcessDiagnostics';
import {
  ArrowLeft,
  Play,
  Square,
  Activity,
  Layers,
  Cpu,
  Database,
  Hash,
  Terminal,
  Folder,
  Copy,
  Check,
  ShieldCheck,
  Clock,
  Search,
  Camera,
  Radio,
  Wifi,
  ChevronDown,
} from 'lucide-react';

interface ProcessDetailsViewProps {
  pid: number;
  onBack: () => void;
  onStreamLive: (pid: number) => void;
  onRequestRecord: (pid: number, name: string) => void;
  isDarkTheme?: boolean;
}

export const ProcessDetailsView: React.FC<ProcessDetailsViewProps> = ({
  pid,
  onBack,
  onStreamLive,
  onRequestRecord,
  isDarkTheme = true,
}) => {
  const [stack, setStack] = useState<DetailedProcessStack | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [envFilter, setEnvFilter] = useState('');
  const [dumping, setDumping] = useState(false);
  const [activeDumpResult, setActiveDumpResult] = useState<ProcessDumpResult | null>(null);
  const [isRecordingFlight, setIsRecordingFlight] = useState(false);
  const [flightElapsedSec, setFlightElapsedSec] = useState(0);
  const [showDumpMenu, setShowDumpMenu] = useState(false);

  useEffect(() => {
    let timer: any = null;
    if (isRecordingFlight) {
      timer = setInterval(() => {
        setFlightElapsedSec((prev) => prev + 1);
      }, 1000);
    } else {
      setFlightElapsedSec(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isRecordingFlight]);

  const handleToggleFlight = async () => {
    if (!stack) return;
    if (!isRecordingFlight) {
      try {
        await startDiagnosticFlight(stack.pid);
        setIsRecordingFlight(true);
      } catch (e: any) {
        alert(e.message || 'Failed to start diagnostic flight recording');
      }
    } else {
      try {
        const pkg = await stopDiagnosticFlight(stack.pid);
        setIsRecordingFlight(false);
        if (pkg.dump_result) {
          setActiveDumpResult(pkg.dump_result);
        } else {
          alert(`Diagnostic flight recorded (${pkg.sample_count} samples over ${pkg.duration_seconds.toFixed(1)}s). Saved to dumps/${pkg.flight_id}.json`);
        }
      } catch (e: any) {
        alert(e.message || 'Failed to stop diagnostic flight');
        setIsRecordingFlight(false);
      }
    }
  };

  const handleCaptureDump = async (full: boolean = false) => {
    if (!stack) return;
    setDumping(true);
    setShowDumpMenu(false);
    try {
      const dump = await captureProcessDump(stack.pid, full);
      setActiveDumpResult(dump);
    } catch (e: any) {
      alert(e.message || 'Failed to capture memory dump');
    } finally {
      setDumping(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    fetchProcessStack(pid)
      .then((data) => {
        setStack(data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message || 'Failed to inspect process stack');
        setLoading(false);
      });
  }, [pid]);

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  if (loading) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center shadow-xs">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-3 border-blue-600 border-t-transparent" />
        <p className="mt-3 text-xs font-mono text-slate-500">
          Reading process stack, ancestry tree and binary signatures...
        </p>
      </div>
    );
  }

  if (error || !stack) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 shadow-xs max-w-xl mx-auto my-12 text-center space-y-5 animate-in fade-in">
        <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800/80 mx-auto flex items-center justify-center shadow-xs">
          <Activity size={24} />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Process Not Found or Terminated
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            PID {pid} has exited or is no longer running on this system.
          </p>
        </div>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition cursor-pointer shadow-xs active:scale-95"
          >
            <ArrowLeft size={14} />
            <span>Return to Process Explorer</span>
          </button>
        </div>
      </div>
    );
  }

  const envEntries = Object.entries(stack.environment_summary || {}).filter(([k, v]) => {
    if (!envFilter) return true;
    return (
      k.toLowerCase().includes(envFilter.toLowerCase()) ||
      v.toLowerCase().includes(envFilter.toLowerCase())
    );
  });

  return (
    <div className="space-y-4 w-full animate-in fade-in duration-150">
      {/* Top Navigation & Action Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition shrink-0"
            title="Back to Explorer"
          >
            <ArrowLeft size={16} />
          </button>
          <div className="w-12 h-12 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0">
            <AppIcon name={stack.name} pid={pid} size={28} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                {stack.name}
              </h1>
              <span className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md font-mono font-semibold">
                PID {stack.pid}
              </span>
              {stack.is_foreground ? (
                <span className="text-[10px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full font-bold">
                  FOREGROUND ACTIVE
                </span>
              ) : (
                <span className="text-[10px] bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 px-2 py-0.5 rounded-full font-medium">
                  BACKGROUND
                </span>
              )}
              {stack.environment_summary?.WINDOWS_SERVICE_NAME && (
                <span className="text-[10px] bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-400 border border-purple-200 dark:border-purple-800 px-2 py-0.5 rounded-full font-bold">
                  SERVICE: {stack.environment_summary.WINDOWS_SERVICE_NAME}
                </span>
              )}
            </div>
            <p className="text-xs font-mono text-slate-400 truncate max-w-xl mt-0.5">
              {stack.executable_path}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2.5 self-start md:self-auto shrink-0 flex-wrap">
          <button
            onClick={() => onStreamLive(stack.pid)}
            className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer"
          >
            <Activity size={14} className="text-blue-500" />
            <span>Stream Live in Telemetry</span>
          </button>

          {/* Diagnostic Flight Recording (Start/Stop for Freezing/Blocking) */}
          <button
            onClick={handleToggleFlight}
            className={`flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl transition cursor-pointer shadow-xs ${
              isRecordingFlight
                ? 'bg-rose-600 hover:bg-rose-700 text-white animate-pulse'
                : 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/80 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
            }`}
            title="Record 100ms thread states, handle changes, and CPU delta during app freezing or blocking"
          >
            {isRecordingFlight ? (
              <>
                <Square size={14} fill="currentColor" />
                <span>Stop Diagnostic Flight ({flightElapsedSec}s)</span>
              </>
            ) : (
              <>
                <Play size={14} fill="currentColor" className="text-amber-500" />
                <span>Start Diagnostic Flight</span>
              </>
            )}
          </button>

          {/* Memory Dump Capture (Mini & Full) */}
          <div className="relative inline-flex items-center">
            <button
              onClick={() => handleCaptureDump(false)}
              disabled={dumping}
              className="flex items-center gap-1.5 bg-purple-50 dark:bg-purple-950/70 hover:bg-purple-100 dark:hover:bg-purple-900/80 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-xs font-bold px-3 py-2 rounded-l-xl transition cursor-pointer shadow-xs border-r-0"
              title="Capture Diagnostic Minidump (.dmp) with thread callstacks and loaded modules"
            >
              <Camera size={14} className={dumping ? 'animate-spin' : ''} />
              <span>{dumping ? 'Dumping...' : 'Dump (.dmp)'}</span>
            </button>
            <button
              onClick={() => setShowDumpMenu(!showDumpMenu)}
              disabled={dumping}
              className="bg-purple-50 dark:bg-purple-950/70 hover:bg-purple-100 dark:hover:bg-purple-900/80 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-xs font-bold px-1.5 py-2 rounded-r-xl transition cursor-pointer shadow-xs"
              title="Select Dump Type (Mini vs Full Memory)"
            >
              <ChevronDown size={14} />
            </button>

            {showDumpMenu && (
              <div className="absolute right-0 top-full mt-1.5 z-50 w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl p-1.5 text-xs font-mono animate-in fade-in zoom-in-95">
                <button
                  onClick={() => handleCaptureDump(false)}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition text-slate-800 dark:text-slate-200"
                >
                  <div className="font-bold">Standard Minidump</div>
                  <div className="text-[10px] text-slate-400">Thread stacks, modules, handles</div>
                </button>
                <button
                  onClick={() => handleCaptureDump(true)}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition text-purple-600 dark:text-purple-400"
                >
                  <div className="font-bold">Full Memory Dump (.dmp)</div>
                  <div className="text-[10px] text-slate-400">Complete raw virtual memory pages</div>
                </button>
              </div>
            )}
          </div>

          <button
            onClick={() => onRequestRecord(stack.pid, stack.name)}
            className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-4 py-2 rounded-xl transition shadow-xs active:scale-95 cursor-pointer"
          >
            <Play size={14} fill="currentColor" />
            <span>Configure Benchmark Record</span>
          </button>
        </div>
      </div>

      <ProcessDiagnostics pid={stack.pid} />

      {/* Primary 4-Card Overview */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono block">
            Active Threads
          </span>
          <span className="text-2xl font-bold font-mono text-cyan-600 dark:text-cyan-400 mt-1 block">
            {stack.threads_count}
          </span>
          <span className="text-[11px] text-slate-400 font-mono mt-1 block">
            Native OS Task Threads
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono block">
            Open Handles / FDs
          </span>
          <span className="text-2xl font-bold font-mono text-purple-600 dark:text-purple-400 mt-1 block">
            {stack.handles_count}
          </span>
          <span className="text-[11px] text-slate-400 font-mono mt-1 block">
            Kernel Handle Descriptors
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono block">
            Child Subprocesses
          </span>
          <span className="text-2xl font-bold font-mono text-indigo-600 dark:text-indigo-400 mt-1 block">
            {stack.children.length}
          </span>
          <span className="text-[11px] text-slate-400 font-mono mt-1 block">
            Aggregated Family Workers
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono block">
            Parent Process
          </span>
          <span className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-2 block truncate">
            {stack.parent_name || 'Root / None'}
          </span>
          <span className="text-[11px] text-slate-400 font-mono block">
            {stack.parent_pid ? `PID ${stack.parent_pid}` : 'No parent hierarchy'}
          </span>
        </div>
      </div>

      {/* Main Details Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left Column: Executable & Launch Metadata */}
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <Terminal size={14} className="text-blue-500" />
              Executable & Binary Signature
            </h3>

            {/* Path */}
            <div>
              <span className="text-[10px] text-slate-400 font-mono uppercase block mb-1">
                Executable Binary Path
              </span>
              <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 rounded-xl font-mono text-xs text-slate-800 dark:text-slate-200 flex items-center justify-between gap-2">
                <span className="truncate">{stack.executable_path}</span>
                <button
                  onClick={() => copyToClipboard(stack.executable_path, 'path')}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0 p-1"
                >
                  {copiedKey === 'path' ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                </button>
              </div>
            </div>

            {/* Launch Command Line */}
            <div>
              <span className="text-[10px] text-slate-400 font-mono uppercase block mb-1">
                Launch Command Line & Arguments
              </span>
              <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 rounded-xl font-mono text-xs text-slate-800 dark:text-slate-200 break-all max-h-32 overflow-y-auto">
                {stack.command_line || '<No arguments provided>'}
              </div>
            </div>

            {/* SHA-256 Checksum */}
            <div>
              <span className="text-[10px] text-slate-400 font-mono uppercase block mb-1">
                Binary SHA-256 Cryptographic Checksum
              </span>
              <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 rounded-xl font-mono text-xs text-emerald-600 dark:text-emerald-400 flex items-center justify-between gap-2">
                <span className="truncate">{stack.sha256_hash}</span>
                <button
                  onClick={() => copyToClipboard(stack.sha256_hash, 'sha')}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0 p-1"
                >
                  {copiedKey === 'sha' ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                </button>
              </div>
            </div>

            {/* Windows Service Specifics */}
            {stack.environment_summary?.WINDOWS_SERVICE_NAME && (
              <div className="p-3.5 bg-purple-500/10 border border-purple-500/20 rounded-xl text-xs font-mono text-purple-300 space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-purple-400">
                  <ShieldCheck size={14} />
                  <span>Windows Background Service Detected</span>
                </div>
                <div className="text-[11px] text-slate-300">
                  Service Name: <strong className="text-white">{stack.environment_summary.WINDOWS_SERVICE_NAME}</strong>
                </div>
                <div className="text-[11px] text-slate-300">
                  Display: <strong className="text-white">{stack.environment_summary.WINDOWS_SERVICE_DISPLAY}</strong>
                </div>
                <div className="text-[10px] text-slate-400">
                  Security Context: {stack.environment_summary.SERVICE_SECURITY_CONTEXT || 'LocalSystem'}
                </div>
              </div>
            )}

            {/* Window Title */}
            {stack.window_title && (
              <div>
                <span className="text-[10px] text-slate-400 font-mono uppercase block mb-1">
                  Active Window Title
                </span>
                <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 rounded-xl font-mono text-xs text-slate-800 dark:text-slate-200 truncate">
                  {stack.window_title}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Child Process Family Tree */}
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                <Layers size={14} className="text-indigo-500" />
                Spawned Child Processes ({stack.children.length})
              </h3>
              <span className="text-[10px] text-slate-500 font-mono">
                Auto-aggregated in benchmark
              </span>
            </div>

            {stack.children.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200 dark:border-slate-800/80">
                Single monolithic process. No child subprocesses spawned.
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {stack.children.map((child) => (
                  <div
                    key={child.pid}
                    className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800/80 rounded-xl flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>{child.name}</span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          #{child.pid}
                        </span>
                      </div>
                    </div>
                    <div className="text-right font-mono text-xs">
                      <span className="text-cyan-600 dark:text-cyan-400 font-bold">
                        {child.cpu_usage.toFixed(1)}% CPU
                      </span>
                      <span className="text-slate-400 ml-2">
                        {(child.memory_rss / (1024 * 1024)).toFixed(1)} MB
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Captured Environment Variables Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
            <ShieldCheck size={14} className="text-emerald-500" />
            Process Environment & Context ({envEntries.length})
          </h3>
          <div className="relative w-full sm:w-64">
            <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Filter variables..."
              value={envFilter}
              onChange={(e) => setEnvFilter(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-3 py-1 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-64 border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-left text-xs font-mono border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-900 sticky top-0 border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-400">
              <tr>
                <th className="py-2 px-3 w-1/3">Variable</th>
                <th className="py-2 px-3">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-[11px]">
              {envEntries.slice(0, 50).map(([k, v]) => (
                <tr key={k} className="hover:bg-slate-50 dark:hover:bg-slate-900/60">
                  <td className="py-2 px-3 text-slate-700 dark:text-slate-300 font-bold break-all">
                    {k}
                  </td>
                  <td className="py-2 px-3 text-slate-500 dark:text-slate-400 break-all">{v}</td>
                </tr>
              ))}
              {envEntries.length === 0 && (
                <tr>
                  <td colSpan={2} className="py-4 text-center text-slate-400">
                    No variables matching filter
                  </td>
                </tr>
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

