import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findInstance, sameApp, samplesAcrossRestarts } from '../src/features/compare/appIdentity.ts';
import { groupByApp } from '../src/features/processes/processGroups.ts';
import { formatBytes, formatCpu, formatDuration } from '../src/utils/formatters.ts';

const EDGE = 'C:\\Program Files\\Edge\\msedge.exe';
const SVCHOST = 'C:\\Windows\\System32\\svchost.exe';

function process(pid: number, parent: number | null, path: string, extra: Record<string, unknown> = {}) {
  return {
    pid, parent_pid: parent, executable_path: path, name: path.split('\\').pop()!, cmdline: [], cpu_usage: 1,
    memory_rss: 100, memory_vsz: 100, disk_read_bytes: 0, disk_write_bytes: 0, is_foreground: false,
    children_pids: [], thread_count: 2, ...extra,
  };
}

test('an application and its helpers form one row with summed figures', () => {
  const groups = groupByApp([
    process(1, null, EDGE),
    process(2, 1, EDGE),
    process(3, 2, 'C:\\Program Files\\Edge\\131\\helper.exe', { is_foreground: true }),
  ]);
  assert.equal(groups.length, 1);
  assert.deepEqual([groups[0].root.pid, groups[0].members.length, groups[0].cpu, groups[0].memory, groups[0].threads], [1, 3, 3, 300, 6]);
  assert.equal(groups[0].foreground, true);
});

test('Windows service hosts stay separate, and a program started by another is its own app', () => {
  assert.equal(groupByApp([process(1, null, SVCHOST), process(2, null, SVCHOST)]).length, 2);
  assert.equal(groupByApp([process(1, null, EDGE), process(2, 1, 'D:\\tools\\other.exe')]).length, 2);
});

test('Linux paths group an app with its helpers but not programs that only share a system folder', () => {
  const firefox = '/usr/lib/firefox/firefox';
  assert.equal(groupByApp([process(1, null, firefox), process(2, 1, '/usr/lib/firefox/plugin/host')]).length, 1);
  assert.equal(groupByApp([process(1, null, '/usr/bin/bash'), process(2, 1, '/usr/bin/python3'), process(3, 1, '/home/me/tool')]).length, 3);
  assert.equal(groupByApp([process(1, null, '/usr/bin/bash'), process(2, null, '/usr/bin/bash')]).length, 2);
});

test('separate launches of an installed app share a row, led by the larger tree', () => {
  const groups = groupByApp([process(1, null, EDGE), process(2, null, EDGE), process(3, 2, EDGE)]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].root.pid, 2);
});

test('a parent loop from reused ids does not hang the grouping', () => {
  assert.equal(groupByApp([process(1, 2, EDGE), process(2, 1, EDGE)]).flatMap((g) => g.members).length, 2);
});

test('a restarted program is found by path and argument, not by name alone', () => {
  const python = 'C:\\Python\\python.exe';
  const app = { name: 'python', path: python, detail: 'train.py' };
  const running = [process(10, null, python, { detail: 'server.py' }), process(11, null, python, { detail: 'train.py' })];
  assert.equal(findInstance(app, running, new Set())?.pid, 11);
  assert.equal(findInstance(app, running, new Set([11])), undefined);
  assert.equal(sameApp(app, running[0]), false);
  assert.equal(findInstance({ name: 'python.exe' }, running, new Set()), undefined);
});

test('samples from before a restart come first', () => {
  const at = (pid: number) => [{ pid }] as never;
  const merged = samplesAcrossRestarts({ pid: 3, pastPids: [1, 2] }, { 1: at(1), 2: at(2), 3: at(3) });
  assert.deepEqual(merged.map((s) => s.pid), [1, 2, 3]);
});

test('figures are formatted in readable units', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(2.4 * 1024 ** 3), '2.4 GB');
  assert.equal(formatCpu(0.04), '< 0.1%');
  assert.equal(formatCpu(150), '100.0%');
  assert.equal(formatDuration(3725), '1h 2m 5s');
});
