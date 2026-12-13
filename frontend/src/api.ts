import {
  BenchmarkSession,
  ComparisonResult,
  DetailedProcessStack,
  DumpFileInfo,
  HardwareSystemInfo,
  ProcessFacts, SystemDetails,
  DevicePoint,
  CrashWatch,
  MemorySnapshot,
  ProcessDumpResult,
  ProcessInfo,
  TelemetrySample,
  DiagnosticFlightPackage,
} from './types';

const isDev = typeof window !== 'undefined' && window.location.port === '5173';
const API_BASE = isDev
  ? 'http://localhost:4820'
  : typeof window !== 'undefined'
  ? window.location.origin
  : 'http://localhost:4820';
export const API_ORIGIN = API_BASE;
const WS_BASE = isDev
  ? 'ws://localhost:4820/ws'
  : typeof window !== 'undefined'
  ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`
  : 'ws://localhost:4820/ws';

export async function fetchProcesses(): Promise<ProcessInfo[]> {
  const res = await fetch(`${API_BASE}/api/processes`);
  if (!res.ok) throw new Error(`Failed to fetch processes: ${res.statusText}`);
  const data = await res.json();
  return data.processes || [];
}

export async function fetchProcessStack(pid: number): Promise<DetailedProcessStack> {
  const res = await fetch(`${API_BASE}/api/process/${pid}/stack`);
  if (!res.ok) throw new Error(`Failed to fetch stack for PID ${pid}: ${res.statusText}`);
  const data = await res.json();
  return data.stack;
}

export async function fetchRecentHistory(pids: number[]): Promise<Record<number, TelemetrySample[]>> {
  try {
    const query = pids.length > 0 ? `?pids=${pids.join(',')}` : '';
    const res = await fetch(`${API_BASE}/api/telemetry/history${query}`);
    if (!res.ok) return {};
    return await res.json();
  } catch (err) {
    console.error('Failed to fetch recent history:', err);
    return {};
  }
}

export async function startBenchmarkSession(params: {
  pid: number;
  session_name: string;
  variant_tag?: string;
  version_string?: string;
  description?: string;
  test_purpose?: string;
  test_conditions?: string;
  user_metadata?: Record<string, any>;
}): Promise<BenchmarkSession> {
  const res = await fetch(`${API_BASE}/api/sessions/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || 'Failed to start session');
  }
  const data = await res.json();
  return data.session;
}

export async function stopBenchmarkSession(): Promise<BenchmarkSession> {
  const res = await fetch(`${API_BASE}/api/sessions/stop`, {
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || 'Failed to stop session');
  }
  const data = await res.json();
  return data.session;
}

export async function fetchActiveSession(): Promise<{
  is_active: boolean;
  session?: BenchmarkSession;
  target_pid?: number;
  elapsed_ms?: number;
}> {
  const res = await fetch(`${API_BASE}/api/sessions/active`);
  if (!res.ok) throw new Error('Failed to fetch active session');
  return res.json();
}

export async function fetchSessions(): Promise<BenchmarkSession[]> {
  const res = await fetch(`${API_BASE}/api/sessions`);
  if (!res.ok) throw new Error('Failed to list sessions');
  const data = await res.json();
  return data.sessions || [];
}

export async function fetchSessionDetails(sessionId: string): Promise<BenchmarkSession> {
  const res = await fetch(`${API_BASE}/api/sessions/${sessionId}`);
  if (!res.ok) throw new Error('Failed to fetch session details');
  const data = await res.json();
  return data.session;
}

export async function deleteSession(sessionId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/sessions/${sessionId}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || 'Failed to delete benchmark session');
  }
}

export async function fetchSessionSamples(
  sessionId: string,
  params?: { start_ms?: number; end_ms?: number; downsample?: number }
): Promise<TelemetrySample[]> {
  const url = new URL(`${API_BASE}/api/sessions/${sessionId}/samples`);
  if (params?.start_ms !== undefined) url.searchParams.append('start_ms', params.start_ms.toString());
  if (params?.end_ms !== undefined) url.searchParams.append('end_ms', params.end_ms.toString());
  if (params?.downsample !== undefined) url.searchParams.append('downsample', params.downsample.toString());

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error('Failed to fetch session samples');
  const data = await res.json();
  return data.samples || [];
}

