import React, { useEffect, useRef, useState } from 'react';

export interface TraceSeries {
  label: string;
  color: string;
  values: (number | null)[];
  fill?: boolean;
  dashed?: boolean;
}

interface TraceChartProps {
  series: TraceSeries[];
  /** Epoch or relative ms per point. With `windowMs` the trace scrolls like Task Manager's graph. */
  times?: number[];
  windowMs?: number;
  /** Right edge of the view; omitted follows the newest point. */
  end?: number;
  /** Drag to scroll back in time. */
  onPan?: (deltaMs: number) => void;
  /** Ctrl + wheel (or touchpad pinch) changes the window around the pointer. */
  onZoom?: (factor: number, anchor: number) => void;
  /** Text per point for the hover readout and x axis. */
  labels?: string[];
  /** Fixed y maximum; omitted means a rounded-up automatic scale. */
  max?: number;
  format: (value: number) => string;
  /** Sparkline: no grid, axis text or hover. */
  bare?: boolean;
  className?: string;
  ariaLabel?: string;
}

const GAP_MS = 4000;
const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 43200, 86400].map((s) => s * 1000);

/** Round clock times inside [from, to], spaced so their labels do not collide. */
export function timeTicks(from: number, to: number, width: number): { at: number; step: number }[] {
  const step = TICK_STEPS.find((s) => (to - from) / s <= Math.max(2, width / 90)) ?? TICK_STEPS[TICK_STEPS.length - 1];
  const offset = new Date(to).getTimezoneOffset() * 60_000;
  const ticks = [];
  for (let at = Math.ceil((from - offset) / step) * step + offset; at <= to; at += step) ticks.push({ at, step });
  return ticks;
}

const clock = (at: number, step: number) =>
  new Date(at).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', ...(step < 60_000 ? { second: '2-digit' } : {}) });

export function niceMax(value: number): number {
  if (!(value > 0)) return 1;
  const unit = value >= 1024 ? Math.pow(1024, Math.floor(Math.log(value) / Math.log(1024))) : 1;
  const scaled = value / unit;
  const mag = Math.pow(10, Math.floor(Math.log10(scaled)));
  const step = [1, 2, 4, 5, 8, 10].find((s) => s * mag >= scaled) ?? 10;
  return step * mag * unit;
}

