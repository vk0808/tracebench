import React, { useState, useEffect } from 'react';
import {
  X,
  Play,
  ShieldCheck,
  FileText,
  Thermometer,
  Tag,
  Layers,
  Cpu,
  HardDrive,
} from 'lucide-react';

interface RecordSetupModalProps {
  targetName: string;
  targetPid: number;
  onClose: () => void;
  onConfirm: (config: {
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

export const RecordSetupModal: React.FC<RecordSetupModalProps> = ({
  targetName,
  targetPid,
  onClose,
  onConfirm,
}) => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  const [sessionName, setSessionName] = useState(
    targetPid === 0
      ? `System_Benchmark_${timestamp}`
      : `${targetName.replace(/\s+/g, '_')}_Bench_${timestamp}`
  );
  const [variantTag, setVariantTag] = useState('Baseline');
  const [versionString, setVersionString] = useState('1.0.0');
  const [testPurpose, setTestPurpose] = useState(
    targetPid === 0
      ? 'System-wide baseline telemetry profiling'
      : `Performance and resource benchmarking for ${targetName}`
  );
  const [testConditions, setTestConditions] = useState(
    '100% AC Power, Ambient 22°C, Background applications closed'
  );
  const [description, setDescription] = useState('');
  const [customKey, setCustomKey] = useState('');
  const [customVal, setCustomVal] = useState('');
  const [metadata, setMetadata] = useState<Record<string, string>>({});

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionName.trim()) return;
    onConfirm({
      pid: targetPid,
      session_name: sessionName.trim(),
      variant_tag: variantTag.trim() || 'Default',
      version_string: versionString.trim() || '1.0.0',
      description: description.trim(),
      test_purpose: testPurpose.trim() || 'Standard Performance Run',
      test_conditions: testConditions.trim(),
      user_metadata: metadata,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/70">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 flex items-center justify-center">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                Configure Benchmark Recording
                <span className="text-xs bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded font-mono font-medium">
                  {targetPid === 0 ? 'Target: Entire System' : `Target: ${targetName} (#${targetPid})`}
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Document test parameters, variants, and conditions before logging to SQLite WAL
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Benchmark Session Name *
              </label>
              <input
                type="text"
                required
                value={sessionName}
                onChange={(e) => setSessionName(e.target.value)}
                className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                placeholder="e.g. Edge_20_Tabs_Baseline_Run1"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Variant / Optimization Tag *
              </label>
              <input
                type="text"
                required
                value={variantTag}
                onChange={(e) => setVariantTag(e.target.value)}
                className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                placeholder="e.g. Baseline, AVX2, Candidate-v2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Target Version String
              </label>
              <input
                type="text"
                value={versionString}
                onChange={(e) => setVersionString(e.target.value)}
                className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                placeholder="e.g. 1.0.0, 2.4.1-rc"
              />
            </div>

            <div className="md:col-span-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1 flex items-center gap-1">
                <FileText size={13} className="text-blue-600 dark:text-blue-400" />
                Test Purpose / Goal *
              </label>
              <input
                type="text"
                required
                value={testPurpose}
                onChange={(e) => setTestPurpose(e.target.value)}
                className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="e.g. Memory ramp-up and CPU stability under heavy workload"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1 flex items-center gap-1">
              <Thermometer size={13} className="text-amber-600 dark:text-amber-400" />
              Environment & Testing Conditions
            </label>
            <input
              type="text"
              value={testConditions}
              onChange={(e) => setTestConditions(e.target.value)}
              className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="e.g. 100% AC Power, Ambient 22°C, Clean boot, background services idle"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
              Workload Description (Optional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Detailed workload notes or reproduction steps..."
            />
          </div>

          {/* Custom Tags */}
          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
              Custom Key-Value Tags (Optional)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={customKey}
                onChange={(e) => setCustomKey(e.target.value)}
                className="flex-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                placeholder="Key (e.g. Driver)"
              />
              <input
                type="text"
                value={customVal}
                onChange={(e) => setCustomVal(e.target.value)}
                className="flex-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                placeholder="Value (e.g. 560.81)"
              />
              <button
                type="button"
                onClick={handleAddTag}
                className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 rounded-lg border border-slate-300 dark:border-slate-700 transition"
              >
                Add
              </button>
            </div>

            {Object.entries(metadata).length > 0 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {Object.entries(metadata).map(([k, v]) => (
                  <span
                    key={k}
                    className="inline-flex items-center gap-1.5 text-xs bg-slate-100 dark:bg-slate-800 text-blue-700 dark:text-blue-300 px-2.5 py-0.5 rounded-full border border-slate-300 dark:border-slate-700"
                  >
                    <Tag size={11} />
                    <span className="font-semibold">{k}:</span> {v}
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(k)}
                      className="hover:text-rose-600 dark:hover:text-rose-400 ml-1"
                    >
                      &times;
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-white transition"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={!sessionName.trim()}
              className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-500/20 disabled:opacity-50 transition"
            >
              <Play size={14} fill="currentColor" />
              Confirm & Start Recording to SQLite WAL
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

