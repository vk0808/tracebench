import { useEffect, useRef, useState } from 'react';
import { fetchDeviceHistory, fetchSystemDetails } from '../../api';
import type { SystemDetails } from '../../types';
import type { History, Point } from './resources';

const MAX_POINTS = 3600;

/**
 * Polls the hardware snapshot twice a second while visible. Device history comes from the backend,
 * so time spent on another tab or page is still filled in.
 */
export function useSystemDetails(enabled: boolean) {
  const [state, setState] = useState<{ details: SystemDetails | null; history: History }>({ details: null, history: {} });
  const newest = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let busy = false;
    const load = async () => {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const [details, points] = await Promise.all([fetchSystemDetails(), fetchDeviceHistory(newest.current).catch(() => [])]);
        if (cancelled) return;
        if (points.length) newest.current = points[points.length - 1].t;
        setState((prev) => {
          const added: History = {};
          const push = (key: string, p: Point) => (added[key] ??= []).push(p);
          for (const { t, disks, nets, gpus } of points) {
            disks.forEach(([id, a]) => push(`disk:${id}`, { t, a, b: 0 }));
            nets.forEach(([name, a, b]) => push(`net:${name}`, { t, a, b }));
            gpus.forEach(([id, a]) => push(`gpu:${id}`, { t, a, b: 0 }));
          }
          const history: History = { ...prev.history };
          for (const [key, list] of Object.entries(added)) history[key] = [...(history[key] ?? []), ...list].slice(-MAX_POINTS);
          return { details, history };
        });
      } catch {
        /* backend restarting; keep the last snapshot */
      } finally {
        busy = false;
      }
    };
    load();
    const timer = setInterval(load, 500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [enabled]);

  return state;
}
