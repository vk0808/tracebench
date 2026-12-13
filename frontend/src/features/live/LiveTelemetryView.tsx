import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Download, Info, Maximize2, Minimize2, Pause, Play, Square, X } from 'lucide-react';
import type { BenchmarkSession, ProcessInfo, TelemetrySample } from '../../types';
import { addSessionAnnotation } from '../../api';
import { AppIcon } from '../../components/AppIcon';
import { TraceChart } from '../../components/TraceChart';
import { TargetPicker } from './TargetPicker';
import { buildResources, sampleTime, type History, type Resource, type Stat } from './resources';
import { useSystemDetails } from './useSystemDetails';
import { useProcessFacts } from './useProcessFacts';
import { exportLive } from './exporting';

interface LiveTelemetryViewProps {
  activeSession: BenchmarkSession | null;
  replaySession?: { session: BenchmarkSession; samples: TelemetrySample[] } | null;
  onExitReplay?: () => void;
  samples: TelemetrySample[];
  processes: ProcessInfo[];
  selectedPid: number;
  onSelectTargetPid: (pid: number) => void;
  onRequestStartRecord: () => void;
  onStopRecording: () => void;
  onInspectProcess?: (pid: number) => void;
  isActive?: boolean;
}

const WINDOWS = [
  { label: '10 s', ms: 10_000 },
  { label: '30 s', ms: 30_000 },
  { label: '60 s', ms: 60_000 },
  { label: '5 min', ms: 300_000 },
  { label: '10 min', ms: 600_000 },
  { label: '30 min', ms: 1_800_000 },
  { label: 'All', ms: 0 },
];

/** What the charts show: the window length (0 = everything) and its right edge (null = follow live). */
interface View {
  span: number;
  end: number | null;
}

const BUTTON = 'flex items-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-semibold cursor-pointer disabled:cursor-default disabled:opacity-50';
const QUIET = `${BUTTON} border border-slate-200 bg-white hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800`;
const PANEL = 'rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';

const RailItem: React.FC<{ r: Resource; selected: boolean; windowMs: number; end?: number; onSelect: () => void }> = ({ r, selected, windowMs, end, onSelect }) => (
  <button
    role="tab"
    aria-selected={selected}
    onClick={onSelect}
    className={`flex w-60 shrink-0 items-center gap-3 rounded-xl border p-2.5 text-left cursor-pointer lg:w-full ${
      selected ? 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900' : 'border-transparent hover:bg-white dark:hover:bg-slate-900'
    }`}
  >
    <span className="h-11 w-16 shrink-0 border" style={{ borderColor: `${r.color}80` }}>
      <TraceChart bare className="h-full w-full" series={r.series.slice(0, 1)} times={r.times} windowMs={windowMs} end={end} max={r.max} format={r.format} />
    </span>
    <span className="min-w-0">
      <span className="block truncate text-[13px] font-semibold">{r.name}</span>
      <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{r.detail}</span>
    </span>
  </button>
);

interface DetailProps {
  r: Resource;
  windowMs: number;
  end?: number;
  onPan: (deltaMs: number) => void;
  onZoom: (factor: number, anchor: number) => void;
}

