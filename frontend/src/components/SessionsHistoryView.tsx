import React, { useState } from 'react';
import { BenchmarkSession, TelemetrySample } from '../types';
import { fetchSessionSamples, updateSessionMetadata } from '../api';
import { BenchmarkPdfReportModal } from './BenchmarkPdfReportModal';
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
} from 'lucide-react';

interface SessionsHistoryViewProps {
  sessions: BenchmarkSession[];
  onLoadSessionToViewer: (session: BenchmarkSession, samples: TelemetrySample[]) => void;
  onRefreshSessions: () => void;
  onOpenPdfReport?: (session: BenchmarkSession, samples: TelemetrySample[]) => void;
}

export const SessionsHistoryView: React.FC<SessionsHistoryViewProps> = ({
  sessions,
  onLoadSessionToViewer,
  onRefreshSessions,
}) => {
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

  return (
    <div className="space-y-4 w-full">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileText className="text-blue-600 dark:text-blue-400" size={20} />
            Recorded Benchmark Traces & Variants ({sessions.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Persistent archive of verified benchmark performance runs with individual PDF, CSV, and JSON export options
          </p>
        </div>
      </div>

      <div className="space-y-3 w-full">
        {sessions.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-slate-400">
            No benchmark sessions recorded yet. Start recording from the Live Telemetry or Process Explorer tab!
          </div>
        ) : (
          sessions.map((s) => {
            const isEditing = editingSessionId === s.session_id;
            const durSec = (s.duration_ms / 1000).toFixed(1);
            const peakRssMb = ((s.peak_rss_bytes || 0) / (1024 * 1024)).toFixed(1);

            return (
              <div
                key={s.session_id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition space-y-3 w-full"
              >
                {/* Header Row */}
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
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-sm font-mono">
                        {s.session_name}
                      </span>
                      <span className="text-xs bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-2.5 py-0.5 rounded-full font-mono font-bold">
                        {s.variant_tag}
                      </span>
                      <span className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded font-mono font-medium">
                        v{s.version_string}
                      </span>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex items-center gap-2">
                    {isEditing ? (
                      <>
                        <button
                          onClick={() => handleSaveEdit(s.session_id)}
                          className="flex items-center gap-1 px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold"
                        >
                          <Check size={14} /> Save
                        </button>
                        <button
                          onClick={() => setEditingSessionId(null)}
                          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                        >
                          <X size={16} />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => handleStartEdit(s)}
                          className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg transition"
                          title="Edit Purpose, Conditions & Notes"
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          onClick={() => handleOpenPdfReport(s)}
                          className="flex items-center gap-1.5 px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-sm transition"
                          title="Generate Publication-Quality PDF Report"
                        >
                          <Printer size={13} /> PDF Report
                        </button>
                        <button
                          onClick={() => handleExportJSON(s)}
                          className="flex items-center gap-1 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 transition"
                          title="Download Raw JSON Trace"
                        >
                          <Download size={13} /> JSON
                        </button>
                        <button
                          onClick={() => handleExportCSV(s)}
                          className="flex items-center gap-1 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 transition"
                          title="Download Telemetry CSV"
                        >
                          <FileSpreadsheet size={13} className="text-emerald-600 dark:text-emerald-400" /> CSV
                        </button>
                        <button
                          onClick={() => handleInspectTrace(s)}
                          disabled={loadingSessionId === s.session_id}
                          className="flex items-center gap-1.5 px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-sm transition"
                        >
                          <Play size={12} fill="currentColor" />
                          {loadingSessionId === s.session_id ? 'Loading...' : 'Scrub & Replay'}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Purpose & Conditions display */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  {s.test_purpose && (
                    <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      <span className="text-[10px] uppercase font-bold text-blue-600 dark:text-blue-400 block mb-0.5">
                        Test Purpose & Goal
                      </span>
                      {s.test_purpose}
                    </div>
                  )}
                  {s.test_conditions && (
                    <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      <span className="text-[10px] uppercase font-bold text-amber-600 dark:text-amber-400 block mb-0.5">
                        Environment Conditions
                      </span>
                      {s.test_conditions}
                    </div>
                  )}
                </div>

                {/* Metrics Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs pt-1">
                  <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block text-[10px] uppercase font-bold">Duration</span>
                    <span className="font-mono text-slate-900 dark:text-slate-100 font-bold">
                      {formatDuration(s.duration_ms / 1000)}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block text-[10px] uppercase font-bold">100ms Samples</span>
                    <span className="font-mono text-blue-600 dark:text-blue-400 font-bold">
                      {formatCount(s.sample_count)} ticks
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block text-[10px] uppercase font-bold">Peak CPU</span>
                    <span className="font-mono text-amber-600 dark:text-amber-400 font-bold">
                      {formatCpu(s.peak_cpu_pct)}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block text-[10px] uppercase font-bold">Peak RAM RSS</span>
                    <span className="font-mono text-purple-600 dark:text-purple-400 font-bold">
                      {formatBytes(s.peak_rss_bytes)}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-slate-950 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500 block text-[10px] uppercase font-bold">Recorded At</span>
                    <span className="font-mono text-slate-500 text-[11px]">
                      {new Date(s.start_time_iso).toLocaleTimeString()}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* PDF Report Viewer & Downloader Modal */}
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