const TraceChartComponent: React.FC<TraceChartProps> = ({
  series, times, windowMs, end, onPan, onZoom, labels, max, format, bare = false, className = '', ariaLabel,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setSize({ w: Math.floor(entry.contentRect.width), h: Math.floor(entry.contentRect.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const count = series.reduce((n, s) => Math.max(n, s.values.length), 0);
  const scrolling = !!times && !!windowMs && times.length > 0;
  const yMax = max ?? niceMax(series.reduce((m, s) => s.values.reduce<number>((a, v) => Math.max(a, v ?? 0), m), 0));
  const pad = bare ? { l: 0, r: 0, t: 1, b: 1 } : { l: 0, r: 0, t: 6, b: 18 };
  const plotW = Math.max(0, size.w - pad.l - pad.r);
  const plotH = Math.max(0, size.h - pad.t - pad.b);

  const viewEnd = scrolling ? end ?? times![times!.length - 1] : 0;
  const xOfTime = (at: number) => pad.l + plotW * (1 - (viewEnd - at) / windowMs!);
  const xAt = (i: number) => {
    if (scrolling) return xOfTime(times![i]);
    return pad.l + (count <= 1 ? plotW : (plotW * i) / (count - 1));
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.w === 0 || size.h === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.w * dpr;
    canvas.height = size.h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const css = getComputedStyle(canvas);
    const grid = css.getPropertyValue('--chart-grid').trim() || 'rgba(128,128,128,0.15)';
    const text = css.getPropertyValue('--chart-text').trim() || '#888';

    const yAt = (v: number) => pad.t + plotH * (1 - Math.min(Math.max(v, 0), yMax) / yMax);

    if (!bare) {
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) {
        const y = Math.round(pad.t + (plotH * i) / 4) + 0.5;
        ctx.moveTo(pad.l, y);
        ctx.lineTo(pad.l + plotW, y);
      }
      const vertical = scrolling
        ? timeTicks(viewEnd - windowMs!, viewEnd, plotW).map((t) => xOfTime(t.at))
        : Array.from({ length: 7 }, (_, i) => pad.l + (plotW * i) / 6);
      for (const at of vertical) {
        const x = Math.round(Math.min(at, pad.l + plotW - 1)) + 0.5;
        ctx.moveTo(x, pad.t);
        ctx.lineTo(x, pad.t + plotH);
      }
      ctx.stroke();
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.l, 0, plotW, size.h);
    ctx.clip();
    for (const s of series) {
      const runs: [number, number][][] = [];
      let run: [number, number][] = [];
      for (let i = 0; i < s.values.length; i++) {
        const v = s.values[i];
        const gap = scrolling && i > 0 && times![i] - times![i - 1] > GAP_MS;
        if (v === null || gap) {
          if (run.length) runs.push(run);
          run = [];
        }
        if (v !== null) run.push([xAt(i), yAt(v)]);
      }
      if (run.length) runs.push(run);

      for (const pts of runs) {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        if (s.fill && pts.length > 1) {
          ctx.save();
          ctx.lineTo(pts[pts.length - 1][0], pad.t + plotH);
          ctx.lineTo(pts[0][0], pad.t + plotH);
          ctx.closePath();
          ctx.globalAlpha = 0.14;
          ctx.fillStyle = s.color;
          ctx.fill();
          ctx.restore();
          ctx.beginPath();
          pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        }
        ctx.strokeStyle = s.color;
        ctx.lineWidth = bare ? 1.25 : 1.5;
        ctx.lineJoin = 'round';
        ctx.setLineDash(s.dashed ? [4, 4] : []);
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.setLineDash([]);

    if (!bare) {
      ctx.fillStyle = text;
      ctx.font = '11px "Segoe UI", system-ui, sans-serif';
      ctx.textBaseline = 'alphabetic';
      if (scrolling) {
        ctx.textAlign = 'center';
        for (const { at, step } of timeTicks(viewEnd - windowMs!, viewEnd, plotW)) {
          const label = clock(at, step);
          const half = ctx.measureText(label).width / 2;
          ctx.fillText(label, Math.min(Math.max(xOfTime(at), pad.l + half), pad.l + plotW - half), size.h - 4);
        }
      } else if (labels?.length) {
        const shown = Math.max(2, Math.min(labels.length, Math.floor(plotW / 90)));
        for (let k = 0; k < shown; k++) {
          const i = Math.round((k * (labels.length - 1)) / (shown - 1));
          ctx.textAlign = k === 0 ? 'left' : k === shown - 1 ? 'right' : 'center';
          ctx.fillText(labels[i], xAt(i), size.h - 4);
        }
      }

      if (hover !== null && hover < count) {
        const x = Math.round(xAt(hover)) + 0.5;
        ctx.strokeStyle = text;
        ctx.beginPath();
        ctx.moveTo(x, pad.t);
        ctx.lineTo(x, pad.t + plotH);
        ctx.stroke();
        for (const s of series) {
          const v = s.values[hover];
          if (v === null || v === undefined) continue;
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(x, yAt(v), 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  });

  const drag = useRef<number | null>(null);

  // React's wheel listener is passive, so it cannot stop the browser zooming the page on Ctrl + wheel
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !onZoom || !scrolling) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const x = e.clientX - el.getBoundingClientRect().left - pad.l;
      onZoom(e.deltaY > 0 ? 1.25 : 0.8, viewEnd - windowMs! * (1 - x / Math.max(1, plotW)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const onMove = (e: React.MouseEvent) => {
    if (bare || count === 0) return;
    const x = e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left;
    if (drag.current !== null && e.buttons === 1 && onPan && scrolling) {
      onPan(-((x - drag.current) / Math.max(1, plotW)) * windowMs!);
      drag.current = x;
      setHover(null);
      return;
    }
    let best = 0;
    for (let i = 1; i < count; i++) if (Math.abs(xAt(i) - x) < Math.abs(xAt(best) - x)) best = i;
    setHover(best);
  };

  const hoverLeft = hover !== null && hover < count ? xAt(hover) : 0;

  return (
    <div
      ref={wrapRef}
      className={`relative min-h-0 select-none ${onPan ? 'cursor-grab active:cursor-grabbing' : ''} ${className}`}
      onMouseDown={(e) => {
        drag.current = e.clientX - e.currentTarget.getBoundingClientRect().left;
      }}
      onMouseUp={() => (drag.current = null)}
      onMouseMove={onMove}
      onMouseLeave={() => {
        drag.current = null;
        setHover(null);
      }}
    >
      <canvas ref={canvasRef} role="img" aria-label={ariaLabel} className="absolute inset-0 h-full w-full" />
      {!bare && (
        <span className="pointer-events-none absolute right-1 top-2 text-[11px] text-slate-500 dark:text-slate-400">
          {format(yMax)}
        </span>
      )}
      {!bare && hover !== null && hover < count && (
        <div
          className="pointer-events-none absolute top-2 z-10 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
          style={hoverLeft > size.w / 2 ? { right: size.w - hoverLeft + 10 } : { left: hoverLeft + 10 }}
        >
          {labels?.[hover] && <div className="mb-0.5 text-slate-500 dark:text-slate-400">{labels[hover]}</div>}
          {series.map((s) => {
            const v = s.values[hover];
            return v === null || v === undefined ? null : (
              <div key={s.label} className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                <span>{s.label}</span>
                <span className="readout ml-auto pl-3 font-semibold">{format(v)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const TraceChart = React.memo(TraceChartComponent);
