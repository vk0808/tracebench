import React, { useState, useMemo } from 'react';
import { BenchmarkSession, TelemetrySample } from '../types';
import { fetchSessionSamples, updateSessionMetadata } from '../api';
import { BenchmarkPdfReportModal } from './BenchmarkPdfReportModal';
import { AppIcon } from './AppIcon';
import { formatBytes, formatCpu, formatDuration, formatCount } from '../utils/formatters';
import {
  FileText,
  Play,
  Download,
  Edit2,
  Check,
  X,
  FileSpreadsheet,
  Printer,
  Search,
  LayoutGrid,
  List,
  Calendar,
  Clock,
  Cpu,
  Database,
  HardDrive,
  Activity,
  GitCompare,
  Filter,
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
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);

  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editVariant, setEditVariant] = useState('');
  const [editVersion, setEditVersion] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPurpose, setEditPurpose] = useState('');
  const [editConditions, setEditConditions] = useState('');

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

  const toggleSelectSession = (id: string) => {
    setSelectedSessionIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleStartEdit = (s: BenchmarkSession) => {
    setEditingSessionId(s.session_id);
    setEditName(s.session_name);
    setEditVariant(s.variant_tag);
    setEditVersion(s.version_string);
    setEditDesc(s.description);
    setEditPurpose(s.test_purpose || '');
    setEditConditions(s.test_conditions || '');
  };

  const handleSaveEdit = async (sessionId: string) => {
    try {
      await updateSessionMetadata(sessionId, {
        session_name: editName,
        variant_tag: editVariant,
        version_string: editVersion,
        description: editDesc,
        test_purpose: editPurpose,
        test_conditions: editConditions,
      });
      setEditingSessionId(null);
      onRefreshSessions();
    } catch (err) {
      console.error('Failed to update metadata:', err);
    }
  };

  const handleInspectTrace = async (session: BenchmarkSession) => {
    setLoadingSessionId(session.session_id);
    try {
      const samples = await fetchSessionSamples(session.session_id);
      onLoadSessionToViewer(session, samples);
    } catch (err) {
      console.error('Failed to load session trace:', err);
    } finally {
      setLoadingSessionId(null);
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
        s.net_recv_bytes_sec || 0,
        s.net_sent_bytes_sec || 0,
        s.gpu_util_pct?.toFixed(1) || 0,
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
      {/* Control Banner & Filter Bar */}
      <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/80 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 flex items-center justify-center">
                <FileText size={16} />
              </div>
              Recorded Benchmark Traces & Variants
              <span className="text-xs font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-full">
                {filteredSessions.length} / {sessions.length}
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Persistent trace repository with automated statistical regression, publication PDF reports, and telemetry exports
            </p>
          </div>

          {/* Search & Layout Toggles */}
          <div className="flex items-center gap-2.5 w-full lg:w-auto">
            <div className="relative flex-1 lg:w-64">
              <Search size={14} className="absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                placeholder="Search trace name, app, variant..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl pl-9 pr-7 py-2 text-xs font-mono focus:outline-hidden focus:border-blue-500 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="flex items-center bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1 shrink-0">
              <button
                onClick={() => setViewMode('cards')}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
                title="Executive Cards View"
              >
                <LayoutGrid size={15} />
              </button>
              <button
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
                title="Dense Matrix Table View"
              >
                <List size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* Variant Filter Chips */}
        {variantTags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-1 scrollbar-none text-xs">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1.5 shrink-0 flex items-center gap-1">
              <Filter size={11} />
              Variant:
            </span>
            <button
              onClick={() => setSelectedVariant('ALL')}
              className={`px-3 py-1 rounded-full text-xs font-mono font-bold transition shrink-0 cursor-pointer ${
                selectedVariant === 'ALL'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-850 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800'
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
                      : 'bg-slate-100 dark:bg-slate-850 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {tag} ({count})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Direct Comparison Bar (Floats when traces are checked) */}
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
                Overlay time series, evaluate CPU core-seconds speedup, and calculate memory deltas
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

      {/* Main Content Area */}
      {filteredSessions.length === 0 ? (
        <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-slate-400 space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-850 flex items-center justify-center mx-auto text-slate-400">
            <FileText size={24} />
          </div>
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            No matching benchmark traces found
          </p>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {searchTerm || selectedVariant !== 'ALL'
              ? 'Try adjusting your search keywords or clear variant filter chips.'
              : 'Start a recording session from the Live Telemetry or Process Explorer tab to generate verified benchmark traces!'}
          </p>
        </div>
      ) : viewMode === 'cards' ? (
        /* Executive Cards Grid */
        <div className="grid grid-cols-1 gap-3.5 w-full">
          {filteredSessions.map((s) => {
            const isEditing = editingSessionId === s.session_id;
            const isSelected = selectedSessionIds.includes(s.session_id);

            return (
              <div
                key={s.session_id}
                className={`bg-white dark:bg-[#0c1220] border rounded-2xl p-5 shadow-xs transition space-y-3.5 ${
                  isSelected
                    ? 'border-blue-500 dark:border-blue-500 ring-2 ring-blue-500/20'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {/* Header Row with App Icon, Name, and Tags */}
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800/80">
                  {isEditing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full max-w-xl">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 font-mono"
                        placeholder="Session Name"
                      />
                      <input
                        type="text"
                        value={editVariant}
                        onChange={(e) => setEditVariant(e.target.value)}
                        className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 font-mono"
                        placeholder="Variant Tag"
                      />
                      <input
                        type="text"
                        value={editVersion}
                        onChange={(e) => setEditVersion(e.target.value)}
                        className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 font-mono"
                        placeholder="Version"
                      />
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectSession(s.session_id)}
                        className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer h-4 w-4"
                        title="Select for Studio Comparison"
                      />
                      <div className="w-10 h-10 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0">
                        <AppIcon name={s.app_name} size={22} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 dark:text-slate-100 text-sm font-mono">
                            {s.session_name}
                          </span>
                          <span className="text-[11px] bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
                            {s.variant_tag}
                          </span>
                          <span className="text-[11px] bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md font-mono font-medium">
                            v{s.version_string}
                          </span>
                        </div>
                        <span className="text-xs text-slate-500 font-mono block mt-0.5">
                          {s.app_name} &bull; Recorded on {new Date(s.start_time_iso).toLocaleDateString()} at{' '}
                          {new Date(s.start_time_iso).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Action Toolbar */}
                  <div className="flex items-center gap-2 ml-auto sm:ml-0 flex-wrap">
                    {isEditing ? (
                      <>
                        <button
                          onClick={() => handleSaveEdit(s.session_id)}
                          className="flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                        >
                          <Check size={14} /> Save
                        </button>
                        <button
                          onClick={() => setEditingSessionId(null)}
                          className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                        >
                          <X size={16} />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => handleStartEdit(s)}
                          className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-850 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                          title="Edit Purpose & Conditions"
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          onClick={() => handleOpenPdfReport(s)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
                          title="Generate Publication-Quality PDF Report"
                        >
                          <Printer size={13} />
                          <span>PDF Report</span>
                        </button>
                        <button
                          onClick={() => handleExportJSON(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 dark:bg-slate-850 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-800 transition cursor-pointer"
                          title="Download Raw JSON Trace"
                        >
                          <Download size={13} /> JSON
                        </button>
                        <button
                          onClick={() => handleExportCSV(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 dark:bg-slate-850 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-800 transition cursor-pointer"
                          title="Download Telemetry CSV"
                        >
                          <FileSpreadsheet size={13} className="text-emerald-600 dark:text-emerald-400" /> CSV
                        </button>
                        <button
                          onClick={() => handleInspectTrace(s)}
                          disabled={loadingSessionId === s.session_id}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer active:scale-95"
                        >
                          <Play size={12} fill="currentColor" />
                          <span>{loadingSessionId === s.session_id ? 'Loading...' : 'Scrub & Replay'}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Purpose & Conditions display */}
                {(s.test_purpose || s.test_conditions) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                    {s.test_purpose && (
                      <div className="bg-slate-50 dark:bg-[#070b14] p-3 rounded-xl border border-slate-200 dark:border-slate-850 text-slate-700 dark:text-slate-300">
                        <span className="text-[10px] uppercase font-bold text-blue-600 dark:text-blue-400 block mb-0.5">
                          Test Purpose & Goal
                        </span>
                        {s.test_purpose}
                      </div>
                    )}
                    {s.test_conditions && (
                      <div className="bg-slate-50 dark:bg-[#070b14] p-3 rounded-xl border border-slate-200 dark:border-slate-850 text-slate-700 dark:text-slate-300">
                        <span className="text-[10px] uppercase font-bold text-amber-600 dark:text-amber-400 block mb-0.5">
                          Environment Conditions
                        </span>
                        {s.test_conditions}
                      </div>
                    )}
                  </div>
                )}

                {/* Metric Badges Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs pt-0.5">
                  <div className="bg-slate-50 dark:bg-[#070b14] p-2.5 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-slate-400 block text-[10px] uppercase font-bold flex items-center gap-1">
                      <Clock size={11} /> Duration
                    </span>
                    <span className="font-mono text-slate-900 dark:text-slate-100 font-bold text-xs mt-0.5 block">
                      {formatDuration(s.duration_ms / 1000)}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-[#070b14] p-2.5 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-slate-400 block text-[10px] uppercase font-bold flex items-center gap-1">
                      <Activity size={11} /> 100ms Samples
                    </span>
                    <span className="font-mono text-blue-600 dark:text-blue-400 font-bold text-xs mt-0.5 block">
                      {formatCount(s.sample_count)} ticks
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-[#070b14] p-2.5 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-slate-400 block text-[10px] uppercase font-bold flex items-center gap-1">
                      <Cpu size={11} /> Peak CPU
                    </span>
                    <span className="font-mono text-amber-600 dark:text-amber-400 font-bold text-xs mt-0.5 block">
                      {formatCpu(s.peak_cpu_pct)}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-[#070b14] p-2.5 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-slate-400 block text-[10px] uppercase font-bold flex items-center gap-1">
                      <Database size={11} /> Peak RAM RSS
                    </span>
                    <span className="font-mono text-purple-600 dark:text-purple-400 font-bold text-xs mt-0.5 block">
                      {formatBytes(s.peak_rss_bytes)}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-[#070b14] p-2.5 rounded-xl border border-slate-200 dark:border-slate-850">
                    <span className="text-slate-400 block text-[10px] uppercase font-bold flex items-center gap-1">
                      <HardDrive size={11} /> Disk I/O Read
                    </span>
                    <span className="font-mono text-slate-700 dark:text-slate-300 font-bold text-xs mt-0.5 block">
                      {formatBytes(s.total_disk_read_bytes)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Dense Matrix Table View */
        <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[10px]">
                <tr>
                  <th className="py-3 px-4 w-8">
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
                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-4">Application</th>
                  <th className="py-3 px-4">Trace Name</th>
                  <th className="py-3 px-4">Variant</th>
                  <th className="py-3 px-4">Duration</th>
                  <th className="py-3 px-4">Peak CPU</th>
                  <th className="py-3 px-4">Peak RAM</th>
                  <th className="py-3 px-4">Samples</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredSessions.map((s) => {
                  const isSelected = selectedSessionIds.includes(s.session_id);
                  return (
                    <tr
                      key={s.session_id}
                      className={`hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition ${
                        isSelected ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
                      }`}
                    >
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectSession(s.session_id)}
                          className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <AppIcon name={s.app_name} size={18} />
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {s.app_name}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-200">
                        {s.session_name}
                      </td>
                      <td className="py-3 px-4">
                        <span className="bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[10px] px-2 py-0.5 rounded-full font-bold">
                          {s.variant_tag}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-900 dark:text-slate-100 font-bold">
                        {formatDuration(s.duration_ms / 1000)}
                      </td>
                      <td className="py-3 px-4 text-amber-600 dark:text-amber-400 font-bold">
                        {formatCpu(s.peak_cpu_pct)}
                      </td>
                      <td className="py-3 px-4 text-purple-600 dark:text-purple-400 font-bold">
                        {formatBytes(s.peak_rss_bytes)}
                      </td>
                      <td className="py-3 px-4 text-blue-600 dark:text-blue-400 font-bold">
                        {formatCount(s.sample_count)} ticks
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleOpenPdfReport(s)}
                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded-lg transition cursor-pointer"
                            title="Generate PDF Report"
                          >
                            <Printer size={13} />
                          </button>
                          <button
                            onClick={() => handleExportCSV(s)}
                            className="p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                            title="Export CSV"
                          >
                            <FileSpreadsheet size={13} />
                          </button>
                          <button
                            onClick={() => handleInspectTrace(s)}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg transition font-bold cursor-pointer"
                            title="Scrub & Replay"
                          >
                            <Play size={13} fill="currentColor" />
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