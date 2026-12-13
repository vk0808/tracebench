import React, { useEffect, useState } from 'react';
import { fetchCrashWatch, fetchMemorySnapshot, getDumpDownloadUrl, startCrashWatch, stopCrashWatch } from '../../api';
import type { CrashWatch, MemorySnapshot, StackFrame } from '../../types';
import { formatBytes } from '../../utils/formatters';

const PANEL = 'rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900';
const BUTTON = 'rounded-lg border border-slate-200 px-3 py-1.5 text-[13px] font-semibold cursor-pointer hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800';

const frameText = (f: StackFrame) => `${f.module}${f.symbol ? `!${f.symbol}` : f.module_offset}`;

const CrashCapture: React.FC<{ pid: number }> = ({ pid }) => {
  const [watch, setWatch] = useState<CrashWatch | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setWatch(null);
    setError('');
    let cancelled = false;
    const load = () => fetchCrashWatch(pid).then((w) => !cancelled && setWatch(w)).catch(() => {});
    load();
    const timer = setInterval(load, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pid]);

  const run = async (action: () => Promise<CrashWatch | null>) => {
    setError('');
    try {
      setWatch(await action());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const report = watch?.report;
  const watching = watch?.state === 'watching';

  return (
    <section className={PANEL}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Crash capture</h3>
        {watching ? (
          <button className={BUTTON} onClick={() => run(() => stopCrashWatch(pid))}>Stop watching</button>
        ) : (
          <button className={BUTTON} onClick={() => run(() => startCrashWatch(pid))}>Watch for a crash</button>
        )}
      </div>
      <p className="mt-2 text-[13px] text-slate-600 dark:text-slate-300">
        {watch?.message ??
          'Attaches to the process as a debugger and writes a dump with the exception, location and call stack if it crashes. A debugger can change how some programs behave.'}
      </p>
      {error && <p className="mt-2 text-[13px] text-rose-600 dark:text-rose-400">{error}</p>}
      {report && (
        <div className="mt-3 space-y-3 text-[13px]">
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-slate-500">What</dt>
              <dd className="font-semibold">{report.exception_name} ({report.exception_code})</dd>
              {report.detail && <dd>{report.detail}</dd>}
            </div>
            <div>
              <dt className="text-xs text-slate-500">Where</dt>
              <dd className="font-mono break-all">{frameText(report.location)}</dd>
              <dd className="text-slate-500">thread {report.thread_id}, {new Date(report.time_iso).toLocaleTimeString()}</dd>
            </div>
          </dl>
          <div>
            <div className="text-xs text-slate-500">How it got there (most recent call first)</div>
            <ol className="mt-1 max-h-64 overflow-auto font-mono text-xs">
              {report.stack.map((f, i) => (
                <li key={`${f.address}-${i}`} className="flex gap-3 border-b border-slate-100 py-0.5 dark:border-slate-800">
                  <span className="w-6 shrink-0 text-right text-slate-500">{i}</span>
                  <span className="min-w-0 break-all">{frameText(f)}</span>
                </li>
              ))}
              {report.stack.length === 0 && <li className="text-slate-500">The stack could not be walked.</li>}
            </ol>
            <p className="mt-1 text-xs text-slate-500">
              Function names come from exported symbols and any local PDB files. Open the dump in WinDbg with your symbols for source lines.
            </p>
          </div>
          {report.dump_file && (
            <p>
              <a className="font-semibold text-blue-600 dark:text-blue-400" href={getDumpDownloadUrl(report.dump_file)}>Download dump</a>
              <span className="ml-2 font-mono text-xs text-slate-500 break-all">{report.dump_path}</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
};

const COLUMNS: { key: keyof MemorySnapshot; label: string; bytes?: boolean; alarm: number }[] = [
  { key: 'private_bytes', label: 'Private bytes', bytes: true, alarm: 20 * 1024 * 1024 },
  { key: 'private_committed_bytes', label: 'Heap and private', bytes: true, alarm: 20 * 1024 * 1024 },
  { key: 'handles', label: 'Handles', alarm: 100 },
  { key: 'threads', label: 'Threads', alarm: 10 },
  { key: 'gdi_objects', label: 'GDI objects', alarm: 100 },
  { key: 'user_objects', label: 'USER objects', alarm: 100 },
];

/** A figure is flagged only when it never fell and grew by a meaningful amount over at least four snapshots. */
function steadyGrowth(snapshots: MemorySnapshot[]) {
  if (snapshots.length < 4) return [];
  return COLUMNS.filter(({ key, alarm }) => {
    const v = snapshots.map((s) => Number(s[key]));
    return v.every((x, i) => i === 0 || x >= v[i - 1]) && v[v.length - 1] - v[0] >= alarm;
  });
}

const MemoryGrowth: React.FC<{ pid: number }> = ({ pid }) => {
  const [snapshots, setSnapshots] = useState<MemorySnapshot[]>([]);
  const [auto, setAuto] = useState(false);
  const [error, setError] = useState('');

  const take = React.useCallback(async () => {
    try {
      const s = await fetchMemorySnapshot(pid);
      setError('');
      setSnapshots((list) => [...list.slice(-59), s]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setAuto(false);
    }
  }, [pid]);

  useEffect(() => {
    setSnapshots([]);
    setAuto(false);
    setError('');
  }, [pid]);

  useEffect(() => {
    if (!auto) return;
    take();
    const timer = setInterval(take, 15000);
    return () => clearInterval(timer);
  }, [auto, take]);

  const growing = steadyGrowth(snapshots);
  const first = snapshots[0];
  const show = (v: number, bytes?: boolean) => (bytes ? formatBytes(v) : v.toLocaleString('en-US'));

  return (
    <section className={PANEL}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Memory and resource growth</h3>
        <div className="flex gap-2">
          <button className={BUTTON} onClick={take}>Take snapshot</button>
          <button className={BUTTON} aria-pressed={auto} onClick={() => setAuto((a) => !a)}>{auto ? 'Stop sampling' : 'Sample every 15 s'}</button>
        </div>
      </div>
      <p className="mt-2 text-[13px] text-slate-600 dark:text-slate-300">
        A single dump cannot show a leak. Take snapshots while repeating the same work; figures that only ever rise are the suspects.
      </p>
      {error && <p className="mt-2 text-[13px] text-rose-600 dark:text-rose-400">{error}</p>}
      {growing.length > 0 && (
        <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[13px]">
          Rose in every snapshot: {growing.map((g) => `${g.label.toLowerCase()} +${show(Number(snapshots[snapshots.length - 1][g.key]) - Number(first[g.key]), g.bytes)}`).join(', ')}.
          This is a possible leak if the workload was steady.
        </p>
      )}
      {snapshots.length > 0 && (
        <div className="mt-3 max-h-72 overflow-auto">
          <table className="w-full text-right text-xs">
            <thead className="text-slate-500">
              <tr>
                <th className="py-1 text-left font-normal">Time</th>
                {COLUMNS.map((c) => (
                  <th key={c.key} className="py-1 pl-3 font-normal">{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="readout">
              {[...snapshots].reverse().map((s) => (
                <tr key={s.time_iso} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-1 text-left">{new Date(s.time_iso).toLocaleTimeString([], { hour12: false })}</td>
                  {COLUMNS.map((c) => {
                    const change = Number(s[c.key]) - Number(first[c.key]);
                    return (
                      <td key={c.key} className="py-1 pl-3">
                        {show(Number(s[c.key]), c.bytes)}
                        {change !== 0 && <span className="ml-1 text-slate-500">({change > 0 ? '+' : '-'}{show(Math.abs(change), c.bytes)})</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

export const ProcessDiagnostics: React.FC<{ pid: number }> = ({ pid }) => (
  <div className="grid gap-3 xl:grid-cols-2">
    <CrashCapture pid={pid} />
    <MemoryGrowth pid={pid} />
  </div>
);
