import React, { useMemo, useRef, useState } from 'react';
import { BenchmarkSession, TelemetrySample } from '../../types';
import { formatBytes, formatBytesRate, formatCpu, formatDuration, formatCount } from '../../utils/formatters';
import {
  FileText,
  Printer,
  Download,
  X,
  HardDrive,
  ShieldCheck,
  Activity,
} from 'lucide-react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

interface BenchmarkPdfReportModalProps {
  session: BenchmarkSession | null;
  samples?: TelemetrySample[];
  onClose: () => void;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export const BenchmarkPdfReportModal: React.FC<BenchmarkPdfReportModalProps> = ({
  session,
  samples = [],
  onClose,
}) => {
  const reportRef = useRef<HTMLDivElement | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  const stats = useMemo(() => {
    if (!session) return null;
    const cpuVals = samples.map((s) => s.cpu_total_pct).sort((a, b) => a - b);
    const userVals = samples.map((s) => s.cpu_user_pct);
    const kernelVals = samples.map((s) => s.cpu_kernel_pct);
    // Private working set of the whole tree (system sessions: memory in use)
    const rssVals = samples.map((s) => s.memory_rss_bytes);
    const vszVals = samples.map((s) => s.memory_vsz_bytes);
    const threadVals = samples.map((s) => s.thread_count);
    const handleVals = samples.map((s) => s.handle_count);
    const diskR = samples.map((s) => s.disk_read_bytes_sec);
    const diskW = samples.map((s) => s.disk_write_bytes_sec);
    const netRx = samples.map((s) => s.net_recv_bytes_sec);
    const netTx = samples.map((s) => s.net_sent_bytes_sec);

    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
    const max = (arr: number[]) => (arr.length ? Math.max(...arr) : 0);
    const min = (arr: number[]) => (arr.length ? Math.min(...arr) : 0);

    const initialRss = rssVals.length ? rssVals[0] : (session.peak_rss_bytes || 0);
    const finalRss = rssVals.length ? rssVals[rssVals.length - 1] : (session.peak_rss_bytes || 0);
    const rssDelta = finalRss - initialRss;

    return {
      isSystem: samples.length > 0 ? samples[0].pid === 0 : session.app_name.includes('Operating System'),
      hasSamples: samples.length > 0,
      cpuMin: cpuVals.length ? min(cpuVals) : 0,
      cpuAvg: cpuVals.length ? avg(cpuVals) : session.avg_cpu_pct,
      cpuP95: cpuVals.length ? percentile(cpuVals, 95) : session.peak_cpu_pct,
      cpuP99: cpuVals.length ? percentile(cpuVals, 99) : session.peak_cpu_pct,
      cpuMax: cpuVals.length ? max(cpuVals) : session.peak_cpu_pct,
      userAvg: avg(userVals),
      kernelAvg: avg(kernelVals),
      rssInitial: initialRss,
      rssAvg: rssVals.length ? avg(rssVals) : session.peak_rss_bytes,
      rssPeak: rssVals.length ? max(rssVals) : session.peak_rss_bytes,
      rssDelta,
      vszPeak: vszVals.length ? max(vszVals) : 0,
      threadsAvg: avg(threadVals),
      threadsPeak: max(threadVals),
      handlesAvg: avg(handleVals),
      handlesPeak: max(handleVals),
      diskReadPeak: max(diskR),
      diskWritePeak: max(diskW),
      netRxPeak: max(netRx),
      netTxPeak: max(netTx),
    };
  }, [session, samples]);

  if (!session || !stats) return null;

  const hw = session.hardware_snapshot || {};
  const totalRamGb = hw.total_ram_bytes ? (hw.total_ram_bytes / (1024 ** 3)).toFixed(1) : '—';
  const freeRamGb = hw.free_ram_bytes ? (hw.free_ram_bytes / (1024 ** 3)).toFixed(1) : '—';
  const usedRamGb = hw.used_ram_bytes ? (hw.used_ram_bytes / (1024 ** 3)).toFixed(1) : '—';
  const disks: any[] = Array.isArray(hw.disks) ? hw.disks : [];

  const handleDownloadPdf = async () => {
    if (!reportRef.current) return;
    setGeneratingPdf(true);
    try {
      const canvas = await html2canvas(reportRef.current, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
      });
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`TraceBench_Report_${session.session_name}.pdf`);
    } catch (err) {
      console.error('Failed to generate PDF:', err);
      alert('Failed to generate PDF. You can also use the Print button.');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const userMetadataEntries = session.user_metadata
    ? Object.entries(session.user_metadata).filter(([, v]) => v !== undefined && v !== '')
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[95vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Action Header */}
        <div className="px-6 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2 text-slate-200 text-sm font-semibold">
            <FileText className="text-sky-400" size={18} />
            Benchmark Performance Report &amp; PDF Export
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium border border-slate-700 transition cursor-pointer"
            >
              <Printer size={14} />
              Print / System PDF
            </button>
            <button
              onClick={handleDownloadPdf}
              disabled={generatingPdf}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold shadow-md transition disabled:opacity-50 cursor-pointer"
            >
              <Download size={14} />
              {generatingPdf ? 'Generating PDF...' : 'Download PDF'}
            </button>
            <button
              onClick={onClose}
              aria-label="Close report"
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition ml-2 cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Printable Report Canvas */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-950">
          <div
            ref={reportRef}
            className="bg-white text-slate-900 p-8 rounded-xl shadow-2xl max-w-3xl mx-auto space-y-5 print:p-0 print:shadow-none font-sans"
          >
            {/* Document Header */}
            <div className="border-b-2 border-slate-900 pb-4 flex justify-between items-start gap-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
                  TraceBench Telemetry &amp; Performance Report
                </span>
                <h1 className="text-xl font-extrabold text-slate-950 tracking-tight mt-0.5 break-all">
                  {session.session_name}
                </h1>
                <p className="text-xs text-slate-600 mt-1 font-mono">
                  Sampling Interval: {session.sampling_interval_ms}ms ({Math.round(1000 / Math.max(1, session.sampling_interval_ms))} Hz) &bull; Samples: {formatCount(session.sample_count)} &bull; Duration: {formatDuration(session.duration_ms / 1000)}
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className="inline-block bg-slate-100 text-slate-800 border border-slate-300 px-2.5 py-0.5 rounded text-[11px] font-mono font-bold uppercase">
                  {session.status || 'COMPLETED'}
                </span>
                <div className="text-[11px] text-slate-500 font-mono mt-1">
                  {new Date(session.start_time_iso).toISOString().replace('T', ' ').slice(0, 19)} UTC
                </div>
              </div>
            </div>

            {/* Test Objective & Conditions (only show conditions if explicitly provided) */}
            {(session.test_purpose || session.description || session.test_conditions) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs">
                <div>
                  <span className="font-bold text-slate-600 uppercase tracking-wide block text-[10px] mb-0.5">
                    Test Objective
                  </span>
                  <p className="text-slate-900 font-medium">
                    {session.test_purpose || session.description || '—'}
                  </p>
                </div>
                <div>
                  <span className="font-bold text-slate-600 uppercase tracking-wide block text-[10px] mb-0.5">
                    Recorded Test Conditions
                  </span>
                  <p className="text-slate-900 font-medium">
                    {session.test_conditions || 'Standard OS runtime (unspecified)'}
                  </p>
                </div>
              </div>
            )}

