import { useEffect, useState } from 'react';
import { fetchProcessFacts } from '../../api';
import type { ProcessFacts } from '../../types';

/** Polls the figures the live stream does not carry; null while loading or once the process is gone. */
export function useProcessFacts(pid: number, enabled: boolean): ProcessFacts | null {
  const [state, setState] = useState<{ pid: number; facts: ProcessFacts | null }>({ pid: 0, facts: null });

  useEffect(() => {
    if (!enabled || pid === 0) return;
    let cancelled = false;
    let busy = false;
    const load = async () => {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const facts = await fetchProcessFacts(pid);
        if (!cancelled) setState({ pid, facts });
      } catch {
        /* backend restarting; keep the last reading */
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
  }, [pid, enabled]);

  return enabled && state.pid === pid ? state.facts : null;
}
