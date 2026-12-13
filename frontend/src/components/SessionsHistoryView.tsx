import React, { useState, useMemo } from 'react';
import { BenchmarkSession, TelemetrySample } from '../types';
import { fetchSessionSamples, updateSessionMetadata, deleteSession, importSession } from '../api';
import { BenchmarkPdfReportModal } from './BenchmarkPdfReportModal';
import { AppIcon } from './AppIcon';
import { formatBytes, formatCpu, formatDuration, formatCount } from '../utils/formatters';
import {
  FileText,
  Upload,
  Play,
  Download,
  Trash2,
  Edit2,
  Check,
  X,
  FileSpreadsheet,
  Printer,
  Search,
  Filter,
  Calendar,
  Clock,
  Cpu,
  Database,
  HardDrive,
  Activity,
  GitCompare,
  Layers,
  ChevronRight,
  Sparkles,
} from 'lucide-react';

interface SessionsHistoryViewProps {
  sessions: BenchmarkSession[];
  onLoadSessionToViewer: (session: BenchmarkSession, samples: TelemetrySample[]) => void;
  onRefreshSessions: () => void;
  onOpenPdfReport?: (session: BenchmarkSession, samples: TelemetrySample[]) => void;
  onCompareSessions?: (sessionA: BenchmarkSession, sessionB: BenchmarkSession) => void;
}

