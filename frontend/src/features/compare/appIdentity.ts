import type { ProcessInfo, TelemetrySample } from '../../types';

/**
 * A process id lasts one run. What stays the same across restarts is the program: its executable and,
 * for hosts such as dotnet, java or python, the argument saying what they are running.
 */
export interface AppIdentity {
  name: string;
  path?: string;
  detail?: string;
}

export const identityOf = (p: ProcessInfo): AppIdentity => ({ name: p.name, path: p.executable_path, detail: p.detail ?? '' });

export function sameApp(a: AppIdentity, p: ProcessInfo): boolean {
  if (!a.path) return a.name === p.name; // saved before paths were recorded
  return a.path.toLowerCase() === p.executable_path.toLowerCase() && (a.detail ?? '') === (p.detail ?? '');
}

/**
 * The instance to follow: the application's root process, else the largest one. An entry known only by
 * name is followed only when a single program matches, so it never jumps to an unrelated one.
 */
export function findInstance(app: AppIdentity, processes: ProcessInfo[], taken: Set<number>): ProcessInfo | undefined {
  const matches = processes.filter((p) => !taken.has(p.pid) && sameApp(app, p));
  const ids = new Set(matches.map((p) => p.pid));
  const roots = matches.filter((p) => p.parent_pid === null || !ids.has(p.parent_pid));
  if (!app.path && roots.length > 1) return undefined;
  return (roots.length ? roots : matches).sort((x, y) => y.memory_rss - x.memory_rss)[0];
}

/** One series per application: the samples of earlier runs followed by the current one. */
export function samplesAcrossRestarts(
  app: { pid: number; pastPids?: number[] },
  samplesByPid: Record<number, TelemetrySample[]>,
): TelemetrySample[] {
  if (!app.pastPids?.length) return samplesByPid[app.pid] ?? [];
  return [...app.pastPids, app.pid].flatMap((pid) => samplesByPid[pid] ?? []);
}
