import React, { useState, useEffect } from 'react';
import { DetailedProcessStack } from '../types';
import { fetchProcessStack } from '../api';
import {
  X,
  Play,
  Hash,
  Folder,
  Terminal,
  Layers,
  Tag,
  ShieldCheck,
  Activity,
  FileText,
  Thermometer,
} from 'lucide-react';

interface ProcessStackModalProps {
  pid: number | null;
  onClose: () => void;
  onStartRecord: (config: {
    pid: number;
    session_name: string;
    variant_tag: string;
    version_string: string;
    description: string;
    test_purpose: string;
    test_conditions: string;
    user_metadata: Record<string, string>;
  }) => void;
}

export const ProcessStackModal: React.FC<ProcessStackModalProps> = ({
  pid,
  onClose,
  onStartRecord,
}) => {
  const [stack, setStack] = useState<DetailedProcessStack | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Editable fields for benchmark record setup
  const [sessionName, setSessionName] = useState('');
  const [variantTag, setVariantTag] = useState('Baseline');
  const [versionString, setVersionString] = useState('1.0.0');
  const [description, setDescription] = useState('');
  const [testPurpose, setTestPurpose] = useState('');
  const [testConditions, setTestConditions] = useState(
    '100% AC Power, Ambient 22°C, Background apps minimized'
  );
  const [customKey, setCustomKey] = useState('');
  const [customVal, setCustomVal] = useState('');
  const [metadata, setMetadata] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!pid) return;
    setLoading(true);
    setError(null);

    fetchProcessStack(pid)
      .then((data) => {
        setStack(data);
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        setSessionName(`${data.name}_Benchmark_${timestamp}`);
        setTestPurpose(`Performance & resource profiling for ${data.name}`);
      })
      .catch((err) => {
        setError(err.message || 'Failed to inspect process stack');
      })
      .finally(() => setLoading(false));
  }, [pid]);

  const handleAddTag = () => {
    if (customKey.trim() && customVal.trim()) {
      setMetadata((prev) => ({ ...prev, [customKey.trim()]: customVal.trim() }));
      setCustomKey('');
      setCustomVal('');
    }
  };

  const handleRemoveTag = (key: string) => {
    setMetadata((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleStartRecording = () => {
    if (!pid || !sessionName.trim()) return;
    onStartRecord({
      pid,
      session_name: sessionName.trim(),
      variant_tag: variantTag.trim() || 'Default',
      version_string: versionString.trim() || '1.0.0',
      description: description.trim(),
      test_purpose: testPurpose.trim() || 'Benchmark Standard Recording',
      test_conditions: testConditions.trim(),
      user_metadata: metadata,
    });
    onClose();
  };

  if (!pid) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-3">
            <Activity className="text-sky-400" size={20} />
            <div>
              <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
                Process Inspector & Benchmark Setup
                {stack && (
                  <span className="text-xs bg-slate-800 text-slate-300 px-2 py-0.5 rounded font-mono">
                    PID: {stack.pid}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-400">
                Inspect process tree, executable signature, and configure versioned benchmark parameters with OS baseline
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 hover:bg-slate-800 rounded-lg transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading && (
            <div className="flex items-center justify-center py-12 text-slate-400">
              <div className="animate-spin rounded-full h-8 w-8 border-2 border-sky-400 border-t-transparent mr-3" />
              Scanning process hierarchy and binary signature...
            </div>
          )}

          {error && (
            <div className="bg-rose-950/40 border border-rose-800/60 text-rose-300 p-4 rounded-xl text-sm">
              {error}
            </div>
          )}

          {stack && (
            <>
              {/* Process Identity Card */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-slate-950/40 border border-slate-800/80 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    <Folder size={14} className="text-sky-400" />
                    Executable & Path
                  </div>
                  <div className="font-mono text-xs text-slate-200 break-all bg-slate-900 p-2.5 rounded-lg border border-slate-800">
                    {stack.executable_path || 'Inaccessible / Kernel Process'}
                  </div>

                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-400 uppercase tracking-wider pt-1">
                    <Hash size={14} className="text-emerald-400" />
                    Binary SHA-256 Checksum
                  </div>
                  <div className="font-mono text-xs text-emerald-400/90 break-all bg-slate-900 p-2 rounded-lg border border-slate-800">
                    {stack.sha256_hash}
                  </div>
                </div>

                <div className="bg-slate-950/40 border border-slate-800/80 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    <Layers size={14} className="text-purple-400" />
                    Hierarchy & State
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-slate-900 p-2 rounded border border-slate-800">
                      <span className="text-slate-400 block">Foreground Status:</span>
                      <span className={`font-semibold ${stack.is_foreground ? 'text-emerald-400' : 'text-slate-400'}`}>
                        {stack.is_foreground ? 'Active Focused (Foreground)' : 'Background / Minimized'}
                      </span>
                    </div>
                    <div className="bg-slate-900 p-2 rounded border border-slate-800">
                      <span className="text-slate-400 block">Parent Process:</span>
                      <span className="font-semibold text-slate-200">
                        {stack.parent_name ? `${stack.parent_name} (${stack.parent_pid})` : 'Root / None'}
                      </span>
                    </div>
                    <div className="bg-slate-900 p-2 rounded border border-slate-800">
                      <span className="text-slate-400 block">Active Threads:</span>
                      <span className="font-mono text-slate-200 font-semibold">{stack.threads_count}</span>
                    </div>
                    <div className="bg-slate-900 p-2 rounded border border-slate-800">
                      <span className="text-slate-400 block">Open Handles / FDs:</span>
                      <span className="font-mono text-slate-200 font-semibold">{stack.handles_count}</span>
                    </div>
                  </div>

                  {stack.children.length > 0 && (
                    <div className="pt-2">
                      <span className="text-xs text-slate-400 block mb-1">
                        Child Process Family ({stack.children.length} spawned):
                      </span>
                      <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                        {stack.children.map((c) => (
                          <span
                            key={c.pid}
                            className="bg-slate-800/80 text-slate-300 text-[11px] font-mono px-2 py-0.5 rounded border border-slate-700"
                          >
                            {c.name} ({c.pid})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Command Line Vector */}
              {stack.command_line && (
                <div className="bg-slate-950/40 border border-slate-800/80 rounded-xl p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                    <Terminal size={14} className="text-amber-400" />
                    Launch Arguments & Command Line
                  </div>
                  <pre className="font-mono text-xs text-slate-300 bg-slate-900 p-2.5 rounded-lg border border-slate-800 overflow-x-auto whitespace-pre-wrap">
                    {stack.command_line}
                  </pre>
                </div>
              )}

              {/* Benchmark Configuration & Editable Parameters */}
              <div className="bg-sky-950/20 border border-sky-800/40 rounded-xl p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-sky-300">
                  <ShieldCheck size={16} />
                  Configure Benchmark Record Details (Will persist to SQLite WAL)
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1">
                      Benchmark Session Name *
                    </label>
                    <input
                      type="text"
                      value={sessionName}
                      onChange={(e) => setSessionName(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500 font-mono"
                      placeholder="e.g. Cycles_BMW27_AVX512_Run1"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1">
                      Variant / Optimization Tag
                    </label>
                    <input
                      type="text"
                      value={variantTag}
                      onChange={(e) => setVariantTag(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500 font-mono"
                      placeholder="e.g. AVX-512, Baseline, Release-LTO"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1">
                      App Version String
                    </label>
                    <input
                      type="text"
                      value={versionString}
                      onChange={(e) => setVersionString(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500 font-mono"
                      placeholder="e.g. 4.2.0-rc1"
                    />
                  </div>
                </div>

                {/* Purpose & Conditions */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1 flex items-center gap-1">
                      <FileText size={13} className="text-sky-400" />
                      Test Purpose / Objective *
                    </label>
                    <input
                      type="text"
                      value={testPurpose}
                      onChange={(e) => setTestPurpose(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      placeholder="e.g. Benchmark memory footprint under heavy multi-core compilation"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-300 block mb-1 flex items-center gap-1">
                      <Thermometer size={13} className="text-amber-400" />
                      Testing Conditions & Environment Notes
                    </label>
                    <input
                      type="text"
                      value={testConditions}
                      onChange={(e) => setTestConditions(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                      placeholder="e.g. 100% AC power, Ambient 22°C, Background apps closed"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">
                    Workload Description & Details
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                    placeholder="e.g. 500 samples Cycles render on BMW27 dataset with 16 threads"
                  />
                </div>

                {/* Custom Tags */}
                <div>
                  <label className="text-xs font-medium text-slate-300 block mb-1">
                    Custom Metadata & Environment Tags
                  </label>
                  <div className="flex gap-2 mb-2">
                    <input
                      type="text"
                      value={customKey}
                      onChange={(e) => setCustomKey(e.target.value)}
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500 font-mono"
                      placeholder="Tag Name (e.g. DriverVersion)"
                    />
                    <input
                      type="text"
                      value={customVal}
                      onChange={(e) => setCustomVal(e.target.value)}
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500 font-mono"
                      placeholder="Value (e.g. 560.81)"
                    />
                    <button
                      type="button"
                      onClick={handleAddTag}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 rounded-lg border border-slate-700 transition"
                    >
                      Add Tag
                    </button>
                  </div>

                  {Object.entries(metadata).length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {Object.entries(metadata).map(([k, v]) => (
                        <span
                          key={k}
                          className="inline-flex items-center gap-1.5 text-xs bg-slate-800 text-sky-300 px-2.5 py-1 rounded-full border border-slate-700"
                        >
                          <Tag size={12} />
                          <span className="font-semibold">{k}:</span> {v}
                          <button
                            onClick={() => handleRemoveTag(k)}
                            className="hover:text-rose-400 ml-1"
                          >
                            &times;
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-800 flex items-center justify-between bg-slate-950/60">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white transition"
          >
            Cancel
          </button>

          <button
            onClick={handleStartRecording}
            disabled={!stack || !sessionName.trim()}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white rounded-xl text-xs font-semibold shadow-lg shadow-sky-500/20 disabled:opacity-50 transition"
          >
            <Play size={15} fill="currentColor" />
            Start Benchmark Recording (Persist to DB)
          </button>
        </div>
      </div>
    </div>
  );
};
