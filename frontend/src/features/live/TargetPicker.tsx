import React, { useEffect, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import type { ProcessInfo } from '../../types';
import { AppIcon } from '../../components/AppIcon';
import { formatBytes } from '../../utils/formatters';

interface TargetPickerProps {
  processes: ProcessInfo[];
  selectedPid: number;
  onSelect: (pid: number) => void;
  onClose: () => void;
}

export const TargetPicker: React.FC<TargetPickerProps> = ({ processes, selectedPid, onSelect, onClose }) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = query.trim().toLowerCase();
  const matches = processes
    .filter((p) => !q || p.name.toLowerCase().includes(q) || String(p.pid).includes(q) || p.executable_path.toLowerCase().includes(q))
    .slice(0, 80);

  const row = (pid: number, name: string, detail: string, extra?: React.ReactNode) => (
    <button
      key={pid}
      onClick={() => {
        onSelect(pid);
        onClose();
      }}
      className={`flex w-full items-center gap-3 rounded-lg p-2.5 text-left cursor-pointer ${
        selectedPid === pid ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-slate-100 dark:hover:bg-slate-800'
      }`}
    >
      <AppIcon name={name} pid={pid} size={20} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold">{name}</span>
        <span className="block truncate text-[11px] text-slate-500">{detail}</span>
      </span>
      {extra}
      {selectedPid === pid && <Check size={15} className="shrink-0 text-blue-500" />}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Select what to monitor"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
          <Search size={15} className="text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, PID or path"
            aria-label="Search processes"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
            <X size={16} />
          </button>
        </div>
        <div className="overflow-y-auto p-2">
          {(!q || 'entire system'.includes(q)) && row(0, 'Entire System', 'CPU, memory, disks, network and GPU of this machine')}
          {matches.map((p) =>
            row(
              p.pid,
              p.name,
              `PID ${p.pid} · ${p.detail ? `${p.detail} · ` : ''}${p.executable_path || 'path unavailable'}`,
              <span className="shrink-0 text-right text-[11px] text-slate-500">
                <span className="block">{p.cpu_usage.toFixed(1)}% CPU</span>
                <span className="block">{formatBytes(p.memory_rss)}</span>
              </span>,
            ),
          )}
        </div>
      </div>
    </div>
  );
};
