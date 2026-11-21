/**
 * TraceBench Smart Metrics & Humanization Utility
 * Formats bytes, rates, CPU percentages, counts, and durations into elegant, standard human-readable units.
 * Examples:
 * - 10485760 => "10 MB"
 * - 2576980377 => "2.4 GB"
 * - 450000 => "439.5 KB"
 * - 1048576000000 => "976.6 GB"
 */

export interface FormatOptions {
  decimals?: number;
  fixedDecimals?: boolean;
}

/**
 * Formats a raw byte count into B, KB, MB, GB, TB with smart rounding.
 * e.g. 10485760 => "10 MB", 2576980377 => "2.4 GB", 512 => "512 B"
 */
export function formatBytes(bytes: number | null | undefined, options: FormatOptions = {}): string {
  if (bytes === null || bytes === undefined || isNaN(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1) {
    return `${bytes.toFixed(1)} B`;
  }

  const { decimals = 1, fixedDecimals = false } = options;
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

  const i = Math.max(0, Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1));
  const val = bytes / Math.pow(k, i);

  if (i === 0) {
    return `${Math.round(val)} B`;
  }

  const numStr = fixedDecimals ? val.toFixed(decimals) : parseFloat(val.toFixed(decimals)).toString();
  return `${numStr} ${sizes[i]}`;
}

/**
 * Formats throughput / transfer speed into B/s, KB/s, MB/s, GB/s.
 * e.g. 12500000 => "11.9 MB/s", 450000 => "439.5 KB/s"
 */
export function formatBytesRate(bytesPerSec: number | null | undefined, options: FormatOptions = {}): string {
  if (bytesPerSec === null || bytesPerSec === undefined || isNaN(bytesPerSec) || bytesPerSec <= 0) {
    return '0 B/s';
  }
  if (bytesPerSec < 1) {
    return `${bytesPerSec.toFixed(1)} B/s`;
  }

  const { decimals = 1, fixedDecimals = false } = options;
  const k = 1024;
  const sizes = ['B/s', 'KB/s', 'MB/s', 'GB/s', 'TB/s'];

  const i = Math.max(0, Math.min(Math.floor(Math.log(bytesPerSec) / Math.log(k)), sizes.length - 1));
  const val = bytesPerSec / Math.pow(k, i);

  if (i === 0) {
    return `${Math.round(val)} B/s`;
  }

  const numStr = fixedDecimals ? val.toFixed(decimals) : parseFloat(val.toFixed(decimals)).toString();
  return `${numStr} ${sizes[i]}`;
}

/**
 * Formats values that are already in Megabytes into smart units (KB, MB, GB, TB).
 * e.g. 36 => "36 MB", 2048 => "2 GB", 16384 => "16 GB", 2389624 => "2.3 TB"
 */
export function formatMemoryMb(mb: number | null | undefined, options: FormatOptions = {}): string {
  if (mb === null || mb === undefined || isNaN(mb) || mb <= 0) {
    return '0 MB';
  }
  return formatBytes(mb * 1024 * 1024, options);
}

/**
 * Formats CPU utilization percentage.
 * e.g. 1.82 => "1.8%", 0.04 => "< 0.1%", 52.2 => "52.2%"
 */
export function formatCpu(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || isNaN(pct) || pct <= 0) {
    return '0.0%';
  }
  if (pct > 0 && pct < 0.1) {
    return '< 0.1%';
  }
  return `${Math.min(pct, 100).toFixed(1)}%`;
}

/**
 * Formats discrete integer counts (threads, handles, page faults, samples).
 * e.g. 585 => "585", 14500 => "14.5k", 1250000 => "1.3M"
 */
export function formatCount(count: number | null | undefined): string {
  if (count === null || count === undefined || isNaN(count)) {
    return '0';
  }
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1)}M`;
  }
  if (count >= 10_000) {
    return `${(count / 1_000).toFixed(1)}k`;
  }
  return Math.round(count).toLocaleString();
}

/**
 * Formats seconds into human duration (e.g. 45s, 2m 15s, 1h 12m).
 */
export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '0s';
  const totalSec = Math.round(seconds);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m ${sec}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${sec}s`;
  }
  return `${sec}s`;
}

/**
 * Generic formatter helper for Chart.js ticks and tooltips based on metric type
 */
export function formatMetricByType(
  value: number,
  type?: 'percent' | 'memoryMb' | 'bytes' | 'bytesRate' | 'count' | 'diskMbSec' | string
): string {
  switch (type) {
    case 'percent':
      return `${value.toFixed(1)}%`;
    case 'memoryMb':
      return formatMemoryMb(value);
    case 'bytes':
      return formatBytes(value);
    case 'bytesRate':
      return formatBytesRate(value);
    case 'diskMbSec':
      return formatBytesRate(value * 1024 * 1024);
    case 'count':
      return formatCount(value);
    default:
      return value.toLocaleString();
  }
}

