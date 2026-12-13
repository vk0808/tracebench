import React, { useState } from 'react';
import { ZoomIn, ZoomOut, Maximize2, Minimize2 } from 'lucide-react';
import { formatMetricByType } from '../utils/formatters';
import { TraceChart } from './TraceChart';

export interface DatasetConfig {
  label: string;
  data: (number | null)[];
  borderColor: string;
  backgroundColor?: string;
  fill?: boolean;
  borderDash?: number[];
  borderWidth?: number;
  spanGaps?: boolean;
}

interface MetricCardProps {
  title: string;
  labels: string[];
  datasets: DatasetConfig[];
  currentValue: string;
  peakValue?: string;
  avgValue?: string;
  unit?: 'percent' | 'memoryMb' | 'bytes' | 'bytesRate' | 'count' | 'diskMbSec' | string;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
  onHoverTimeIndex?: (index: number | null) => void;
  isDarkTheme?: boolean;
  heightClass?: string;
  selector?: React.ReactNode;
}

const ICON_BUTTON =
  'p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer';

const MetricCardComponent: React.FC<MetricCardProps> = ({
  title, labels, datasets, currentValue, peakValue, avgValue, unit,
  isMaximized = false, onToggleMaximize, heightClass = 'h-[300px]', selector,
}) => {
  const [zoom, setZoom] = useState(1);
  const keep = zoom <= 1 || labels.length <= 4 ? labels.length : Math.max(4, Math.round(labels.length / zoom));
  const series = datasets.map((d) => ({
    label: d.label,
    color: d.borderColor,
    values: d.data.slice(-keep),
    fill: d.fill,
    dashed: !!d.borderDash,
  }));

  return (
    <section
      className={`flex flex-col rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 ${
        isMaximized ? 'fixed inset-4 z-50' : heightClass
      }`}
    >
      <header className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="readout text-sm font-semibold">{currentValue}</span>
        {peakValue && <span className="text-xs text-slate-500">peak {peakValue}</span>}
        {avgValue && <span className="text-xs text-slate-500">avg {avgValue}</span>}
        <div className="ml-auto flex items-center gap-1">
          {selector}
          <button className={ICON_BUTTON} onClick={() => setZoom((z) => Math.min(z * 2, 8))} aria-label={`Zoom in ${title}`} title="Zoom in">
            <ZoomIn size={14} />
          </button>
          <button className={ICON_BUTTON} onClick={() => setZoom((z) => Math.max(z / 2, 1))} disabled={zoom <= 1} aria-label={`Zoom out ${title}`} title="Zoom out">
            <ZoomOut size={14} />
          </button>
          {onToggleMaximize && (
            <button className={ICON_BUTTON} onClick={onToggleMaximize} aria-label={isMaximized ? `Restore ${title}` : `Maximize ${title}`} title={isMaximized ? 'Restore' : 'Maximize'}>
              {isMaximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          )}
        </div>
      </header>
      {series.length > 1 && (
        <div className="mb-1 flex flex-wrap justify-end gap-x-3 text-[11px] text-slate-500 dark:text-slate-400">
          {series.map((s) => (
            <span key={s.label} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
      <TraceChart
        className="flex-1"
        series={series}
        labels={labels.slice(-keep)}
        format={(v) => formatMetricByType(v, unit)}
        max={unit === 'percent' && series.some((s) => s.values.some((v) => (v ?? 0) > 50)) ? 100 : undefined}
        ariaLabel={title}
      />
    </section>
  );
};

export const MetricCard = React.memo(MetricCardComponent);
