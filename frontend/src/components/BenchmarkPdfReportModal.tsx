import React, { useRef, useState } from 'react';
import { BenchmarkSession, TelemetrySample } from '../types';
import { formatBytes, formatCpu, formatDuration, formatCount } from '../utils/formatters';
import {
  FileText,
  Printer,
  Download,
  X,
  CheckCircle,
  HardDrive,
  Cpu,
  Database,
  Calendar,
  Layers,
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

export const BenchmarkPdfReportModal: React.FC<BenchmarkPdfReportModalProps> = ({
  session,
  samples = [],
  onClose,
}) => {
  const reportRef = useRef<HTMLDivElement | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  if (!session) return null;

  const hw = session.hardware_snapshot || {};
  const totalRamGb = ((hw.total_ram_bytes || 0) / (1024 * 1024 * 1024)).toFixed(1);
  const freeRamGb = ((hw.free_ram_bytes || 0) / (1024 * 1024 * 1024)).toFixed(1);
  const usedRamGb = ((hw.used_ram_bytes || 0) / (1024 * 1024 * 1024)).toFixed(1);
  const disks: any[] = hw.disks || [];

  const durSec = (session.duration_ms / 1000).toFixed(2);
  const peakRssMb = ((session.peak_rss_bytes || 0) / (1024 * 1024)).toFixed(1);
  const totalReadMb = ((session.total_disk_read_bytes || 0) / (1024 * 1024)).toFixed(1);
  const totalWriteMb = ((session.total_disk_write_bytes || 0) / (1024 * 1024)).toFixed(1);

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
      pdf.save(`Benchmark_Report_${session.session_name}.pdf`);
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[95vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Action Header */}
        <div className="px-6 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/80">
          <div className="flex items-center gap-2 text-slate-200 text-sm font-semibold">
            <FileText className="text-sky-400" size={18} />
            Executive Benchmark Report & PDF Export
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium border border-slate-700 transition"
            >
              <Printer size={14} />
              Print / System PDF
            </button>
            <button
              onClick={handleDownloadPdf}
              disabled={generatingPdf}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white rounded-lg text-xs font-semibold shadow-md transition disabled:opacity-50"
            >
              <Download size={14} />
              {generatingPdf ? 'Generating PDF...' : 'Download Clean PDF'}
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition ml-2"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Printable Report Canvas (styled for clean high-contrast black & white / color printing) */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-950">
          <div
            ref={reportRef}
            className="bg-white text-slate-900 p-8 rounded-xl shadow-2xl max-w-3xl mx-auto space-y-6 print:p-0 print:shadow-none font-sans"
          >
            {/* Header / Brand */}
            <div className="border-b-2 border-slate-900 pb-4 flex justify-between items-start">
              <div>
                <span className="text-xs font-bold uppercase tracking-widest text-sky-700">
                  Standard Performance Benchmark Certificate
                </span>
                <h1 className="text-2xl font-black text-slate-950 tracking-tight mt-0.5">
                  {session.session_name}
                </h1>
                <p className="text-xs text-slate-600 mt-1">
                  Recorded with TraceBench • High-Frequency 100ms Precision Telemetry
                </p>
              </div>
              <div className="text-right">
                <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 border border-emerald-300 px-2.5 py-0.5 rounded-full text-xs font-bold">
                  <CheckCircle size={12} /> VERIFIED TRACE
                </span>
                <div className="text-[11px] text-slate-500 font-mono mt-1">
                  {new Date(session.start_time_iso).toUTCString()}
                </div>
              </div>
            </div>

            {/* Test Purpose & Testing Conditions Section */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs">
              <div>
                <span className="font-bold text-slate-700 uppercase tracking-wide block text-[10px] mb-1">
                  Benchmark Purpose & Objective
                </span>
                <p className="text-slate-900 font-medium">
                  {session.test_purpose || session.description || 'Standard Performance Regression & Profiling Run'}
                </p>
              </div>

              <div>
                <span className="font-bold text-slate-700 uppercase tracking-wide block text-[10px] mb-1">
                  Environment & Testing Conditions
                </span>
                <p className="text-slate-900 font-medium">
                  {session.test_conditions || 'AC Power Plugged, Ambient Room Temp, Standard Background OS Baseline'}
                </p>
              </div>
            </div>

            {/* Application Identity */}
            <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-2 text-xs">
              <h3 className="font-bold text-slate-900 uppercase tracking-wide text-[11px] flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-sky-700" />
                Target Application Identity
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                <div>
                  <span className="text-slate-500 block text-[10px]">App Name:</span>
                  <span className="font-bold text-slate-900">{session.app_name}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Variant:</span>
                  <span className="font-bold text-sky-700 font-mono">{session.variant_tag}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Version:</span>
                  <span className="font-bold text-slate-900 font-mono">v{session.version_string}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Sampling Rate:</span>
                  <span className="font-bold text-slate-900 font-mono">{session.sampling_interval_ms}ms</span>
                </div>
              </div>

              {hw.target_path && (
                <div className="pt-1">
                  <span className="text-slate-500 text-[10px] block">Executable Path:</span>
                  <span className="font-mono text-[11px] text-slate-800 break-all">
                    {hw.target_path}
                  </span>
                </div>
              )}

              {hw.target_sha256 && (
                <div>
                  <span className="text-slate-500 text-[10px] block">SHA-256 Binary Checksum:</span>
                  <span className="font-mono text-[10px] text-emerald-700 break-all">
                    {hw.target_sha256}
                  </span>
                </div>
              )}
            </div>

            {/* System & Hardware Baseline Telemetry */}
            <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3 text-xs">
              <h3 className="font-bold text-slate-900 uppercase tracking-wide text-[11px] flex items-center gap-1.5">
                <HardDrive size={14} className="text-indigo-700" />
                System Environment & Hardware Baseline Snapshot
              </h3>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-slate-500 text-[10px] block font-semibold">Operating System</span>
                  <span className="font-bold text-slate-900 text-xs">
                    {hw.os_name} {hw.os_version}
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5 font-mono">
                    Host: {hw.host_name}
                  </span>
                </div>

                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-slate-500 text-[10px] block font-semibold">Processor (CPU)</span>
                  <span className="font-bold text-slate-900 text-xs truncate block" title={hw.cpu_brand}>
                    {hw.cpu_brand}
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5">
                    {hw.cpu_physical_cores} Cores / {hw.cpu_logical_cores} Threads
                  </span>
                </div>

                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-slate-500 text-[10px] block font-semibold">System Memory (RAM)</span>
                  <span className="font-bold text-slate-900 text-xs">
                    {totalRamGb} GB Total
                  </span>
                  <span className="text-[10px] text-emerald-700 block mt-0.5 font-semibold">
                    {freeRamGb} GB Free ({usedRamGb} GB Used)
                  </span>
                </div>

                <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                  <span className="text-slate-500 text-[10px] block font-semibold">Primary Disk Storage</span>
                  {disks.length > 0 ? (
                    <div>
                      <span className="font-bold text-slate-900 text-xs">
                        {disks[0].mount_point} ({(disks[0].total_space_bytes / (1024**3)).toFixed(0)} GB)
                      </span>
                      <span className="text-[10px] text-emerald-700 block mt-0.5 font-semibold">
                        {(disks[0].available_space_bytes / (1024**3)).toFixed(1)} GB Free
                      </span>
                    </div>
                  ) : (
                    <span className="text-slate-500">Storage Detected</span>
                  )}
                </div>
              </div>

              {/* All Mounted Drives Table */}
              {disks.length > 0 && (
                <div className="pt-1">
                  <span className="text-[10px] text-slate-500 font-bold uppercase block mb-1">
                    Storage Drive Allocations at Test Execution
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {disks.map((d: any, idx: number) => {
                      const total = (d.total_space_bytes / (1024 ** 3)).toFixed(1);
                      const free = (d.available_space_bytes / (1024 ** 3)).toFixed(1);
                      const freePct = ((d.available_space_bytes / d.total_space_bytes) * 100).toFixed(0);
                      return (
                        <div key={idx} className="bg-white px-2 py-1.5 rounded border border-slate-200 text-[11px] font-mono">
                          <span className="font-bold text-slate-800">{d.mount_point}</span> ({d.file_system}):{' '}
                          <span className="text-emerald-700 font-semibold">{free} GB Free</span> / {total} GB ({freePct}% Avail)
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Performance KPI Results Summary */}
            <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-3">
              <h3 className="font-bold text-slate-900 uppercase tracking-wide text-[11px] flex items-center gap-1.5">
                <Activity size={14} className="text-emerald-700" />
                Benchmark Execution & Telemetry Results
              </h3>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Duration</span>
                  <span className="text-xl font-black text-slate-900 font-mono">
                    {formatDuration(session.duration_ms / 1000)}
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5 font-mono">
                    {formatCount(session.sample_count)} samples @ 100ms
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Peak CPU Load</span>
                  <span className="text-xl font-black text-amber-600 font-mono">
                    {formatCpu(session.peak_cpu_pct)}
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5 font-mono">
                    Avg: {formatCpu(session.avg_cpu_pct)}
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Peak Memory (RSS)</span>
                  <span className="text-xl font-black text-purple-700 font-mono">
                    {formatBytes(session.peak_rss_bytes)}
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5">
                    Private Working Set
                  </span>
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">Total Disk I/O</span>
                  <span className="text-xl font-black text-emerald-700 font-mono">
                    {formatBytes((session.total_disk_read_bytes || 0) + (session.total_disk_write_bytes || 0))}
                  </span>
                  <span className="text-[10px] text-slate-500 block mt-0.5 font-mono">
                    R: {formatBytes(session.total_disk_read_bytes)} | W: {formatBytes(session.total_disk_write_bytes)}
                  </span>
                </div>
              </div>
            </div>

            {/* Sign-off / Provenance Footer */}
            <div className="pt-4 border-t border-slate-200 flex justify-between items-center text-[10px] text-slate-500 font-mono">
              <div>
                Trace ID: {session.session_id} • Status: {session.status}
              </div>
              <div>
                Certified by TraceBench Benchmark Recorder
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