export const SessionsHistoryView: React.FC<SessionsHistoryViewProps> = ({
  sessions,
  onLoadSessionToViewer,
  onRefreshSessions,
  onCompareSessions,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedVariant, setSelectedVariant] = useState<string>('ALL');
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);

  // Dedicated Detail Inspector Modal State
  const [inspectorSession, setInspectorSession] = useState<BenchmarkSession | null>(null);
  const [isEditingMetadata, setIsEditingMetadata] = useState(false);
  const [editName, setEditName] = useState('');
  const [editVariant, setEditVariant] = useState('');
  const [editVersion, setEditVersion] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPurpose, setEditPurpose] = useState('');
  const [editConditions, setEditConditions] = useState('');

  // Publication PDF Modal State
  const [reportSession, setReportSession] = useState<BenchmarkSession | null>(null);
  const [reportSamples, setReportSamples] = useState<TelemetrySample[]>([]);

  // Unique variants list for filter chips
  const variantTags = useMemo(() => {
    const set = new Set<string>();
    sessions.forEach((s) => {
      if (s.variant_tag) set.add(s.variant_tag);
    });
    return Array.from(set);
  }, [sessions]);

  // Filtered sessions
  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      const matchesSearch =
        s.session_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.app_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.variant_tag.toLowerCase().includes(searchTerm.toLowerCase()) ||
        s.version_string.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (s.test_purpose && s.test_purpose.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchesVariant = selectedVariant === 'ALL' || s.variant_tag === selectedVariant;

      return matchesSearch && matchesVariant;
    });
  }, [sessions, searchTerm, selectedVariant]);

  const toggleSelectSession = (id: string, e?: React.SyntheticEvent) => {
    e?.stopPropagation();
    setSelectedSessionIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleOpenInspector = (session: BenchmarkSession) => {
    setInspectorSession(session);
    setIsEditingMetadata(false);
    setEditName(session.session_name);
    setEditVariant(session.variant_tag);
    setEditVersion(session.version_string);
    setEditDesc(session.description);
    setEditPurpose(session.test_purpose || '');
    setEditConditions(session.test_conditions || '');
  };

  const handleSaveMetadata = async () => {
    if (!inspectorSession) return;
    try {
      await updateSessionMetadata(inspectorSession.session_id, {
        session_name: editName,
        variant_tag: editVariant,
        version_string: editVersion,
        description: editDesc,
        test_purpose: editPurpose,
        test_conditions: editConditions,
      });
      setInspectorSession((prev) =>
        prev
          ? {
              ...prev,
              session_name: editName,
              variant_tag: editVariant,
              version_string: editVersion,
              description: editDesc,
              test_purpose: editPurpose,
              test_conditions: editConditions,
            }
          : null
      );
      setIsEditingMetadata(false);
      onRefreshSessions();
    } catch (err) {
      console.error('Failed to update metadata:', err);
    }
  };

  const handleReplayTrace = async (session: BenchmarkSession, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setLoadingSessionId(session.session_id);
    try {
      const samples = await fetchSessionSamples(session.session_id);
      if (inspectorSession) {
        setInspectorSession(null);
      }
      onLoadSessionToViewer(session, samples);
    } catch (err) {
      console.error('Failed to load session trace:', err);
    } finally {
      setLoadingSessionId(null);
    }
  };

  const handleDeleteSession = async (session: BenchmarkSession, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (
      !window.confirm(
        `Are you sure you want to delete benchmark trace "${session.session_name}"?\nThis action cannot be undone.`
      )
    ) {
      return;
    }
    try {
      await deleteSession(session.session_id);
      if (inspectorSession?.session_id === session.session_id) {
        setInspectorSession(null);
      }
      setSelectedSessionIds((prev) => prev.filter((id) => id !== session.session_id));
      onRefreshSessions();
    } catch (err: any) {
      alert(`Failed to delete session: ${err.message}`);
    }
  };

  const handleOpenPdfReport = async (session: BenchmarkSession) => {
    try {
      const samples = await fetchSessionSamples(session.session_id);
      setReportSamples(samples);
      setReportSession(session);
    } catch (err) {
      console.error('Failed to open PDF report:', err);
    }
  };

  const handleExportJSON = async (session: BenchmarkSession) => {
    try {
      const samples = await fetchSessionSamples(session.session_id);
      const payload = {
        benchmark_metadata: session,
        telemetry_samples: samples,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${session.session_name}_trace.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to export JSON:', err);
    }
  };

  const handleExportCSV = async (session: BenchmarkSession) => {
    try {
      const samples = await fetchSessionSamples(session.session_id);
      const header = [
        'timestamp_ms',
        'is_foreground',
        'cpu_user_pct',
        'cpu_kernel_pct',
        'cpu_total_pct',
        'memory_rss_bytes',
        'memory_vsz_bytes',
        'disk_read_bytes_sec',
        'disk_write_bytes_sec',
        'net_recv_bytes_sec',
        'net_sent_bytes_sec',
        'gpu_util_pct',
        'thread_count',
        'handle_count',
      ];
      const rows = samples.map((s) => [
        s.timestamp_ms,
        s.is_foreground ? 1 : 0,
        s.cpu_user_pct.toFixed(2),
        s.cpu_kernel_pct.toFixed(2),
        s.cpu_total_pct.toFixed(2),
        s.memory_rss_bytes,
        s.memory_vsz_bytes,
        s.disk_read_bytes_sec,
        s.disk_write_bytes_sec,
        // network and GPU are system-wide, so they are left empty for process recordings
        s.pid === 0 ? s.net_recv_bytes_sec : '',
        s.pid === 0 ? s.net_sent_bytes_sec : '',
        s.pid === 0 ? (s.gpu_util_pct?.toFixed(1) ?? '') : '',
        s.thread_count,
        s.handle_count,
      ]);
      const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${session.session_name}_telemetry.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to export CSV:', err);
    }
  };

  const handleTriggerCompare = () => {
    if (selectedSessionIds.length !== 2) return;
    const sessionA = sessions.find((s) => s.session_id === selectedSessionIds[0]);
    const sessionB = sessions.find((s) => s.session_id === selectedSessionIds[1]);
    if (sessionA && sessionB && onCompareSessions) {
      onCompareSessions(sessionA, sessionB);
    }
  };

  return (
    <div className="space-y-4 w-full animate-in fade-in duration-150">
      {/* Top Banner & Search Filter Ribbon */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
              <FileText size={18} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span>Recorded Benchmark Traces &amp; Variants</span>
                <span className="text-[11px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-full">
                  {filteredSessions.length} / {sessions.length}
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Persistent trace repository. Click any row to inspect deep telemetry and export reports.
              </p>
            </div>
          </div>

          <label className="ml-auto flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-[13px] font-semibold hover:bg-slate-100 focus-within:outline-2 focus-within:outline-blue-500 dark:border-slate-700 dark:hover:bg-slate-800">
            <Upload size={13} />
            Import run
            <input
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  await importSession(file);
                  onRefreshSessions();
                } catch (err) {
                  alert(`Could not import ${file.name}: ${err instanceof Error ? err.message : err}`);
                }
              }}
            />
          </label>

          {/* Search Box */}
          <div className="relative w-full md:w-72">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search trace name, app, variant..."
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Variant Tags Quick Filter Bar */}
        {variantTags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-0.5 text-xs border-t border-slate-100 dark:border-slate-800/80">
            <span className="text-[10px] uppercase font-bold text-slate-400 mr-1 flex items-center gap-1 shrink-0">
              <Filter size={11} /> Variant:
            </span>
            <button
              onClick={() => setSelectedVariant('ALL')}
              className={`px-3 py-1 rounded-full text-xs font-mono font-bold transition shrink-0 cursor-pointer ${
                selectedVariant === 'ALL'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-850 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              All Runs ({sessions.length})
            </button>
            {variantTags.map((tag) => {
              const count = sessions.filter((s) => s.variant_tag === tag).length;
              return (
                <button
                  key={tag}
                  onClick={() => setSelectedVariant(tag)}
                  className={`px-3 py-1 rounded-full text-xs font-mono font-bold transition shrink-0 cursor-pointer ${
                    selectedVariant === tag
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-850 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {tag} ({count})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Floating Comparison Action Bar */}
      {selectedSessionIds.length > 0 && (
        <div className="bg-blue-600 text-white p-3.5 px-5 rounded-2xl flex items-center justify-between shadow-lg animate-in slide-in-from-top-2">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center font-bold font-mono">
              {selectedSessionIds.length}
            </div>
            <div>
              <span className="font-bold text-sm">
                {selectedSessionIds.length === 2
                  ? 'Two benchmark traces selected for regression comparison'
                  : `Selected ${selectedSessionIds.length} trace${selectedSessionIds.length > 1 ? 's' : ''} (select 2 to compare)`}
              </span>
              <p className="text-xs text-blue-100">
                Overlay time series, compare CPU time and peak memory
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelectedSessionIds([])}
              className="px-3 py-1.5 text-xs text-white/80 hover:text-white hover:bg-white/10 rounded-xl transition cursor-pointer"
            >
              Deselect All
            </button>
            {selectedSessionIds.length === 2 && onCompareSessions && (
              <button
                onClick={handleTriggerCompare}
                className="inline-flex items-center gap-1.5 bg-white text-blue-600 hover:bg-blue-50 font-bold text-xs px-4 py-2 rounded-xl transition shadow-xs cursor-pointer active:scale-95"
              >
                <GitCompare size={14} />
                <span>Compare Selected in Studio (2/2)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Primary Clean Data Table View */}
      {filteredSessions.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-slate-400 space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-850 flex items-center justify-center mx-auto text-slate-400">
            <FileText size={24} />
          </div>
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            No matching benchmark traces found
          </p>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {searchTerm || selectedVariant !== 'ALL'
              ? 'Try adjusting your search keywords or clear variant filter chips.'
              : 'Start a recording session from the Live Telemetry or Process Explorer tab to record verified benchmark traces!'}
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-50 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      checked={
                        selectedSessionIds.length === filteredSessions.length &&
                        filteredSessions.length > 0
                      }
                      onChange={() => {
                        if (selectedSessionIds.length === filteredSessions.length) {
                          setSelectedSessionIds([]);
                        } else {
                          setSelectedSessionIds(filteredSessions.map((s) => s.session_id));
                        }
                      }}
                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer h-4 w-4"
                      title="Select all traces"
                    />
                  </th>
                  <th className="py-3 px-4">Application</th>
                  <th className="py-3 px-4">Trace Name</th>
                  <th className="py-3 px-4">Variant</th>
                  <th className="py-3 px-4">Duration</th>
                  <th className="py-3 px-4">Peak CPU</th>
                  <th className="py-3 px-4">Peak RAM</th>
                  <th className="py-3 px-4">Recorded At</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredSessions.map((s) => {
                  const isSelected = selectedSessionIds.includes(s.session_id);
                  const isLoading = loadingSessionId === s.session_id;

                  return (
                    <tr
                      key={s.session_id}
                      onClick={() => handleOpenInspector(s)}
                      className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition cursor-pointer group ${
                        isSelected ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
                      }`}
                    >
                      {/* Checkbox Column */}
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => toggleSelectSession(s.session_id, e)}
                          className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer h-4 w-4"
                        />
                      </td>

                      {/* Application Column */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0">
                            <AppIcon name={s.app_name} size={18} />
                          </div>
                          <div>
                            <span className="font-bold text-slate-900 dark:text-slate-100 block">
                              {s.app_name}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              v{s.version_string}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Trace Name Column */}
                      <td className="py-3 px-4">
                        <span className="font-bold text-blue-600 dark:text-blue-400 hover:underline group-hover:text-blue-500">
                          {s.session_name}
                        </span>
                        {s.test_purpose && (
                          <span className="text-[10px] text-slate-400 block truncate max-w-xs">
                            {s.test_purpose}
                          </span>
                        )}
                      </td>

                      {/* Variant Column */}
                      <td className="py-3 px-4">
                        <span className="bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[10px] px-2.5 py-0.5 rounded-full font-bold">
                          {s.variant_tag}
                        </span>
                      </td>

                      {/* Duration Column */}
                      <td className="py-3 px-4 text-slate-900 dark:text-slate-100 font-bold">
                        {formatDuration(s.duration_ms / 1000)}
                      </td>

                      {/* Peak CPU Column */}
                      <td className="py-3 px-4 text-amber-600 dark:text-amber-400 font-bold">
                        {formatCpu(s.peak_cpu_pct)}
                      </td>

                      {/* Peak RAM Column */}
                      <td className="py-3 px-4 text-purple-600 dark:text-purple-400 font-bold">
                        {formatBytes(s.peak_rss_bytes)}
                      </td>

                      {/* Recorded At Column */}
                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        <div>{new Date(s.start_time_iso).toLocaleDateString()}</div>
                        <div className="text-[10px] text-slate-400">
                          {new Date(s.start_time_iso).toLocaleTimeString()}
                        </div>
                      </td>

                      {/* Actions: ONLY Replay and Delete on the outside row */}
                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={(e) => handleReplayTrace(s, e)}
                            disabled={isLoading}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer active:scale-95 disabled:opacity-50"
                            title="Scrub & Replay Historical Telemetry"
                          >
                            <Play size={12} fill="currentColor" />
                            <span>{isLoading ? 'Loading...' : 'Replay'}</span>
                          </button>
                          <button
                            onClick={(e) => handleDeleteSession(s, e)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-xl transition cursor-pointer"
                            title="Delete Trace"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Dedicated Trace Detail Inspector Modal */}
      {inspectorSession && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/40">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 shadow-xs">
                  <AppIcon name={inspectorSession.app_name} size={24} />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white font-mono">
                      {inspectorSession.session_name}
                    </h2>
                    <span className="text-[11px] font-mono font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-2.5 py-0.5 rounded-full">
                      {inspectorSession.variant_tag}
                    </span>
                    <span className="text-[11px] font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md">
                      v{inspectorSession.version_string}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    {inspectorSession.app_name} &bull; Recorded on{' '}
                    {new Date(inspectorSession.start_time_iso).toLocaleDateString()} at{' '}
                    {new Date(inspectorSession.start_time_iso).toLocaleTimeString()}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setInspectorSession(null)}
                className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body - Scrollable */}
            <div className="p-6 overflow-y-auto space-y-5">
              {/* Rollup Performance Statistics Grid */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Activity size={13} className="text-blue-500" />
                  <span>Telemetry Performance Rollup</span>
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                  <div className="bg-slate-50 dark:bg-[#070b14] p-3 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-[10px] text-slate-400 block uppercase font-bold">Duration</span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 block">
                      {formatDuration(inspectorSession.duration_ms / 1000)}
                    </span>
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      {formatCount(inspectorSession.sample_count)} samples
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-[#070b14] p-3 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-[10px] text-slate-400 block uppercase font-bold">CPU Usage</span>
                    <span className="text-sm font-bold text-amber-600 dark:text-amber-400 mt-0.5 block">
                      Peak {formatCpu(inspectorSession.peak_cpu_pct)}
                    </span>
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Avg {formatCpu(inspectorSession.avg_cpu_pct)}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-[#070b14] p-3 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-[10px] text-slate-400 block uppercase font-bold">RAM Footprint</span>
                    <span className="text-sm font-bold text-purple-600 dark:text-purple-400 mt-0.5 block">
                      Peak {formatBytes(inspectorSession.peak_rss_bytes)}
                    </span>
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Max Resident Set
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-[#070b14] p-3 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-[10px] text-slate-400 block uppercase font-bold">Disk Storage I/O</span>
                    <span className="text-sm font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">
                      Read {formatBytes(inspectorSession.total_disk_read_bytes)}
                    </span>
                    <span className="text-[10px] text-slate-400 mt-0.5 block">
                      Write {formatBytes(inspectorSession.total_disk_write_bytes)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Benchmark Context & Metadata (View / Edit Mode) */}
              <div className="space-y-3 bg-slate-50/50 dark:bg-slate-900/30 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <FileText size={13} className="text-blue-500" />
                    <span>Benchmark Context &amp; Purpose</span>
                  </h3>
                  {!isEditingMetadata ? (
                    <button
                      onClick={() => setIsEditingMetadata(true)}
                      className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <Edit2 size={12} />
                      <span>Edit Metadata</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={handleSaveMetadata}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1 bg-emerald-600 text-white rounded-lg font-bold hover:bg-emerald-700 transition cursor-pointer"
                      >
                        <Check size={12} />
                        <span>Save</span>
                      </button>
                      <button
                        onClick={() => setIsEditingMetadata(false)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1 bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-lg font-bold hover:bg-slate-300 transition cursor-pointer"
                      >
                        <X size={12} />
                        <span>Cancel</span>
                      </button>
                    </div>
                  )}
                </div>

                {isEditingMetadata ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                        Trace Name
                      </label>
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg p-2 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                        Variant Tag
                      </label>
                      <input
                        type="text"
                        value={editVariant}
                        onChange={(e) => setEditVariant(e.target.value)}
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg p-2 font-mono text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                        Test Purpose &amp; Goal
                      </label>
                      <textarea
                        value={editPurpose}
                        onChange={(e) => setEditPurpose(e.target.value)}
                        rows={2}
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg p-2 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                        Environment Conditions
                      </label>
                      <input
                        type="text"
                        value={editConditions}
                        onChange={(e) => setEditConditions(e.target.value)}
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg p-2 text-xs"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">
                        Test Purpose &amp; Goal
                      </span>
                      <p className="text-slate-800 dark:text-slate-200 mt-1 font-medium">
                        {inspectorSession.test_purpose || 'Standard production telemetry benchmark run'}
                      </p>
                    </div>

                    <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                      <span className="text-[10px] text-slate-400 uppercase font-bold block">
                        Environment Conditions
                      </span>
                      <p className="text-slate-800 dark:text-slate-200 mt-1 font-medium">
                        {inspectorSession.test_conditions || 'Standard production baseline (clean state)'}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Hardware Snapshot */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <HardDrive size={13} className="text-purple-500" />
                  <span>Hardware Snapshot at Capture</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
                  <div className="bg-slate-50 dark:bg-[#070b14] p-2.5 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-[10px] text-slate-400 block uppercase font-bold">CPU Core Model</span>
                    <span className="text-slate-800 dark:text-slate-200 font-bold mt-0.5 block truncate">
                      {inspectorSession.hardware_snapshot?.cpu_model || 'Intel / AMD Processor'}
                    </span>
                  </div>
                  <div className="bg-slate-50 dark:bg-[#070b14] p-2.5 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-[10px] text-slate-400 block uppercase font-bold">Total Physical RAM</span>
                    <span className="text-slate-800 dark:text-slate-200 font-bold mt-0.5 block">
                      {formatBytes(inspectorSession.hardware_snapshot?.ram_total_bytes || 0)}
                    </span>
                  </div>
                  <div className="bg-slate-50 dark:bg-[#070b14] p-2.5 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-[10px] text-slate-400 block uppercase font-bold">OS Platform</span>
                    <span className="text-slate-800 dark:text-slate-200 font-bold mt-0.5 block truncate">
                      {inspectorSession.hardware_snapshot?.os_name || 'Windows 11'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer - All Action Buttons Inside! */}
            <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2.5">
              <button
                onClick={(e) => handleDeleteSession(inspectorSession, e)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-xl font-bold text-xs transition cursor-pointer border border-rose-200 dark:border-rose-900/60"
              >
                <Trash2 size={14} />
                <span>Delete Trace</span>
              </button>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => handleExportCSV(inspectorSession)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition cursor-pointer"
                  title="Export raw 100ms telemetry ticks in CSV format"
                >
                  <FileSpreadsheet size={14} className="text-emerald-500" />
                  <span>CSV</span>
                </button>

                <button
                  onClick={() => handleExportJSON(inspectorSession)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition cursor-pointer"
                  title="Export full benchmark JSON payload"
                >
                  <Download size={14} className="text-blue-500" />
                  <span>JSON</span>
                </button>

                <button
                  onClick={() => handleOpenPdfReport(inspectorSession)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition active:scale-95 cursor-pointer"
                  title="Generate publication-ready PDF report"
                >
                  <Printer size={14} />
                  <span>PDF Report</span>
                </button>

                <button
                  onClick={(e) => handleReplayTrace(inspectorSession, e)}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-md transition active:scale-95 cursor-pointer"
                  title="Load full time series into Live Telemetry viewer for scrubbing and replaying"
                >
                  <Play size={14} fill="currentColor" />
                  <span>Scrub &amp; Replay</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Publication PDF Report Modal */}
      {reportSession && (
        <BenchmarkPdfReportModal
          session={reportSession}
          samples={reportSamples}
          onClose={() => setReportSession(null)}
        />
      )}
    </div>
  );
};
