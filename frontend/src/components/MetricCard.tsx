import React, { useRef, useState, useMemo } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  type ChartOptions,
} from 'chart.js';
import zoomPlugin from 'chartjs-plugin-zoom';
import { Line } from 'react-chartjs-2';
import { ZoomIn, ZoomOut, RotateCcw, Maximize2, Minimize2 } from 'lucide-react';
import { formatMetricByType } from '../utils/formatters';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  zoomPlugin
);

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

const MetricCardComponent: React.FC<MetricCardProps> = ({
  title,
  labels,
  datasets,
  currentValue,
  peakValue,
  avgValue,
  unit,
  isMaximized = false,
  onToggleMaximize,
  onHoverTimeIndex,
  isDarkTheme = true,
  heightClass = 'h-[320px]',
  selector,
}) => {
  const chartRef = useRef<ChartJS<'line'> | null>(null);
  const [zoomFactor, setZoomFactor] = useState<number>(1.0);

  const handleZoomIn = () => {
    setZoomFactor((prev) => Math.min(Number((prev * 1.5).toFixed(2)), 8.0));
  };

  const handleZoomOut = () => {
    setZoomFactor((prev) => Math.max(Number((prev / 1.5).toFixed(2)), 1.0));
  };

  const handleResetZoom = () => {
    setZoomFactor(1.0);
    if (chartRef.current) {
      try {
        chartRef.current.resetZoom();
      } catch (_) {}
    }
  };

  // Slice displayed points smoothly based on zoom factor
  const displayedLabels = useMemo(() => {
    if (zoomFactor <= 1.0 || labels.length <= 4) return labels;
    const sliceCount = Math.max(4, Math.round(labels.length / zoomFactor));
    return labels.slice(-sliceCount);
  }, [labels, zoomFactor]);

  const displayedDatasets = useMemo(() => {
    if (zoomFactor <= 1.0 || labels.length <= 4) return datasets;
    const sliceCount = Math.max(4, Math.round(labels.length / zoomFactor));
    return datasets.map((d) => ({
      ...d,
      data: d.data.slice(-sliceCount),
    }));
  }, [datasets, zoomFactor, labels.length]);

  // High contrast grid and typography
  const gridColor = isDarkTheme ? 'rgba(148, 163, 184, 0.12)' : 'rgba(100, 116, 139, 0.18)';
  const tickColor = isDarkTheme ? '#94a3b8' : '#475569';
  const zoomOffset = labels.length - displayedLabels.length;

  const options: ChartOptions<'line'> = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    interaction: {
      mode: 'index',
      intersect: false,
    },
    onHover: (_event, elements) => {
      if (elements && elements.length > 0) {
        onHoverTimeIndex?.(zoomOffset + elements[0].index);
      } else {
        onHoverTimeIndex?.(null);
      }
    },
    plugins: {
      legend: {
        display: datasets.length > 1,
        position: 'top',
        align: 'end',
        labels: {
          color: tickColor,
          boxWidth: 8,
          boxHeight: 8,
          usePointStyle: true,
          pointStyle: 'circle',
          padding: 12,
          font: { size: 11, weight: 'bold', family: 'ui-sans-serif, system-ui' },
        },
      },
      tooltip: {
        enabled: true,
        backgroundColor: isDarkTheme ? 'rgba(10, 15, 29, 0.96)' : 'rgba(255, 255, 255, 0.98)',
        titleColor: isDarkTheme ? '#f8fafc' : '#0f172a',
        bodyColor: isDarkTheme ? '#e2e8f0' : '#1e293b',
        borderColor: isDarkTheme ? '#334155' : '#cbd5e1',
        borderWidth: 1,
        padding: 10,
        cornerRadius: 8,
        bodyFont: { family: 'ui-monospace, monospace', size: 11 },
        titleFont: { size: 11, weight: 'bold', family: 'ui-monospace, monospace' },
        boxPadding: 6,
        usePointStyle: true,
        callbacks: {
          title: (items) => {
            if (items.length > 0) {
              return `Time: ${items[0].label}`;
            }
            return '';
          },
          label: (context) => {
            const datasetLabel = context.dataset.label || '';
            const rawY = context.parsed.y;
            if (rawY === null || rawY === undefined) return datasetLabel;
            const formatted = formatMetricByType(rawY, unit);
            return datasetLabel ? `${datasetLabel}: ${formatted}` : formatted;
          },
          labelColor: (context) => {
            const color = (context.dataset.borderColor as string) || '#38bdf8';
            return {
              borderColor: color,
              backgroundColor: color,
              borderWidth: 2,
            };
          },
          labelTextColor: () => {
            return isDarkTheme ? '#f1f5f9' : '#0f172a';
          },
        },
      },
      zoom: {
        pan: {
          enabled: true,
          mode: 'x',
        },
        zoom: {
          wheel: {
            enabled: true,
            speed: 0.1,
          },
          pinch: {
            enabled: true,
          },
          mode: 'x',
        },
      },
    },
    scales: {
      x: {
        grid: {
          color: gridColor,
        },
        border: {
          color: isDarkTheme ? '#334155' : '#cbd5e1',
        },
        ticks: {
          color: tickColor,
          maxTicksLimit: 8,
          font: { size: 10, family: 'ui-monospace, monospace' },
          padding: 6,
        },
      },
      y: {
        beginAtZero: true,
        grid: {
          color: gridColor,
        },
        border: {
          color: isDarkTheme ? '#334155' : '#cbd5e1',
        },
        ticks: {
          color: tickColor,
          font: { size: 10, family: 'ui-monospace, monospace' },
          padding: 6,
          callback: (value) => formatMetricByType(Number(value), unit),
        },
      },
    },
  }), [datasets.length, gridColor, tickColor, isDarkTheme, unit, zoomOffset, onHoverTimeIndex]);

  return (
    <div
      onMouseLeave={() => onHoverTimeIndex?.(null)}
      className={`bg-white dark:bg-[#0c1220] border border-slate-200 dark:border-slate-800/90 rounded-2xl p-4 sm:p-5 shadow-xs transition-all ${
        isMaximized
          ? 'fixed inset-4 sm:inset-8 z-50 flex flex-col bg-white dark:bg-[#0c1220] shadow-2xl border-blue-500/50'
          : `flex flex-col ${heightClass}`
      }`}
    >
      {/* Header Bar */}
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100 dark:border-slate-800/70">
        <div className="flex flex-wrap items-center gap-2.5">
          <h3 className="font-semibold text-slate-900 dark:text-slate-100 text-xs sm:text-sm tracking-tight flex items-center gap-2">
            {title}
          </h3>
          <span className="bg-slate-100 text-slate-800 dark:bg-slate-800/90 dark:text-slate-100 text-xs px-2.5 py-0.5 rounded-md font-mono font-bold border border-slate-200 dark:border-slate-700/80">
            {currentValue}
          </span>
          {peakValue && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono hidden sm:inline">
              Peak: <span className="font-semibold text-slate-700 dark:text-slate-300">{peakValue}</span>
            </span>
          )}
          {avgValue && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono hidden md:inline">
              Avg: <span className="font-semibold text-slate-700 dark:text-slate-300">{avgValue}</span>
            </span>
          )}
        </div>

        {/* Header Right: Optional Dropdown Selector & Chart Actions */}
        <div className="flex items-center gap-2">
          {selector}
          <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-900/80 p-1 rounded-xl border border-slate-200/80 dark:border-slate-800">
          {zoomFactor > 1.0 && (
            <span className="text-[10px] font-mono font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-800">
              {zoomFactor}x
            </span>
          )}
          <button
            onClick={handleZoomIn}
            aria-label={`Zoom in ${title}`}
            title="Zoom In (Expand Resolution)"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
          >
            <ZoomIn size={14} aria-hidden="true" />
          </button>
          <button
            onClick={handleZoomOut}
            disabled={zoomFactor <= 1.0}
            aria-label={`Zoom out ${title}`}
            title="Zoom Out"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800 rounded-lg transition disabled:opacity-30 cursor-pointer"
          >
            <ZoomOut size={14} aria-hidden="true" />
          </button>
          <button
            onClick={handleResetZoom}
            disabled={zoomFactor <= 1.0}
            aria-label={`Reset zoom for ${title}`}
            title="Reset Zoom (1.0x)"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800 rounded-lg transition disabled:opacity-30 cursor-pointer"
          >
            <RotateCcw size={14} aria-hidden="true" />
          </button>
          {onToggleMaximize && (
            <button
              onClick={onToggleMaximize}
              aria-label={isMaximized ? `Restore ${title}` : `Maximize ${title}`}
              title={isMaximized ? 'Restore View' : 'Maximize Card'}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-white dark:hover:bg-slate-800 rounded-lg transition ml-0.5 border-l border-slate-200 dark:border-slate-800 pl-1.5 cursor-pointer"
            >
              {isMaximized ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>
    </div>

      {/* Chart Canvas */}
      <div 
        className="flex-1 w-full min-h-0 relative"
        onMouseLeave={() => onHoverTimeIndex?.(null)}
      >
        <Line
          ref={chartRef}
          data={{
            labels: displayedLabels,
            datasets: displayedDatasets.map((d) => ({
              ...d,
              tension: 0.2,
              pointRadius: 0,
              pointHoverRadius: 4,
              borderWidth: d.borderWidth ?? 2,
              spanGaps: d.spanGaps ?? false,
            })),
          }}
          options={options}
        />
      </div>
    </div>
  );
};

export const MetricCard = React.memo(MetricCardComponent);
