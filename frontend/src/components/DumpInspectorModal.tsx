import React, { useState } from 'react';
import { ProcessDumpResult } from '../types';
import { getDumpDownloadUrl } from '../api';
import { formatBytes } from '../utils/formatters';
import {
  X,
  Download,
  Terminal,
  Layers,
  Cpu,
  Copy,
  Check,
  Search,
  CheckCircle2,
  AlertTriangle,
  FolderOpen,
  Code,
} from 'lucide-react';

interface DumpInspectorModalProps {
  dumpResult: ProcessDumpResult;
  onClose: () => void;
}

export const DumpInspectorModal: React.FC<DumpInspectorModalProps> = ({ dumpResult, onClose }) => {
  const [activeTab, setActiveTab] = useState<'modules' | 'threads' | 'commands'>('commands');
  const [moduleFilter, setModuleFilter] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const filteredModules = dumpResult.modules.filter(
    (m) =>
      m.module_name.toLowerCase().includes(moduleFilter.toLowerCase()) ||
      m.module_path.toLowerCase().includes(moduleFilter.toLowerCase()) ||
      m.base_address.toLowerCase().includes(moduleFilter.toLowerCase())
  );

  const gdb = dumpResult.debug_command_windbg.startsWith('gdb');

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center shrink-0">
              <CheckCircle2 size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Process Diagnostic Dump Captured
                </h2>
                <span className="text-[11px] font-mono font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 px-2 py-0.5 rounded-full">
                  PID {dumpResult.pid}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                {dumpResult.process_name} &bull; {dumpResult.filename}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Diagnostic Stat Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-5 sm:px-6 bg-slate-50 dark:bg-[#070b14] border-b border-slate-200 dark:border-slate-800 text-xs font-mono">
          <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800/80">
            <span className="text-[10px] text-slate-400 uppercase font-bold block">Dump Size</span>
            <span className="text-sm font-bold text-slate-900 dark:text-white">
              {formatBytes(dumpResult.file_size_bytes)}
            </span>
          </div>
          <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800/80">
            <span className="text-[10px] text-slate-400 uppercase font-bold block">Threads Captured</span>
            <span className="text-sm font-bold text-blue-600 dark:text-blue-400">
              {dumpResult.threads_captured} Threads
            </span>
          </div>
          <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800/80">
            <span className="text-[10px] text-slate-400 uppercase font-bold block">Modules Loaded</span>
            <span className="text-sm font-bold text-purple-600 dark:text-purple-400">
              {dumpResult.modules_captured} Binaries
            </span>
          </div>
          <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800/80">
            <span className="text-[10px] text-slate-400 uppercase font-bold block">SHA256 Checksum</span>
            <button
              onClick={() => copyToClipboard(dumpResult.sha256_hash, 'sha256')}
              className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition truncate max-w-full font-mono mt-0.5"
              title={dumpResult.sha256_hash}
            >
              <span className="truncate">{dumpResult.sha256_hash.slice(0, 10)}...</span>
              {copiedKey === 'sha256' ? <Check size={12} className="text-emerald-500 shrink-0" /> : <Copy size={12} className="shrink-0" />}
            </button>
          </div>
        </div>

        {/* Warning Banner if elevated / notice */}
        {dumpResult.error && (
          <div className="mx-6 mt-4 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 flex items-start gap-3">
            <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-bold text-amber-900 dark:text-amber-200">Elevated Process Security Advisory</div>
              <div className="text-amber-700 dark:text-amber-400 mt-0.5 font-mono leading-relaxed">{dumpResult.error}</div>
            </div>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 px-6 pt-4 border-b border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setActiveTab('commands')}
            className={`flex items-center gap-2 pb-3 px-1 text-xs font-bold transition border-b-2 cursor-pointer ${
              activeTab === 'commands'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Terminal size={14} />
            <span>Debugger Commands</span>
          </button>
          <button
            onClick={() => setActiveTab('modules')}
            className={`flex items-center gap-2 pb-3 px-1 text-xs font-bold transition border-b-2 cursor-pointer ${
              activeTab === 'modules'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers size={14} />
            <span>Loaded Modules ({dumpResult.modules.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('threads')}
            className={`flex items-center gap-2 pb-3 px-1 text-xs font-bold transition border-b-2 cursor-pointer ${
              activeTab === 'threads'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Cpu size={14} />
            <span>Threads ({dumpResult.threads.length})</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {activeTab === 'commands' && (
            <div className="space-y-4">
              <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                    <Terminal size={14} className="text-blue-500" />
                    {gdb ? 'GDB Command' : 'WinDbg Analysis Command'}
                  </span>
                  <button
                    onClick={() => copyToClipboard(dumpResult.debug_command_windbg, 'windbg')}
                    className="inline-flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                  >
                    {copiedKey === 'windbg' ? (
                      <>
                        <Check size={12} className="text-emerald-500" /> Copied!
                      </>
                    ) : (
                      <>
                        <Copy size={12} /> Copy Command
                      </>
                    )}
                  </button>
                </div>
                <div className="bg-slate-900 text-slate-100 p-3 rounded-xl font-mono text-xs overflow-x-auto select-all">
                  {dumpResult.debug_command_windbg}
                </div>
                <p className="text-[11px] text-slate-500">
                  Open {gdb ? 'GDB' : 'Windows Debugger (WinDbg)'} and immediately analyze thread callstacks, lock contention, and heap state.
                </p>
              </div>

              <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                    <Code size={14} className="text-purple-500" />
                    {gdb ? 'LLDB Command' : 'Visual Studio Debugger Command'}
                  </span>
                  <button
                    onClick={() => copyToClipboard(dumpResult.debug_command_vs, 'vs')}
                    className="inline-flex items-center gap-1.5 text-xs text-purple-600 dark:text-purple-400 font-semibold hover:underline"
                  >
                    {copiedKey === 'vs' ? (
                      <>
                        <Check size={12} className="text-emerald-500" /> Copied!
                      </>
                    ) : (
                      <>
                        <Copy size={12} /> Copy Command
                      </>
                    )}
                  </button>
                </div>
                <div className="bg-slate-900 text-slate-100 p-3 rounded-xl font-mono text-xs overflow-x-auto select-all">
                  {dumpResult.debug_command_vs}
                </div>
                <p className="text-[11px] text-slate-500">
                  Launch Visual Studio with native symbols to inspect source code breakpoints, threads window, and memory.
                </p>
              </div>

              <div className="bg-slate-50 dark:bg-slate-900/40 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                    <FolderOpen size={14} className="text-amber-500" />
                    Absolute On-Disk File Location
                  </span>
                  <button
                    onClick={() => copyToClipboard(dumpResult.file_path, 'path')}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    {copiedKey === 'path' ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                  </button>
                </div>
                <p className="text-xs font-mono text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-950 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 break-all select-all">
                  {dumpResult.file_path}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'modules' && (
            <div className="space-y-3">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filter DLL modules by name, address, or path..."
                  value={moduleFilter}
                  onChange={(e) => setModuleFilter(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs font-mono focus:outline-hidden focus:border-blue-500 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden max-h-[350px] overflow-y-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 sticky top-0 text-[10px] uppercase">
                    <tr>
                      <th className="py-2 px-3">Module Name</th>
                      <th className="py-2 px-3">Base Address</th>
                      <th className="py-2 px-3">Size</th>
                      <th className="py-2 px-3">Full Image Path</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredModules.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-400">
                          No matching modules found
                        </td>
                      </tr>
                    ) : (
                      filteredModules.map((m, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition">
                          <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-200 whitespace-nowrap">
                            {m.module_name}
                          </td>
                          <td className="py-2 px-3 text-blue-600 dark:text-blue-400 whitespace-nowrap">
                            {m.base_address}
                          </td>
                          <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                            {formatBytes(m.module_size_bytes)}
                          </td>
                          <td className="py-2 px-3 text-slate-400 dark:text-slate-500 text-[11px] truncate max-w-xs" title={m.module_path}>
                            {m.module_path}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'threads' && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden max-h-[350px] overflow-y-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-400 sticky top-0 text-[10px] uppercase">
                  <tr>
                    <th className="py-2 px-4">Thread ID (TID)</th>
                    <th className="py-2 px-4">Base Priority</th>
                    <th className="py-2 px-4">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {dumpResult.threads.map((t, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition">
                      <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-200">
                        Thread #{t.thread_id}
                      </td>
                      <td className="py-2.5 px-4 text-purple-600 dark:text-purple-400">
                        Priority {t.base_priority}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                          Captured in Minidump
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 flex items-center justify-between gap-3">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
            Captured using Win32 MiniDumpWriteDump with handle table, threads, and unloaded modules.
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <button
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
            >
              Close
            </button>
            <a
              href={getDumpDownloadUrl(dumpResult.filename)}
              download={dumpResult.filename}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
            >
              <Download size={14} />
              <span>Download Minidump (.dmp)</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
