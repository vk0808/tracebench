import React, { useState, useEffect } from 'react';
import { BenchmarkSession, ProcessInfo, TelemetrySample } from './types';
import {
  fetchActiveSession,
  fetchProcesses,
  fetchRecentHistory,
  fetchSessions,
  selectMonitoredProcess,
  setMonitoredTargets,
  startBenchmarkSession,
  stopBenchmarkSession,
  subscribeWebSocket,
} from './api';
import { LiveTelemetryView } from './components/LiveTelemetryView';
import { ProcessExplorerView } from './components/ProcessExplorerView';
import { ProcessDetailsView } from './components/ProcessDetailsView';
import { ComparativeStudioView } from './components/ComparativeStudioView';
import { SessionsHistoryView } from './components/SessionsHistoryView';
import { RecordSetupModal } from './components/RecordSetupModal';
import { BenchmarkPdfReportModal } from './components/BenchmarkPdfReportModal';
import { AboutView } from './components/AboutView';
import {
  Activity,
  Layers,
  GitCompare,
  History,
  ShieldCheck,
  Sun,
  Moon,
  Zap,
} from 'lucide-react';

export const App: React.FC = () => {
  // Theme State
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('tb_theme') as 'dark' | 'light') || 'dark';
  });

  useEffect(() => {
    localStorage.setItem('tb_theme', theme);
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.add('light');
      root.classList.remove('dark');
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Navigation State
  const [activeTab, setActiveTab] = useState<
    'telemetry' | 'explorer' | 'process_details' | 'compare' | 'history' | 'about'
  >(() => {
    const saved = localStorage.getItem('tb_active_tab');
    if (
      saved &&
      ['telemetry', 'explorer', 'process_details', 'compare', 'history', 'about'].includes(saved)
    ) {
      return saved as any;
    }
    return 'telemetry';
  });

  // Deep Process Inspector Page State
  const [detailsPid, setDetailsPid] = useState<number | null>(() => {
    const saved = localStorage.getItem('tb_details_pid');
    return saved !== null && !isNaN(Number(saved)) ? Number(saved) : null;
  });

  // Core Data State
  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [activeSession, setActiveSession] = useState<BenchmarkSession | null>(null);
  const [replaySession, setReplaySession] = useState<{
    session: BenchmarkSession;
    samples: TelemetrySample[];
  } | null>(null);
  const [sessions, setSessions] = useState<BenchmarkSession[]>([]);
  const [wsConnected, setWsConnected] = useState<boolean>(false);

  // Multi-PID Sample Cache (Stores last 3600 samples = 6 minutes of 100ms ticks per PID)
  const [samplesByPid, setSamplesByPid] = useState<Record<number, TelemetrySample[]>>({});

  // Target Selection State (Default PID 0 = Entire System, persisted in localStorage)
  const [selectedPid, setSelectedPid] = useState<number>(() => {
    const saved = localStorage.getItem('tb_selected_pid');
    return saved !== null && !isNaN(Number(saved)) ? Number(saved) : 0;
  });
  const [selectedName, setSelectedName] = useState<string>(() => {
    return localStorage.getItem('tb_selected_name') || 'Entire System (Operating System)';
  });

  // Persist Navigation and Target State
  useEffect(() => {
    localStorage.setItem('tb_active_tab', activeTab);
  }, [activeTab]);

  useEffect(() => {
    localStorage.setItem('tb_selected_pid', selectedPid.toString());
    localStorage.setItem('tb_selected_name', selectedName);
  }, [selectedPid, selectedName]);

  useEffect(() => {
    if (detailsPid !== null) {
      localStorage.setItem('tb_details_pid', detailsPid.toString());
    } else {
      localStorage.removeItem('tb_details_pid');
    }
  }, [detailsPid]);

  // Synchronize backend monitoring target whenever active tab, target, or details change
  useEffect(() => {
    let pidsToMonitor = [selectedPid];
    if (activeTab === 'compare') {
      try {
        const saved = localStorage.getItem('tb_compared_pids');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            pidsToMonitor = Array.from(new Set([...pidsToMonitor, ...parsed]));
          }
        }
      } catch {}
    }

    if (activeTab === 'process_details' && detailsPid !== null) {
      pidsToMonitor = Array.from(new Set([...pidsToMonitor, detailsPid]));
    }

    setMonitoredTargets(pidsToMonitor).catch(() => {});
  }, [activeTab, selectedPid, detailsPid]);

  // Modal States
  const [showRecordSetup, setShowRecordSetup] = useState<boolean>(false);
  const [recordTarget, setRecordTarget] = useState<{ pid: number; name: string } | null>(null);
  const [completedSession, setCompletedSession] = useState<BenchmarkSession | null>(null);
  const [completedSamples, setCompletedSamples] = useState<TelemetrySample[]>([]);
  const [showReportModal, setShowReportModal] = useState<boolean>(false);

  // Initial Load & Subscriptions
  useEffect(() => {
    // 0. Enforce official title and favicon
    document.title = 'TraceBench — Cross-Platform Process & Benchmark Profiler';
    const link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
    if (link) {
      link.href = '/favicon.svg';
    }

    // 0.1 Fetch recent telemetry history immediately (fills graphs on initial mount & page refresh!)
    let initialPids = [selectedPid];
    try {
      const saved = localStorage.getItem('tb_compared_pids');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          initialPids = Array.from(new Set([...initialPids, ...parsed]));
        }
      }
    } catch {}

    fetchRecentHistory(initialPids)
      .then((history) => {
        if (history && Object.keys(history).length > 0) {
          setSamplesByPid((prev) => {
            const next = { ...prev };
            for (const [pidStr, samples] of Object.entries(history)) {
              const pid = Number(pidStr);
              if (Array.isArray(samples) && samples.length > 0) {
                const current = prev[pid] || [];
                if (current.length === 0) {
                  next[pid] = samples;
                }
              }
            }
            return next;
          });
        }
      })
      .catch(() => {});

    // 1. Fetch processes
    fetchProcesses()
      .then((procs) => {
        setProcesses(procs);
      })
      .catch((err) => console.error('Failed to load processes:', err));

    // 3. Fetch active recording session if any
    fetchActiveSession()
      .then((res) => {
        if (res.is_active && res.session) {
          setActiveSession(res.session);
          setSelectedPid(res.target_pid ?? 0);
          setSelectedName(res.session.app_name);
        }
      })
      .catch((err) => console.error('Failed to load active session:', err));

    // 4. Load past benchmark sessions
    refreshSessions();

    // 5. Connect 100ms WebSocket stream with smooth non-blocking batching
    let pendingSamples: TelemetrySample[] = [];
    let flushTimer: any = null;

    const flushBatch = () => {
      flushTimer = null;
      if (pendingSamples.length === 0) return;
      const batch = pendingSamples;
      pendingSamples = [];

      setSamplesByPid((prev) => {
        const next = { ...prev };
        for (const s of batch) {
          const list = next[s.pid] || [];
          const updated = [...list, s];
          next[s.pid] = updated.length > 3600 ? updated.slice(updated.length - 3600) : updated;
        }
        return next;
      });
    };

    const unsubscribe = subscribeWebSocket(
      (sample) => {
        const enrichedSample: TelemetrySample = {
          ...sample,
          wall_clock_ms: Date.now(),
        };
        pendingSamples.push(enrichedSample);
        if (!flushTimer) {
          // 250ms UI batching (4 Hz visual cadence) keeps Chart.js & React CPU minimal while preserving every 100ms sample
          const delay = document.hidden ? 1000 : 250;
          flushTimer = setTimeout(flushBatch, delay);
        }
      },
      (updatedProcesses) => {
        setProcesses(updatedProcesses);
      },
      (connected) => {
        setWsConnected(connected);
      }
    );

    const handleVisibilityChange = () => {
      if (!document.hidden && pendingSamples.length > 0) {
        flushBatch();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (flushTimer) clearTimeout(flushTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      unsubscribe();
    };
  }, []);

  // Ensure monitored target is active in engine and continuous history is synced when switching back to telemetry
  useEffect(() => {
    if (activeTab === 'telemetry') {
      selectMonitoredProcess(selectedPid).catch(() => {});
      fetchRecentHistory([selectedPid])
        .then((history) => {
          if (history[selectedPid] && history[selectedPid].length > 0) {
            setSamplesByPid((prev) => {
              const existing = prev[selectedPid] || [];
              const map = new Map<number, TelemetrySample>();
              existing.forEach((s) => map.set(s.timestamp_ms, s));
              history[selectedPid].forEach((s) => map.set(s.timestamp_ms, s));
              const merged = Array.from(map.values()).sort((a, b) => a.timestamp_ms - b.timestamp_ms);
              const trimmed = merged.length > 3600 ? merged.slice(merged.length - 3600) : merged;
              return { ...prev, [selectedPid]: trimmed };
            });
          }
        })
        .catch(() => {});
    }
  }, [activeTab, selectedPid]);

  const refreshSessions = () => {
    fetchSessions()
      .then(setSessions)
      .catch((err) => console.error('Failed to refresh sessions:', err));
  };

  const handleSelectTargetPid = async (pid: number) => {
    if (replaySession) {
      setReplaySession(null);
    }
    setSelectedPid(pid);
    if (pid === 0) {
      setSelectedName('Entire System (Operating System)');
    } else {
      const p = processes.find((proc) => proc.pid === pid);
      setSelectedName(p ? p.name : `Process #${pid}`);
    }
    await selectMonitoredProcess(pid);
  };

  const handleOpenProcessDetails = (pid: number) => {
    setDetailsPid(pid);
    setActiveTab('process_details');
  };

  const handleRequestStartRecord = (pid?: number, name?: string) => {
    const targetP = pid !== undefined ? pid : selectedPid;
    let targetN = name;
    if (!targetN) {
      if (targetP === 0) {
        targetN = 'Entire System';
      } else {
        const p = processes.find((proc) => proc.pid === targetP);
        targetN = p ? p.name : `PID_${targetP}`;
      }
    }
    setRecordTarget({ pid: targetP, name: targetN });
    setShowRecordSetup(true);
  };

  const handleConfirmStartRecord = async (config: {
    pid: number;
    session_name: string;
    variant_tag: string;
    version_string: string;
    description: string;
    test_purpose: string;
    test_conditions: string;
    user_metadata: Record<string, string>;
  }) => {
    setShowRecordSetup(false);
    try {
      setSamplesByPid((prev) => ({ ...prev, [config.pid]: [] }));
      const session = await startBenchmarkSession(config);
      setActiveSession(session);
      setSelectedPid(config.pid);
      setSelectedName(session.app_name);
      setActiveTab('telemetry');
    } catch (err: any) {
      alert(`Failed to start benchmark session: ${err.message}`);
    }
  };

  const handleStopRecord = async () => {
    try {
      const finished = await stopBenchmarkSession();
      setActiveSession(null);
      refreshSessions();
      setCompletedSession(finished);
      setCompletedSamples(samplesByPid[selectedPid] || []);
      setShowReportModal(true);
    } catch (err: any) {
      alert(`Failed to stop session: ${err.message}`);
    }
  };

  const handleLoadSessionToViewer = (
    session: BenchmarkSession,
    samples: TelemetrySample[]
  ) => {
    setReplaySession({ session, samples });
    const pid = samples.length > 0 ? samples[0].pid : 0;
    setSelectedName(session.app_name);
    setSelectedPid(pid);
    setActiveTab('telemetry');
  };

  const handleExitReplay = () => {
    setReplaySession(null);
  };

  const isDark = theme === 'dark';
  const liveTargetSamples = samplesByPid[selectedPid] || [];

  return (
    <div className="min-h-screen flex flex-col font-sans bg-slate-50 dark:bg-[#060911] text-slate-900 dark:text-slate-100 transition-colors duration-150">
      {/* Clean Header Bar: Removed 100ms pill and Rust core pill from dashboard as requested */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#090d16]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-xs">
            <Zap size={18} fill="currentColor" />
          </div>
          <div>
            <h1 className="font-bold text-base tracking-tight text-slate-900 dark:text-white font-mono leading-none">
              TraceBench
            </h1>
          </div>
        </div>

        {/* Cohesive Segmented Tabs Navigation */}
        <nav
          role="tablist"
          aria-label="Primary Navigation"
          className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900/90 p-1 rounded-xl border border-slate-200 dark:border-slate-800/80 text-xs font-semibold overflow-x-auto max-w-full"
        >
          <button
            role="tab"
            aria-selected={activeTab === 'telemetry'}
            onClick={() => setActiveTab('telemetry')}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition cursor-pointer select-none whitespace-nowrap ${
              activeTab === 'telemetry'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Activity size={14} aria-hidden="true" />
            Live Telemetry
          </button>

          <button
            role="tab"
            aria-selected={activeTab === 'explorer' || activeTab === 'process_details'}
            onClick={() => setActiveTab('explorer')}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition cursor-pointer select-none whitespace-nowrap ${
              activeTab === 'explorer' || activeTab === 'process_details'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers size={14} aria-hidden="true" />
            Process Explorer
            <span className="text-[11px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-1.5 py-0.2 rounded font-mono tabular-nums">
              {processes.length}
            </span>
          </button>

          <button
            role="tab"
            aria-selected={activeTab === 'compare'}
            onClick={() => setActiveTab('compare')}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition cursor-pointer select-none whitespace-nowrap ${
              activeTab === 'compare'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <GitCompare size={14} aria-hidden="true" />
            Comparative Studio
          </button>

          <button
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition cursor-pointer select-none whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <History size={14} aria-hidden="true" />
            Benchmark Traces
            <span className="text-[11px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 px-1.5 py-0.2 rounded font-mono tabular-nums">
              {sessions.length}
            </span>
          </button>

          <button
            role="tab"
            aria-selected={activeTab === 'about'}
            onClick={() => setActiveTab('about')}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition cursor-pointer select-none whitespace-nowrap ${
              activeTab === 'about'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ShieldCheck size={14} aria-hidden="true" />
            About
          </button>
        </nav>

        {/* Right Status & Utility Bar */}
        <div className="flex items-center gap-2.5">
          {/* Active Recording Pill */}
          {activeSession && (
            <div className="flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 px-2.5 py-1 rounded-lg text-xs text-rose-700 dark:text-rose-300 font-mono font-bold animate-pulse">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              <span>RECORDING (WAL)</span>
            </div>
          )}

          {/* Theme Toggle Button */}
          <button
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            {isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          </button>
        </div>
      </header>

      {/* Main Fluid Widescreen Content Area - Preserved views ensure zero chart freezing when switching tabs */}
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-5">
        <div style={{ display: activeTab === 'telemetry' ? 'block' : 'none' }}>
          <LiveTelemetryView
            activeSession={activeSession}
            replaySession={replaySession}
            onExitReplay={handleExitReplay}
            samples={replaySession ? replaySession.samples : liveTargetSamples}
            processes={processes}
            selectedPid={selectedPid}
            onSelectTargetPid={handleSelectTargetPid}
            onRequestStartRecord={() => handleRequestStartRecord(selectedPid, selectedName)}
            onStopRecording={handleStopRecord}
            onInspectProcess={handleOpenProcessDetails}
            isDarkTheme={isDark}
            isActive={activeTab === 'telemetry'}
          />
        </div>

        <div style={{ display: activeTab === 'explorer' ? 'block' : 'none' }}>
          <ProcessExplorerView
            processes={processes}
            onSelectProcessForInspect={handleOpenProcessDetails}
            onRequestRecordProcess={(proc) => handleRequestStartRecord(proc.pid, proc.name)}
            onLiveStreamProcess={(pid) => {
              handleSelectTargetPid(pid);
              setActiveTab('telemetry');
            }}
            onRefresh={() => fetchProcesses().then(setProcesses)}
          />
        </div>

        <div style={{ display: activeTab === 'process_details' ? 'block' : 'none' }}>
          {detailsPid !== null ? (
            <ProcessDetailsView
              pid={detailsPid}
              onBack={() => {
                setDetailsPid(null);
                localStorage.removeItem('tb_details_pid');
                setActiveTab('explorer');
              }}
              onStreamLive={(pid) => {
                handleSelectTargetPid(pid);
                setActiveTab('telemetry');
              }}
              onRequestRecord={(pid, name) => handleRequestStartRecord(pid, name)}
              isDarkTheme={isDark}
            />
          ) : (
            <div className="bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 shadow-xs max-w-xl mx-auto my-12 text-center space-y-4">
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                No Process Selected for Inspection
              </h2>
              <p className="text-xs text-slate-500">
                Select an active process from the Process Explorer to inspect its hierarchy and environment.
              </p>
              <button
                onClick={() => setActiveTab('explorer')}
                className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-4 py-2 rounded-xl transition cursor-pointer shadow-xs"
              >
                Go to Process Explorer
              </button>
            </div>
          )}
        </div>

        <div style={{ display: activeTab === 'compare' ? 'block' : 'none' }}>
          <ComparativeStudioView
            processes={processes}
            samplesByPid={samplesByPid}
            isDarkTheme={isDark}
          />
        </div>

        <div style={{ display: activeTab === 'history' ? 'block' : 'none' }}>
          <SessionsHistoryView
            sessions={sessions}
            onLoadSessionToViewer={handleLoadSessionToViewer}
            onRefreshSessions={refreshSessions}
            onCompareSessions={() => {
              setActiveTab('compare');
            }}
            onOpenPdfReport={(s, sSamples) => {
              setCompletedSession(s);
              setCompletedSamples(sSamples);
              setShowReportModal(true);
            }}
          />
        </div>

        <div style={{ display: activeTab === 'about' ? 'block' : 'none' }}>
          <AboutView />
        </div>
      </main>

      {/* Pre-Recording Session Setup Modal */}
      {showRecordSetup && recordTarget && (
        <RecordSetupModal
          targetName={recordTarget.name}
          targetPid={recordTarget.pid}
          onClose={() => setShowRecordSetup(false)}
          onConfirm={handleConfirmStartRecord}
        />
      )}

      {/* Post-Benchmark PDF Certificate & Export Modal */}
      {showReportModal && completedSession && (
        <BenchmarkPdfReportModal
          session={completedSession}
          samples={completedSamples}
          onClose={() => setShowReportModal(false)}
        />
      )}
    </div>
  );
};

export default App;