export async function updateSessionMetadata(
  sessionId: string,
  update: {
    session_name?: string;
    variant_tag?: string;
    version_string?: string;
    description?: string;
    test_purpose?: string;
    test_conditions?: string;
    user_metadata?: Record<string, any>;
  }
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/sessions/${sessionId}/metadata`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  });
  if (!res.ok) throw new Error('Failed to update session metadata');
}

export async function addSessionAnnotation(
  sessionId: string,
  annotation: { timestamp_ms: number; label: string; details?: string }
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/sessions/${sessionId}/annotations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(annotation),
  });
  if (!res.ok) throw new Error('Failed to add annotation');
}

export async function compareSessions(
  sessionA: string,
  sessionB: string
): Promise<ComparisonResult> {
  const res = await fetch(
    `${API_BASE}/api/compare?session_a=${encodeURIComponent(sessionA)}&session_b=${encodeURIComponent(sessionB)}`
  );
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || 'Failed to compare sessions');
  }
  const data = await res.json();
  return data.comparison;
}

let socket: WebSocket | null = null;
let watched: number[] = [0];

function sendWatch() {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'watch', pids: watched }));
}

/** Declares which processes this tab wants sampled; other tabs keep their own. */
export function watchTargets(pids: number[]): void {
  watched = pids;
  sendWatch();
}

export function subscribeWebSocket(
  onSample: (sample: TelemetrySample) => void,
  onProcessUpdate: (procs: ProcessInfo[]) => void,
  onStatusChange?: (connected: boolean) => void
): () => void {
  let ws: WebSocket | null = null;
  let shouldReconnect = true;

  function connect() {
    ws = new WebSocket(WS_BASE);
    socket = ws;

    ws.onopen = () => {
      sendWatch();
      onStatusChange?.(true);
    };

    ws.onclose = () => {
      onStatusChange?.(false);
      if (shouldReconnect) {
        setTimeout(connect, 1500);
      }
    };

    ws.onerror = () => {
      ws?.close();
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'telemetry_sample') {
          onSample(msg.data);
        } else if (msg.type === 'process_update') {
          onProcessUpdate(msg.data);
        }
      } catch (err) {
        console.error('Failed to parse WS message:', err);
      }
    };
  }

  connect();

  return () => {
    shouldReconnect = false;
    ws?.close();
  };
}

export async function captureProcessDump(pid: number, full: boolean = false): Promise<ProcessDumpResult> {
  const res = await fetch(`${API_BASE}/api/process/${pid}/dump?full=${full}`, {
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || `Failed to capture dump for PID ${pid}`);
  }
  return await res.json();
}

export async function startDiagnosticFlight(pid: number): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${API_BASE}/api/process/${pid}/flight/start`, {
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || `Failed to start diagnostic flight for PID ${pid}`);
  }
  return await res.json();
}

export async function stopDiagnosticFlight(pid: number): Promise<DiagnosticFlightPackage> {
  const res = await fetch(`${API_BASE}/api/process/${pid}/flight/stop`, {
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || `Failed to stop diagnostic flight for PID ${pid}`);
  }
  return await res.json();
}

export async function fetchDiagnosticFlightStatus(pid: number): Promise<{ recording: boolean; elapsed_seconds?: number; samples_collected?: number }> {
  const res = await fetch(`${API_BASE}/api/process/${pid}/flight/status`);
  if (!res.ok) throw new Error('Failed to fetch flight status');
  return await res.json();
}

export async function fetchDumps(): Promise<{ dumps: DumpFileInfo[] }> {
  const res = await fetch(`${API_BASE}/api/dumps`);
  if (!res.ok) throw new Error('Failed to list dumps');
  return await res.json();
}

export function getDumpDownloadUrl(filename: string): string {
  return `${API_BASE}/api/dumps/${encodeURIComponent(filename)}/download`;
}

export async function fetchHardwareInfo(): Promise<HardwareSystemInfo> {
  const res = await fetch(`${API_BASE}/api/system/hardware`);
  if (!res.ok) throw new Error('Failed to fetch hardware information');
  return await res.json();
}

/** null once the process has exited */
export async function fetchProcessFacts(pid: number): Promise<ProcessFacts | null> {
  const res = await fetch(`${API_BASE}/api/process/${pid}/facts`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Failed to fetch process facts');
  return await res.json();
}

export async function fetchSystemDetails(): Promise<SystemDetails> {
  const res = await fetch(`${API_BASE}/api/system/details`);
  if (!res.ok) throw new Error('Failed to fetch system details');
  return await res.json();
}

async function crashWatchRequest(pid: number, method: string): Promise<CrashWatch | null> {
  const res = await fetch(`${API_BASE}/api/process/${pid}/crash-watch`, { method });
  if (!res.ok) throw new Error((await res.text()) || 'Crash capture request failed');
  return await res.json();
}

export const fetchCrashWatch = (pid: number) => crashWatchRequest(pid, 'GET');
export const startCrashWatch = (pid: number) => crashWatchRequest(pid, 'POST');
export const stopCrashWatch = (pid: number) => crashWatchRequest(pid, 'DELETE');

export async function fetchMemorySnapshot(pid: number): Promise<MemorySnapshot> {
  const res = await fetch(`${API_BASE}/api/process/${pid}/memory`);
  if (!res.ok) throw new Error((await res.text()) || 'Memory snapshot failed');
  return await res.json();
}

export async function fetchDeviceHistory(since: number): Promise<DevicePoint[]> {
  const res = await fetch(`${API_BASE}/api/system/history?since=${since}`);
  if (!res.ok) throw new Error('Failed to fetch device history');
  return await res.json();
}

export async function importSession(file: File): Promise<BenchmarkSession> {
  const res = await fetch(`${API_BASE}/api/sessions/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: file,
  });
  if (!res.ok) throw new Error((await res.text()) || 'Import failed');
  return (await res.json()).session;
}
