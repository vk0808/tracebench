import { useEffect, useState } from 'react';
import { fetchSystemDetails } from '../../api';
import type { SystemDetails } from '../../types';
import type { History, Point } from './resources';

const MAX_POINTS = 600;

/** Polls the hardware snapshot once a second while visible and keeps a short per-device history. */
export function useSystemDetails(enabled: boolean) {
  const [state, setState] = useState<{ details: SystemDetails | null; history: History }>({ details: null, history: {} });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let busy = false;
    const load = async () => {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const details = await fetchSystemDetails();
        if (cancelled) return;
        const t = Date.now();
        setState((prev) => {
          const history: History = { ...prev.history };
          const push = (key: string, p: Point) => {
            history[key] = [...(history[key] ?? []).slice(-(MAX_POINTS - 1)), p];
          };
          details.disks.forEach((d) => push(`disk:${d.id}`, { t, a: d.active_time_pct, b: 0 }));
          details.networks.forEach((n) => push(`net:${n.name}`, { t, a: n.send_bytes_sec, b: n.recv_bytes_sec }));
          details.gpus.forEach((g) => push(`gpu:${g.id}`, { t, a: g.utilization_pct, b: 0 }));
          return { details, history };
        });
      } catch {
        /* backend restarting; keep the last snapshot */
      } finally {
        busy = false;
      }
    };
    load();
    const timer = setInterval(load, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled]);

  return state;
}