const Detail: React.FC<DetailProps> = ({ r, windowMs, end, onPan, onZoom }) => {
  const [maximized, setMaximized] = useState(false);
  const labels = useMemo(() => r.times.map((t) => new Date(t).toLocaleString([], { hour12: false })), [r.times]);
  const last = end ?? r.times[r.times.length - 1] ?? 0;
  const inView = r.series[0].values.filter((v, i): v is number => v !== null && r.times[i] >= last - windowMs && r.times[i] <= last);

  // the range of the first line in the visible window
  const of = r.series.length > 1 ? ` ${r.series[0].label.toLowerCase()}` : '';
  const range: Stat[] = inView.length
    ? [
        [`Lowest${of} in view`, r.format(Math.min(...inView))],
        [`Average${of} in view`, r.format(inView.reduce((a, b) => a + b, 0) / inView.length)],
        [`Peak${of} in view`, r.format(Math.max(...inView))],
      ]
    : [];

  useEffect(() => {
    if (!maximized) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMaximized(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [maximized]);

  return (
    <section className={`${PANEL} p-4 sm:p-6 ${maximized ? 'fixed inset-2 z-50 overflow-y-auto' : ''}`} aria-live="off">
      <header className="flex flex-wrap items-baseline gap-x-4">
        <h2 className="readout text-3xl font-semibold">{r.name}</h2>
        {r.device && <p className="ml-auto truncate text-sm text-slate-600 dark:text-slate-300">{r.device}</p>}
        <button
          onClick={() => setMaximized((m) => !m)}
          aria-label={maximized ? 'Restore chart' : 'Maximize chart'}
          title={maximized ? 'Restore (Esc)' : 'Maximize'}
          className={`self-center rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer ${r.device ? '' : 'ml-auto'}`}
        >
          {maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
      </header>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>{r.axis}</span>
        {r.series.length > 1 && (
          <span className="flex gap-3">
            {r.series.map((s) => (
              <span key={s.label} className="flex items-center gap-1.5">
                <span className="h-0.5 w-3" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </span>
        )}
      </div>
      <TraceChart
        className={maximized ? 'h-[62vh]' : 'h-[clamp(200px,36vh,460px)]'}
        series={r.series}
        times={r.times}
        windowMs={windowMs}
        end={end}
        onPan={onPan}
        onZoom={onZoom}
        labels={labels}
        max={r.max}
        format={r.format}
        ariaLabel={`${r.name} ${r.axis}, currently ${r.value}`}
      />
      <div className="mt-5 grid gap-x-8 gap-y-5 xl:grid-cols-[3fr_2fr]">
        <dl className="grid grid-cols-2 content-start gap-x-6 gap-y-4 sm:grid-cols-3">
          {[...r.stats, ...range].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
              <dd className="readout truncate text-2xl" title={value}>{value}</dd>
            </div>
          ))}
        </dl>
        {r.specs.length > 0 && (
          <dl className="content-start text-[13px]">
            {r.specs.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 border-b border-slate-100 py-1 dark:border-slate-800">
                <dt className="shrink-0 text-slate-500 dark:text-slate-400">{label}</dt>
                <dd className="min-w-0 truncate text-right" title={value}>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {r.note && (
        <p className="mt-5 flex gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Info size={14} className="shrink-0" />
          {r.note}
        </p>
      )}
    </section>
  );
};

const LiveTelemetryViewComponent: React.FC<LiveTelemetryViewProps> = ({
  activeSession, replaySession, onExitReplay, samples, processes, selectedPid,
  onSelectTargetPid, onRequestStartRecord, onStopRecording, onInspectProcess, isActive = true,
}) => {
  const [showPicker, setShowPicker] = useState(false);
  const [selectedKey, setSelectedKey] = useState(() => localStorage.getItem('tb_resource') || 'cpu');
  const [liveView, setLiveView] = useState<View>({ span: 60_000, end: null });
  const [replayView, setReplayView] = useState<{ id: string; view: View }>({ id: '', view: { span: 0, end: null } });
  const [frozen, setFrozen] = useState<{ pid: number; samples: TelemetrySample[]; history: History } | null>(null);
  const [marker, setMarker] = useState('');

  const system = selectedPid === 0;
  const live = useSystemDetails(isActive && !replaySession);
  const facts = useProcessFacts(selectedPid, isActive && !replaySession);
  const paused = !replaySession && frozen !== null && frozen.pid === selectedPid ? frozen : null;
  const replayStart = replaySession ? new Date(replaySession.session.start_time_iso).getTime() : 0;
  const shown = useMemo(
    // saved samples carry time since the recording began; put them back on the clock
    () => (replaySession ? samples.map((s) => ({ ...s, wall_clock_ms: replayStart + s.timestamp_ms })) : paused?.samples ?? samples),
    [replaySession, samples, replayStart, paused],
  );
  const history = paused?.history ?? live.history;

  const resources = useMemo(
    () => buildResources({ samples: shown, pid: selectedPid, details: replaySession ? null : live.details, history, facts }),
    [shown, selectedPid, live.details, history, replaySession, facts],
  );
  const selected = resources.find((r) => r.key === selectedKey) ?? resources.find((r) => r.key.startsWith(`${selectedKey.split(':')[0]}`)) ?? resources[0];

  // time range covered by the data
  const first = shown.length ? sampleTime(shown[0]) : 0;
  const newest = shown.length ? sampleTime(shown[shown.length - 1]) : 0;
  const total = Math.max(newest - first, 1000);
  const replayId = replaySession?.session.session_id ?? '';
  const view = replaySession ? (replayView.id === replayId ? replayView.view : { span: 0, end: null }) : liveView;
  const setView = (next: View) => (replaySession ? setReplayView({ id: replayId, view: next }) : setLiveView(next));
  const span = view.span === 0 ? total : view.span;
  const end = view.end === null ? undefined : Math.min(Math.max(view.end, first + Math.min(span, total)), newest);

  // scrolling to the newest edge resumes following
  const moveTo = (target: number, length = view.span) => {
    const width = length === 0 ? total : length;
    setView({ span: length, end: target >= newest ? null : Math.max(target, first + Math.min(width, total)) });
  };
  const pan = (delta: number) => moveTo((end ?? newest) + delta);
  const zoom = (factor: number, anchor: number) => {
    const next = Math.min(Math.max(span * factor, 5000), Math.max(total, 10_000));
    const right = anchor + ((end ?? newest) - anchor) * (next / span);
    moveTo(right, Math.round(next));
  };

  const select = (key: string) => {
    setSelectedKey(key);
    localStorage.setItem('tb_resource', key);
  };
  const closePicker = useCallback(() => setShowPicker(false), []);

  const targetName = replaySession?.session.app_name
    ?? activeSession?.app_name
    ?? (system ? 'Entire System' : processes.find((p) => p.pid === selectedPid)?.name ?? `Process ${selectedPid}`);
  const locked = activeSession !== null || !!replaySession;

  const quick = useMemo(() => {
    const seen = new Set<string>();
    return [...processes]
      .filter((p) => p.pid > 0 && (p.is_foreground || p.cpu_usage > 0.5))
      .sort((a, b) => Number(b.is_foreground) - Number(a.is_foreground) || b.cpu_usage - a.cpu_usage)
      .filter((p) => !seen.has(p.name) && !!seen.add(p.name))
      .slice(0, 3);
  }, [processes]);

  const addMarker = async () => {
    const last = samples[samples.length - 1];
    if (!activeSession || !marker.trim() || !last) return;
    try {
      await addSessionAnnotation(activeSession.session_id, { timestamp_ms: last.timestamp_ms, label: marker.trim() });
      setMarker('');
    } catch (err) {
      console.error('Failed to add marker:', err);
    }
  };

  return (
    <div className="w-full space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setShowPicker(true)} disabled={locked} className={`${QUIET} max-w-full`} title="Choose what to monitor">
          <AppIcon name={targetName} pid={selectedPid} size={18} />
          <span className="truncate">{targetName}</span>
          {!system && <span className="font-normal text-slate-500">PID {selectedPid}</span>}
          <ChevronDown size={14} />
        </button>
        {!locked && (
          <div className="hidden items-center gap-1 md:flex">
            {[{ pid: 0, name: 'Entire System' }, ...quick].map((p) => (
              <button
                key={p.pid}
                onClick={() => onSelectTargetPid(p.pid)}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs cursor-pointer ${
                  selectedPid === p.pid ? 'bg-slate-200 font-semibold dark:bg-slate-800' : 'text-slate-600 hover:bg-slate-200/60 dark:text-slate-400 dark:hover:bg-slate-800/60'
                }`}
              >
                <AppIcon name={p.name} pid={p.pid} size={14} />
                <span className="max-w-28 truncate">{p.name}</span>
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          {!system && onInspectProcess && !replaySession && (
            <button onClick={() => onInspectProcess(selectedPid)} className={QUIET}>Inspect process</button>
          )}
          {replaySession ? (
            <button onClick={onExitReplay} className={QUIET}>
              <X size={14} /> Exit replay
            </button>
          ) : activeSession ? (
            <button onClick={onStopRecording} className={`${BUTTON} bg-rose-600 text-white hover:bg-rose-700`}>
              <Square size={13} fill="currentColor" /> Stop recording
            </button>
          ) : (
            <button onClick={onRequestStartRecord} className={`${BUTTON} bg-blue-600 text-white hover:bg-blue-700`}>
              <Play size={13} fill="currentColor" /> Record benchmark
            </button>
          )}
        </div>
      </div>

      {replaySession && (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[13px]">
          Replaying <strong>{replaySession.session.session_name}</strong> ({replaySession.session.variant_tag}, v{replaySession.session.version_string}),
          recorded {new Date(replaySession.session.start_time_iso).toLocaleString()}, {samples.length.toLocaleString('en-US')} samples.
        </p>
      )}

      {activeSession && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addMarker();
          }}
        >
          <input
            value={marker}
            onChange={(e) => setMarker(e.target.value)}
            placeholder="Mark a moment in this recording, e.g. warm-up finished"
            aria-label="Recording marker"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] dark:border-slate-700 dark:bg-slate-900"
          />
          <button type="submit" className={QUIET}>Add marker</button>
        </form>
      )}

      <div className="grid gap-3 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div role="tablist" aria-label="Resources" className="flex min-w-0 gap-1 overflow-x-auto lg:max-h-[calc(100vh-11rem)] lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto">
          {resources.map((r) => (
            <RailItem key={r.key} r={r} selected={r.key === selected.key} windowMs={span} end={end} onSelect={() => select(r.key)} />
          ))}
        </div>

        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-end gap-1 text-xs">
            {WINDOWS.map((w) => (
              <button
                key={w.label}
                onClick={() => setView({ span: w.ms, end: view.end })}
                aria-pressed={view.span === w.ms}
                className={`rounded-lg px-2.5 py-1 cursor-pointer ${view.span === w.ms ? 'bg-slate-200 font-semibold dark:bg-slate-800' : 'text-slate-500'}`}
              >
                {w.label}
              </button>
            ))}
            {!replaySession && (
              <button
                onClick={() => setFrozen(paused ? null : { pid: selectedPid, samples, history: live.history })}
                className="ml-2 flex items-center gap-1.5 rounded-lg px-2.5 py-1 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                {paused ? <Play size={12} /> : <Pause size={12} />}
                {paused ? 'Resume' : 'Pause'}
              </button>
            )}
            {(['csv', 'json'] as const).map((format) => (
              <button
                key={format}
                onClick={() => exportLive(format, targetName, shown)}
                disabled={shown.length === 0}
                title={`Export everything held for ${targetName} as ${format.toUpperCase()}`}
                className="flex items-center gap-1 rounded-lg px-2 py-1 cursor-pointer hover:bg-slate-200 disabled:opacity-40 dark:hover:bg-slate-800"
              >
                <Download size={12} /> {format.toUpperCase()}
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className={`${PANEL} p-10 text-center text-sm text-slate-500`}>Waiting for the first samples from the TraceBench backend…</p>
          ) : (
            <>
              <Detail key={selected.key} r={selected} windowMs={span} end={end} onPan={pan} onZoom={zoom} />
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <button onClick={() => pan(-span / 2)} aria-label="Scroll back" className="rounded-lg p-1 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer">
                  <ChevronLeft size={15} />
                </button>
                <span className="w-16 shrink-0">{new Date(first).toLocaleTimeString([], { hour12: false })}</span>
                <input
                  type="range"
                  aria-label="Scroll through history"
                  min={first + Math.min(span, total)}
                  max={newest}
                  step={500}
                  value={end ?? newest}
                  disabled={span >= total}
                  onChange={(e) => moveTo(Number(e.target.value))}
                  className="min-w-0 flex-1 accent-blue-600 disabled:opacity-40"
                />
                <span className="w-16 shrink-0 text-right">{new Date(newest).toLocaleTimeString([], { hour12: false })}</span>
                <button onClick={() => pan(span / 2)} aria-label="Scroll forward" className="rounded-lg p-1 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer">
                  <ChevronRight size={15} />
                </button>
                {view.end !== null && (
                  <button onClick={() => setView({ span: view.span, end: null })} className={QUIET}>
                    {replaySession ? 'End' : 'Back to live'}
                  </button>
                )}
              </div>
              <p className="text-right text-[11px] text-slate-500">Drag the chart or use the slider to look back. Ctrl + scroll zooms.</p>
            </>
          )}
          {system && live.details && live.details.serial_ports.length > 0 && (
            <p className="text-right text-xs text-slate-500">Serial ports: {live.details.serial_ports.join(', ')}</p>
          )}
        </div>
      </div>

      {showPicker && <TargetPicker processes={processes} selectedPid={selectedPid} onSelect={onSelectTargetPid} onClose={closePicker} />}
    </div>
  );
};

// Hidden views skip re-rendering on every sample batch
export const LiveTelemetryView = React.memo(LiveTelemetryViewComponent, (prev, next) => !prev.isActive && !next.isActive);
