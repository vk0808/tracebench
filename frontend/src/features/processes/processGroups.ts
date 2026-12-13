import type { ProcessInfo } from '../../types';

export interface ProcessGroup {
  /** The process actions apply to; its tree is what recording it measures. */
  root: ProcessInfo;
  members: ProcessInfo[];
  cpu: number;
  memory: number;
  threads: number;
  foreground: boolean;
}

// folders that hold unrelated programs, so sharing one does not make two processes one app
const isSystemOwned = (path: string) => /^([a-z]:\\windows\\|(\/usr)?\/(s?bin|lib|libexec)\/[^/]+$)/i.test(path);

/** Same program, or a helper installed inside the parent's own folder. */
function belongsTo(child: ProcessInfo, parent: ProcessInfo): boolean {
  const c = child.executable_path.toLowerCase();
  const p = parent.executable_path.toLowerCase();
  if (!c || !p) return false;
  if (c === p) return true;
  return !isSystemOwned(p) && c.startsWith(p.slice(0, Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')) + 1));
}

/** One entry per application, the way Task Manager lists them. */
export function groupByApp(processes: ProcessInfo[]): ProcessGroup[] {
  const byPid = new Map(processes.map((p) => [p.pid, p]));
  const rootOf = (p: ProcessInfo) => {
    const seen = new Set([p.pid]);
    let node = p;
    for (;;) {
      const parent = node.parent_pid === null ? undefined : byPid.get(node.parent_pid);
      // a parent PID can be reused, so guard against loops
      if (!parent || seen.has(parent.pid) || !belongsTo(node, parent)) return node;
      seen.add(parent.pid);
      node = parent;
    }
  };

  const trees = new Map<number, ProcessInfo[]>();
  for (const p of processes) {
    const root = rootOf(p);
    const list = trees.get(root.pid);
    if (list) list.push(p);
    else trees.set(root.pid, [p]);
  }

  // several launches of one installed app share a row; system programs such as svchost or bash stay apart
  const apps = new Map<string, { root: ProcessInfo; rootSize: number; members: ProcessInfo[] }>();
  for (const [pid, members] of trees) {
    const root = byPid.get(pid)!;
    const path = root.executable_path.toLowerCase();
    const key = path && !isSystemOwned(path) ? path : `pid:${pid}`;
    const app = apps.get(key);
    if (!app) {
      apps.set(key, { root, rootSize: members.length, members: [...members] });
      continue;
    }
    app.members.push(...members);
    if (members.length > app.rootSize) {
      app.root = root;
      app.rootSize = members.length;
    }
  }

  return [...apps.values()].map(({ root, members }) => ({
    root,
    members,
    cpu: members.reduce((sum, p) => sum + p.cpu_usage, 0),
    memory: members.reduce((sum, p) => sum + p.memory_rss, 0),
    threads: members.reduce((sum, p) => sum + p.thread_count, 0),
    foreground: members.some((p) => p.is_foreground),
  }));
}