            {/* Target Identity */}
            <div className="border border-slate-200 rounded-lg p-4 bg-white space-y-2 text-xs">
              <h3 className="font-bold text-slate-900 uppercase tracking-wide text-[11px] flex items-center gap-1.5 border-b border-slate-100 pb-1.5">
                <ShieldCheck size={14} className="text-slate-700" />
                Target Under Test (SUT)
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <span className="text-slate-500 block text-[10px]">Workload / Target</span>
                  <span className="font-bold text-slate-900">{session.app_name}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Build Variant</span>
                  <span className="font-bold text-slate-900 font-mono">{session.variant_tag || 'Baseline'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Version</span>
                  <span className="font-bold text-slate-900 font-mono">v{session.version_string || '1.0.0'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Target PID</span>
                  <span className="font-bold text-slate-900 font-mono">
                    {samples.length > 0 ? samples[0].pid : 0}
                  </span>
                </div>
              </div>

              {hw.target_path && (
                <div className="pt-1">
                  <span className="text-slate-500 text-[10px] block">Executable Path</span>
                  <span className="font-mono text-[11px] text-slate-800 break-all">{hw.target_path}</span>
                </div>
              )}

              {hw.target_sha256 && (
                <div>
                  <span className="text-slate-500 text-[10px] block">SHA-256 Digest</span>
                  <span className="font-mono text-[10px] text-slate-700 break-all">{hw.target_sha256}</span>
                </div>
              )}
            </div>

            {/* Statistical Telemetry Summary Table */}
            <div className="border border-slate-200 rounded-lg p-4 bg-white space-y-3">
              <h3 className="font-bold text-slate-900 uppercase tracking-wide text-[11px] flex items-center gap-1.5 border-b border-slate-100 pb-1.5">
                <Activity size={14} className="text-slate-700" />
                Telemetry Statistical Summary
              </h3>

              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500 font-mono">
                    <th className="py-1.5 pr-3">Metric</th>
                    <th className="py-1.5 px-2 text-right">Min / Initial</th>
                    <th className="py-1.5 px-2 text-right">Average</th>
                    <th className="py-1.5 px-2 text-right">P95</th>
                    <th className="py-1.5 pl-2 text-right">Peak / Max</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                  <tr>
                    <td className="py-2 pr-3 font-sans font-semibold text-slate-800">Total CPU Utilization</td>
                    <td className="py-2 px-2 text-right text-slate-600">{formatCpu(stats.cpuMin)}</td>
                    <td className="py-2 px-2 text-right font-bold text-slate-900">{formatCpu(stats.cpuAvg)}</td>
                    <td className="py-2 px-2 text-right text-slate-700">{formatCpu(stats.cpuP95)}</td>
                    <td className="py-2 pl-2 text-right font-bold text-slate-900">{formatCpu(stats.cpuMax)}</td>
                  </tr>
                  {stats.hasSamples && (
                    <tr>
                      <td className="py-2 pr-3 font-sans text-slate-600">CPU Split (User / Kernel)</td>
                      <td className="py-2 px-2 text-right text-slate-400">—</td>
                      <td className="py-2 px-2 text-right text-slate-700" colSpan={2}>
                        User: {formatCpu(stats.userAvg)} &bull; Kernel: {formatCpu(stats.kernelAvg)}
                      </td>
                      <td className="py-2 pl-2 text-right text-slate-700">P99: {formatCpu(stats.cpuP99)}</td>
                    </tr>
                  )}
                  <tr>
                    <td className="py-2 pr-3 font-sans font-semibold text-slate-800">Memory Footprint (Private WS / RSS)</td>
                    <td className="py-2 px-2 text-right text-slate-600">{formatBytes(stats.rssInitial)}</td>
                    <td className="py-2 px-2 text-right text-slate-700">{formatBytes(stats.rssAvg)}</td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {stats.hasSamples ? `${stats.rssDelta >= 0 ? '+' : '-'}${formatBytes(Math.abs(stats.rssDelta))} Δ` : '—'}
                    </td>
                    <td className="py-2 pl-2 text-right font-bold text-slate-900">{formatBytes(stats.rssPeak)}</td>
                  </tr>
                  {stats.vszPeak > 0 && (
                    <tr>
                      <td className="py-2 pr-3 font-sans text-slate-600">Commit / Virtual Size (VSZ)</td>
                      <td className="py-2 px-2 text-right text-slate-400">—</td>
                      <td className="py-2 px-2 text-right text-slate-400">—</td>
                      <td className="py-2 px-2 text-right text-slate-400">—</td>
                      <td className="py-2 pl-2 text-right text-slate-800">{formatBytes(stats.vszPeak)}</td>
                    </tr>
                  )}
                  <tr>
                    <td className="py-2 pr-3 font-sans font-semibold text-slate-800">Disk I/O (Read / Write)</td>
                    <td className="py-2 px-2 text-right text-slate-600" colSpan={2}>
                      Total R: {formatBytes(session.total_disk_read_bytes)} &bull; W: {formatBytes(session.total_disk_write_bytes)}
                    </td>
                    <td className="py-2 px-2 text-right text-slate-600">
                      {stats.hasSamples ? `R Peak: ${formatBytesRate(stats.diskReadPeak)}` : '—'}
                    </td>
                    <td className="py-2 pl-2 text-right text-slate-800">
                      {stats.hasSamples ? `W Peak: ${formatBytesRate(stats.diskWritePeak)}` : formatBytes((session.total_disk_read_bytes || 0) + (session.total_disk_write_bytes || 0))}
                    </td>
                  </tr>
                  {stats.hasSamples && (
                    <>
                      {stats.isSystem && <tr>
                        <td className="py-2 pr-3 font-sans font-semibold text-slate-800">Network Throughput (RX / TX)</td>
                        <td className="py-2 px-2 text-right text-slate-400">—</td>
                        <td className="py-2 px-2 text-right text-slate-400">—</td>
                        <td className="py-2 px-2 text-right text-slate-600">RX Peak: {formatBytesRate(stats.netRxPeak)}</td>
                        <td className="py-2 pl-2 text-right text-slate-800">TX Peak: {formatBytesRate(stats.netTxPeak)}</td>
                      </tr>}
                      <tr>
                        <td className="py-2 pr-3 font-sans font-semibold text-slate-800">Threads &amp; Kernel Handles</td>
                        <td className="py-2 px-2 text-right text-slate-400">—</td>
                        <td className="py-2 px-2 text-right text-slate-700">
                          {formatCount(stats.threadsAvg)} th / {formatCount(stats.handlesAvg)} hnd
                        </td>
                        <td className="py-2 px-2 text-right text-slate-400">—</td>
                        <td className="py-2 pl-2 text-right text-slate-800">
                          {formatCount(stats.threadsPeak)} th / {formatCount(stats.handlesPeak)} hnd
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
              {!stats.isSystem && (
                <p className="text-[10px] text-slate-500">
                  Figures cover the process and its children. Network and GPU use are not measured per process.
                </p>
              )}
            </div>

            {/* Hardware Baseline Snapshot */}
            <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3 text-xs">
              <h3 className="font-bold text-slate-900 uppercase tracking-wide text-[11px] flex items-center gap-1.5">
                <HardDrive size={14} className="text-slate-700" />
                Host Environment Baseline
              </h3>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="bg-white p-2.5 rounded border border-slate-200">
                  <span className="text-slate-500 text-[10px] block font-semibold">Operating System</span>
                  <span className="font-bold text-slate-900 text-xs">{hw.os_name || '—'} {hw.os_version || ''}</span>
                  {hw.host_name && <span className="text-[10px] text-slate-500 block mt-0.5 font-mono">Host: {hw.host_name}</span>}
                </div>

                <div className="bg-white p-2.5 rounded border border-slate-200">
                  <span className="text-slate-500 text-[10px] block font-semibold">Processor</span>
                  <span className="font-bold text-slate-900 text-xs truncate block" title={hw.cpu_brand}>{hw.cpu_brand || '—'}</span>
                  <span className="text-[10px] text-slate-500 block mt-0.5 font-mono">
                    {hw.cpu_physical_cores || '—'} Cores / {hw.cpu_logical_cores || '—'} Logical
                  </span>
                </div>

                <div className="bg-white p-2.5 rounded border border-slate-200">
                  <span className="text-slate-500 text-[10px] block font-semibold">Physical Memory</span>
                  <span className="font-bold text-slate-900 text-xs">{totalRamGb} GB Total</span>
                  <span className="text-[10px] text-slate-600 block mt-0.5 font-mono">
                    {usedRamGb} GB Used / {freeRamGb} GB Free
                  </span>
                </div>
              </div>

              {disks.length > 0 && (
                <div className="pt-1">
                  <span className="text-[10px] text-slate-500 font-bold uppercase block mb-1">
                    Storage Volumes
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {disks.map((d: any, idx: number) => {
                      const total = (d.total_space_bytes / (1024 ** 3)).toFixed(1);
                      const free = (d.available_space_bytes / (1024 ** 3)).toFixed(1);
                      const freePct = d.total_space_bytes > 0 ? ((d.available_space_bytes / d.total_space_bytes) * 100).toFixed(0) : '0';
                      return (
                        <div key={idx} className="bg-white px-2 py-1.5 rounded border border-slate-200 text-[11px] font-mono">
                          <span className="font-bold text-slate-800">{d.mount_point}</span> ({d.file_system}):{' '}
                          <span className="text-slate-700 font-semibold">{free} GB free</span> / {total} GB ({freePct}%)
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {userMetadataEntries.length > 0 && (
              <div className="border border-slate-200 rounded-lg p-3.5 bg-white text-xs">
                <span className="text-[10px] font-bold uppercase text-slate-500 block mb-1.5">Custom Run Metadata</span>
                <div className="flex flex-wrap gap-2">
                  {userMetadataEntries.map(([k, v]) => (
                    <span key={k} className="bg-slate-100 border border-slate-200 px-2 py-0.5 rounded font-mono text-[11px]">
                      <strong>{k}:</strong> {String(v)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Provenance Footer */}
            <div className="pt-3 border-t border-slate-200 flex justify-between items-center text-[10px] text-slate-500 font-mono">
              <div>Session ID: {session.session_id}</div>
              <div>Generated by TraceBench Profiler</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
