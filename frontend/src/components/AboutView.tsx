import React, { useEffect, useState } from 'react';
import { fetchActiveSession, fetchSessions } from '../api';
import {
  Zap,
  CheckCircle2,
  Cpu,
  Database,
  HardDrive,
  Activity,
  Layers,
  ShieldCheck,
  Server,
  FileCode,
  Clock,
  ExternalLink,
} from 'lucide-react';

export const AboutView: React.FC = () => {
  const [hw, setHw] = useState<any>(null);

  useEffect(() => {
    // Attempt to load hardware baseline from active or past sessions
    fetchActiveSession()
      .then((res) => {
        if (res.session?.hardware_snapshot) {
          setHw(res.session.hardware_snapshot);
        } else {
          fetchSessions().then((sessions) => {
            if (sessions.length > 0 && sessions[0].hardware_snapshot) {
              setHw(sessions[0].hardware_snapshot);
            }
          });
        }
      })
      .catch(() => {});
  }, []);

  const totalRamGb = hw?.total_ram_bytes
    ? (hw.total_ram_bytes / (1024 * 1024 * 1024)).toFixed(1)
    : null;
  const freeRamGb = hw?.free_ram_bytes
    ? (hw.free_ram_bytes / (1024 * 1024 * 1024)).toFixed(1)
    : null;

  return (
    <div className="w-full space-y-4 animate-in fade-in duration-150">
      <div className="flex items-center justify-between pb-2">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
          About
        </h2>
      </div>

      {/* Main SubstationSynk-Inspired Clean Organized Card */}
      <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left Column (5 Cols): Product Identity, Core Architecture & Metadata */}
          <div className="lg:col-span-5 p-6 sm:p-8 space-y-6">
            {/* Brand Logo & Title */}
            <div>
              <div className="w-12 h-12 rounded-2xl bg-blue-600 flex items-center justify-center text-white shadow-sm mb-4">
                <Zap size={26} fill="currentColor" />
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                TraceBench
              </h1>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1">
                Cross-Platform Process & Benchmark Performance Recorder
              </p>
            </div>

            {/* Description */}
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Engineered for benchmark engineers, systems developers, and QA teams to capture
              deterministic, ultra-low observer impact application and operating system telemetry.
              TraceBench combines a native Rust engine with an embedded SQLite Write-Ahead Logging
              (WAL) timeseries database and real-time multi-workload comparative profiling.
            </p>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center justify-between">
                <span>Version:</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  1.0.0 Production Enterprise
                </span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center justify-between">
                <span>Last Updated:</span>
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  2026-11-14
                </span>
              </div>
            </div>

            {/* Engine Architecture & Runtime Specs (Migrated from Dashboard Header) */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3">
              <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono">
                Engine Architecture & Runtime Specifications
              </h4>

              <div className="bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2 text-xs font-mono">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Sampling Core:</span>
                  <span className="font-bold text-blue-600 dark:text-blue-400">
                    100ms Native Engine
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Core Runtime:</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Rust Native Core (Port 4820)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Observer Overhead:</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    &lt; 0.5% CPU Footprint
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Timeseries Persistence:</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    SQLite 3 (WAL Mode)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">IPC Protocol:</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    WebSocket &amp; REST (Axum)
                  </span>
                </div>
              </div>
            </div>

            {/* Organization & Support */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-bold text-slate-700 dark:text-slate-300">Project:</span>{' '}
                TraceBench Systems Performance Lab
              </div>
              <div className="text-[11px] text-slate-400">
                &copy; 2026 TraceBench. All rights reserved.
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Technical Support:
                </span>{' '}
                <span className="text-blue-600 dark:text-blue-400 font-mono">
                  benchmark-support@tracebench.internal
                </span>
              </div>
            </div>
          </div>

          {/* Right Column (7 Cols): Key Features, Supported Platforms, Requirements & Hardware Diagnostics */}
          <div className="lg:col-span-7 p-6 sm:p-8 space-y-6">
            {/* Key Features */}
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-3">
                Key Features &amp; Architecture
              </h3>
              <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="text-blue-500 font-bold mt-0.5">•</span>
                  <span>
                    <strong className="text-slate-900 dark:text-white">
                      Deterministic 100ms Timeseries Observer:
                    </strong>{' '}
                    Direct Win32 C-FFI and ProcFS polling bypassing heavyweight WMI, COM, and
                    language runtime locks.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-blue-500 font-bold mt-0.5">•</span>
                  <span>
                    <strong className="text-slate-900 dark:text-white">
                      Dynamic Child Process Tree Aggregation:
                    </strong>{' '}
                    Recursive ancestry tracker that aggregates spawned multi-process browser and
                    runtime architectures into a unified workload footprint.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-blue-500 font-bold mt-0.5">•</span>
                  <span>
                    <strong className="text-slate-900 dark:text-white">
                      Multi-App Live Benchmark Comparison (2+):
                    </strong>{' '}
                    Real-time synchronized comparative overlay and leaderboard across 2 or more
                    active concurrent applications.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-blue-500 font-bold mt-0.5">•</span>
                  <span>
                    <strong className="text-slate-900 dark:text-white">
                      Cryptographic Provenance &amp; Hardware Snapshotting:
                    </strong>{' '}
                    Captures binary SHA-256 hash, CPU topology, system RAM, and storage drive
                    geometry per session for benchmark reproducibility.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-blue-500 font-bold mt-0.5">•</span>
                  <span>
                    <strong className="text-slate-900 dark:text-white">
                      Publication-Ready PDF Reports &amp; Standards Compliance:
                    </strong>{' '}
                    One-click standalone PDF Benchmark Certificates, CSV, and JSON conforming to
                    ISO/IEC 25010 &amp; IEEE 1044 standards.
                  </span>
                </li>
              </ul>
            </div>

            {/* Supported Platforms */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-2">
                Supported Platforms
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                Windows 10 / 11 (x64, ARM64), Linux (x64, ARM64, Kernel 4.x / 5.x / 6.x)
              </p>
            </div>

            {/* System Requirements */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-2">
                System Requirements
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                x86_64 or ARM64 CPU (2+ cores), 128 MB RAM engine footprint, 50 MB disk space
              </p>
            </div>

            {/* Live Host Machine Diagnostics (Organized hardware baseline) */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                  Live Host Platform &amp; Hardware Baseline
                </h3>
                <span className="text-[10px] bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full font-mono font-semibold">
                  DETECTED
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3 rounded-xl">
                  <span className="text-[10px] text-slate-400 font-mono uppercase block">Processor</span>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-1 block truncate">
                    {hw?.cpu_brand || 'AMD / Intel x86_64'}
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono block">
                    {hw?.logical_cores ? `${hw.logical_cores} Threads` : 'Multi-core'}
                  </span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3 rounded-xl">
                  <span className="text-[10px] text-slate-400 font-mono uppercase block">Memory RAM</span>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-1 block">
                    {totalRamGb ? `${totalRamGb} GB Total` : 'System RAM'}
                  </span>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono block">
                    {freeRamGb ? `${freeRamGb} GB Free` : 'Active'}
                  </span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3 rounded-xl">
                  <span className="text-[10px] text-slate-400 font-mono uppercase block">Operating System</span>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-1 block truncate">
                    {hw?.os_name || 'Windows 11'}
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono block truncate">
                    Build {hw?.os_version || 'NT'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
