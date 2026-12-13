import React, { useEffect, useState } from 'react';
import { fetchSystemDetails } from '../../api';
import type { SystemDetails } from '../../types';
import { formatBytes } from '../../utils/formatters';

const PANEL = 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900';

const SOURCES: [metric: string, source: string][] = [
  ['System CPU', 'GetSystemTimes over a rolling 1 s window (busy time)'],
  ['Process CPU', 'GetProcessTimes, summed over the process and its children'],
  ['Process memory', 'Private working set, as in Task Manager’s Memory column'],
  ['Memory', 'GetPerformanceInfo and the Memory performance counters'],
  ['Disks and GPU', 'PhysicalDisk and GPU Engine performance counters'],
  ['Network', 'Interface byte counters; system-wide only'],
  ['Hardware facts', 'Registry, plus one CIM query when the backend starts'],
  ['Crashes and leaks', 'Windows debugging API for unhandled exceptions; VirtualQueryEx for memory snapshots'],
];

const LIMITS = [
  'Recordings sample every 100 ms, but most Windows counters change once per second, so neighbouring samples often repeat.',
  'CPU matches Task Manager on current Windows 11 builds. Older builds show a frequency-scaled figure, listed here as Utility.',
  'Network and GPU use are not attributed to individual processes.',
  'Process disk figures count all process I/O and can differ from Task Manager, which traces disk events.',
  'A child process that exits takes its last moments with it: up to 0.1 s of work while recording, 0.5 s in the live view.',
  'The Linux build has been tested only under WSL 1. It does not collect system disk or GPU figures, and crash capture and memory snapshots are Windows only.',
];

export const AboutView: React.FC = () => {
  const [details, setDetails] = useState<SystemDetails | null>(null);

  useEffect(() => {
    fetchSystemDetails().then(setDetails).catch(() => {});
  }, []);

  return (
    <div className="grid w-full gap-3 lg:grid-cols-2">
      <section className={`${PANEL} lg:col-span-2`}>
        <h2 className="readout text-3xl font-semibold">TraceBench {__APP_VERSION__}</h2>
        <p className="mt-2 max-w-prose text-sm text-slate-600 dark:text-slate-300">
          Watches the whole machine or one process tree, records benchmark runs to a local SQLite database and compares them.
          Everything stays on this computer.
        </p>
        {details && (
          <p className="mt-3 text-[13px] text-slate-500 dark:text-slate-400">
            This machine: {details.cpu.name}, {details.cpu.logical_processors} logical processors, {formatBytes(details.memory.total_bytes)} memory.
          </p>
        )}
      </section>

      <section className={PANEL}>
        <h3 className="text-sm font-semibold">Where the numbers come from</h3>
        <dl className="mt-3 text-[13px]">
          {SOURCES.map(([metric, source]) => (
            <div key={metric} className="grid grid-cols-[8rem_1fr] gap-3 border-b border-slate-100 py-1.5 dark:border-slate-800">
              <dt className="text-slate-500 dark:text-slate-400">{metric}</dt>
              <dd>{source}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={PANEL}>
        <h3 className="text-sm font-semibold">What it does not do</h3>
        <ul className="mt-3 list-disc space-y-2 pl-4 text-[13px]">
          {LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <h3 className="mt-5 text-sm font-semibold">Its own cost</h3>
        <p className="mt-2 text-[13px]">
          Measured on a 4-core laptop: the backend used up to about 0.5% of total CPU with this page open, about 1% while recording a
          busy process tree, and close to zero with no page open. Drawing the page costs the browser more, so close the tab during
          sensitive benchmarks.
        </p>
      </section>
    </div>
  );
};
