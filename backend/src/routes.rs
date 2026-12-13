use crate::storage::comparison::compare_sessions;
use crate::models::{AddAnnotationRequest, StartSessionRequest, TelemetrySample, UpdateMetadataRequest};
use crate::telemetry::TelemetryEngine;
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path, Query, State,
    },
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post, put},
    Json, Router,
};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Arc;
use tower_http::services::{ServeDir, ServeFile};

pub fn create_router(engine: TelemetryEngine) -> Router {
    let api_router = Router::new()
        .route("/api/health", get(health_check))
        .route("/api/processes", get(get_processes))
        .route("/api/process/:pid/stack", get(get_process_stack))
        .route("/api/process/:pid/icon", get(get_process_icon))
        .route("/api/telemetry/history", get(get_telemetry_history))
        .route("/api/monitor/select", post(select_monitored_process))
        .route("/api/monitor/targets", post(set_monitored_targets))
        .route("/api/sessions/start", post(start_session))
        .route("/api/sessions/stop", post(stop_session))
        .route("/api/sessions/active", get(get_active_session))
        .route("/api/sessions", get(list_sessions))
        .route("/api/sessions/:id", get(get_session).delete(delete_session_handler))
        .route("/api/sessions/:id/samples", get(get_session_samples))
        .route("/api/sessions/:id/metadata", put(update_session_metadata))
        .route("/api/sessions/:id/annotations", post(add_annotation).get(get_annotations))
        .route("/api/compare", get(compare_endpoint))
        .route("/api/process/:pid/dump", post(capture_process_dump_handler))
        .route("/api/process/:pid/crash-watch", post(start_crash_watch_handler).get(crash_watch_status_handler).delete(stop_crash_watch_handler))
        .route("/api/process/:pid/memory", get(memory_snapshot_handler))
        .route("/api/process/:pid/facts", get(process_facts_handler))
        .route("/api/process/:pid/flight/start", post(start_diagnostic_flight_handler))
        .route("/api/process/:pid/flight/stop", post(stop_diagnostic_flight_handler))
        .route("/api/process/:pid/flight/status", get(get_diagnostic_flight_status_handler))
        .route("/api/dumps", get(list_dumps_handler))
        .route("/api/dumps/:filename/download", get(download_dump_handler))
        .route("/api/system/hardware", get(get_hardware_system_info_handler))
        .route("/api/system/details", get(get_system_details_handler))
        .route("/api/system/history", get(get_device_history_handler))
        .route("/api/sessions/import", post(import_session_handler).layer(axum::extract::DefaultBodyLimit::max(200 * 1024 * 1024)))
        .route("/ws", get(websocket_handler))
        .with_state(Arc::new(engine));

    let mut dist_candidates = vec![
        std::path::PathBuf::from("dist"),
        std::path::PathBuf::from("../frontend/dist"),
        std::path::PathBuf::from("frontend/dist"),
    ];

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(parent) = exe_path.parent() {
            dist_candidates.insert(0, parent.join("dist"));
        }
    }

    // Prefer the most recently built frontend so a stale copy (e.g. backend/dist) cannot shadow a fresh build
    let newest = dist_candidates
        .iter()
        .filter_map(|path| {
            let index_html = path.join("index.html");
            let modified = std::fs::metadata(&index_html).ok()?.modified().ok()?;
            (path.is_dir() && index_html.is_file()).then_some((modified, path.clone()))
        })
        .max_by_key(|(modified, _)| *modified);

    if let Some((_, path)) = newest {
        let index_html = path.join("index.html");
        let serve_dir = ServeDir::new(path).fallback(ServeFile::new(index_html));
        return api_router.fallback_service(serve_dir);
    }

    api_router
}

async fn health_check() -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "status": "healthy",
        "service": "tracebench_backend",
        "sampling_resolution_ms": 100,
        "version": env!("CARGO_PKG_VERSION")
    }))
}

async fn get_processes(
    State(engine): State<Arc<TelemetryEngine>>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    let procs = tokio::task::spawn_blocking(move || {
        engine.refresh_process_table();
        engine.list_processes()
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok(Json(serde_json::json!({ "processes": procs })))
}

async fn get_process_stack(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(pid): Path<u32>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    let stack = tokio::task::spawn_blocking(move || engine.get_detailed_process_stack(pid))
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    match stack {
        Some(stack) => Ok(Json(serde_json::json!({ "stack": stack }))),
        None => Err((
            StatusCode::NOT_FOUND,
            format!("Process with PID {} not found or inaccessible", pid),
        )),
    }
}

async fn get_process_icon(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(pid): Path<u32>,
) -> Result<impl IntoResponse, (StatusCode, String)> {
    if let Some(bytes) = engine.get_icon_for_pid(pid) {
        Ok((
            [
                (axum::http::header::CONTENT_TYPE, "image/bmp"),
                (axum::http::header::CACHE_CONTROL, "public, max-age=86400"),
            ],
            bytes,
        ))
    } else {
        Err((StatusCode::NOT_FOUND, "Icon not available".to_string()))
    }
}

#[derive(Deserialize)]
struct TelemetryHistoryQuery {
    pids: Option<String>,
}

async fn get_telemetry_history(
    State(engine): State<Arc<TelemetryEngine>>,
    Query(query): Query<TelemetryHistoryQuery>,
) -> Json<HashMap<u32, Vec<TelemetrySample>>> {
    let pids: Vec<u32> = query
        .pids
        .map(|s| {
            s.split(',')
                .filter_map(|p| p.trim().parse::<u32>().ok())
                .collect()
        })
        .unwrap_or_default();
    let history = engine.get_recent_history(&pids);
    Json(history)
}

#[derive(Deserialize)]
struct MonitorSelectRequest {
    pid: Option<u32>,
}

async fn select_monitored_process(
    State(engine): State<Arc<TelemetryEngine>>,
    Json(req): Json<MonitorSelectRequest>,
) -> Json<serde_json::Value> {
    engine.set_monitored_pid(req.pid);
    Json(serde_json::json!({ "monitored_pid": req.pid }))
}

#[derive(Deserialize)]
struct MonitorTargetsRequest {
    pids: Vec<u32>,
}

async fn set_monitored_targets(
    State(engine): State<Arc<TelemetryEngine>>,
    Json(req): Json<MonitorTargetsRequest>,
) -> Json<serde_json::Value> {
    engine.set_monitored_pids(req.pids.clone());
    Json(serde_json::json!({ "monitored_pids": req.pids }))
}

async fn start_session(
    State(engine): State<Arc<TelemetryEngine>>,
    Json(req): Json<StartSessionRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match engine.start_session(
        req.pid,
        req.session_name,
        req.variant_tag,
        req.version_string,
        req.description,
        req.test_purpose,
        req.test_conditions,
        req.user_metadata,
    ) {
        Ok(session) => Ok(Json(serde_json::json!({ "session": session }))),
        Err(e) => Err((StatusCode::BAD_REQUEST, e)),
    }
}

async fn stop_session(
    State(engine): State<Arc<TelemetryEngine>>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match engine.stop_session() {
        Ok(session) => Ok(Json(serde_json::json!({ "session": session }))),
        Err(e) => Err((StatusCode::BAD_REQUEST, e)),
    }
}

async fn get_active_session(
    State(engine): State<Arc<TelemetryEngine>>,
) -> Json<serde_json::Value> {
    let lock = engine.active_session.read();
    match *lock {
        Some(ref state) => Json(serde_json::json!({
            "is_active": true,
            "session": state.session,
            "target_pid": state.target_pid,
            "elapsed_ms": state.start_instant.elapsed().as_millis()
        })),
        None => Json(serde_json::json!({ "is_active": false })),
    }
}

async fn list_sessions(
    State(engine): State<Arc<TelemetryEngine>>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match engine.db.list_sessions() {
        Ok(sessions) => Ok(Json(serde_json::json!({ "sessions": sessions }))),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, format!("{:?}", e))),
    }
}

async fn get_session(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match engine.db.get_session(&id) {
        Ok(Some(session)) => Ok(Json(serde_json::json!({ "session": session }))),
        Ok(None) => Err((StatusCode::NOT_FOUND, "Session not found".to_string())),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, format!("{:?}", e))),
    }
}

async fn delete_session_handler(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match engine.db.delete_session(&id) {
        Ok(_) => Ok(Json(serde_json::json!({ "deleted": true, "session_id": id }))),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, format!("{:?}", e))),
    }
}

#[derive(Deserialize)]
struct SamplesQuery {
    start_ms: Option<i64>,
    end_ms: Option<i64>,
    downsample: Option<usize>,
}

async fn get_session_samples(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(id): Path<String>,
    Query(q): Query<SamplesQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match engine
        .db
        .get_samples(&id, q.start_ms, q.end_ms, q.downsample)
    {
        Ok(samples) => Ok(Json(serde_json::json!({ "samples": samples }))),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, format!("{:?}", e))),
    }
}

async fn update_session_metadata(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(id): Path<String>,
    Json(req): Json<UpdateMetadataRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match engine.db.update_session_metadata(&id, &req) {
        Ok(_) => Ok(Json(serde_json::json!({ "status": "updated" }))),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, format!("{:?}", e))),
    }
}

async fn add_annotation(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(id): Path<String>,
    Json(req): Json<AddAnnotationRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    let annotation_id = uuid::Uuid::new_v4().to_string();
    match engine.db.add_annotation(
        &annotation_id,
        &id,
        req.timestamp_ms,
        &req.label,
        req.details.as_deref(),
    ) {
        Ok(_) => Ok(Json(serde_json::json!({
            "annotation_id": annotation_id,
            "status": "created"
        }))),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, format!("{:?}", e))),
    }
}

async fn get_annotations(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match engine.db.get_annotations(&id) {
        Ok(annots) => Ok(Json(serde_json::json!({ "annotations": annots }))),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, format!("{:?}", e))),
    }
}

#[derive(Deserialize)]
struct CompareQuery {
    session_a: String,
    session_b: String,
}

async fn compare_endpoint(
    State(engine): State<Arc<TelemetryEngine>>,
    Query(q): Query<CompareQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match compare_sessions(&engine.db, &q.session_a, &q.session_b) {
        Ok(res) => Ok(Json(serde_json::json!({ "comparison": res }))),
        Err(e) => Err((StatusCode::BAD_REQUEST, e)),
    }
}

async fn websocket_handler(
    ws: WebSocketUpgrade,
    State(engine): State<Arc<TelemetryEngine>>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, engine))
}

#[derive(Deserialize)]
struct WatchMessage {
    #[serde(rename = "type")]
    kind: String,
    pids: Vec<u32>,
}

async fn handle_socket(mut socket: WebSocket, engine: Arc<TelemetryEngine>) {
    let mut sample_rx = engine.sample_broadcaster.subscribe();
    let mut proc_rx = engine.process_broadcaster.subscribe();
    let client = engine.register_client();
    // None until the tab says what it watches; such clients (scripts) receive everything
    let mut watch: Option<std::collections::HashSet<u32>> = None;

    loop {
        tokio::select! {
            Ok(sample) = sample_rx.recv() => {
                if watch.as_ref().is_some_and(|w| !w.contains(&sample.pid)) {
                    continue;
                }
                let payload = serde_json::json!({
                    "type": "telemetry_sample",
                    "data": sample
                });
                if socket.send(Message::Text(payload.to_string())).await.is_err() {
                    break;
                }
            }
            Ok(procs) = proc_rx.recv() => {
                let payload = serde_json::json!({
                    "type": "process_update",
                    "data": procs
                });
                if socket.send(Message::Text(payload.to_string())).await.is_err() {
                    break;
                }
            }
            msg = socket.recv() => match msg {
                Some(Ok(Message::Text(text))) => {
                    if let Ok(req) = serde_json::from_str::<WatchMessage>(&text) {
                        if req.kind == "watch" {
                            let pids: std::collections::HashSet<u32> = req.pids.into_iter().collect();
                            engine.set_client_watch(client, pids.clone());
                            watch = Some(pids);
                        }
                    }
                }
                Some(Ok(Message::Close(_))) | None => break,
                _ => {}
            }
        }
    }
    engine.drop_client(client);
}

#[derive(Deserialize)]
struct DumpQuery {
    #[serde(default)]
    full: bool,
}

async fn capture_process_dump_handler(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(pid): Path<u32>,
    Query(query): Query<DumpQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    // A full dump can take seconds; keep it off the sampler's worker threads
    let result = tokio::task::spawn_blocking(move || engine.capture_process_dump(pid, query.full))
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    match result {
        Ok(result) => Ok(Json(serde_json::to_value(result).unwrap())),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

async fn start_crash_watch_handler(Path(pid): Path<u32>) -> Result<Json<crate::diagnostics::CrashWatch>, (StatusCode, String)> {
    tokio::task::spawn_blocking(move || crate::diagnostics::start_crash_watch(pid))
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e))
}

async fn crash_watch_status_handler(Path(pid): Path<u32>) -> Json<Option<crate::diagnostics::CrashWatch>> {
    Json(crate::diagnostics::crash_watch_status(pid))
}

async fn stop_crash_watch_handler(Path(pid): Path<u32>) -> Json<Option<crate::diagnostics::CrashWatch>> {
    Json(crate::diagnostics::stop_crash_watch(pid))
}

async fn memory_snapshot_handler(Path(pid): Path<u32>) -> Result<Json<crate::diagnostics::MemorySnapshot>, (StatusCode, String)> {
    crate::diagnostics::memory_snapshot(pid).map(Json).map_err(|e| (StatusCode::BAD_REQUEST, e))
}

async fn process_facts_handler(Path(pid): Path<u32>) -> Result<Json<crate::diagnostics::procinfo::ProcessFacts>, (StatusCode, String)> {
    if !cfg!(windows) {
        return Err((StatusCode::NOT_FOUND, "Process statistics are only available on Windows.".to_string()));
    }
    crate::diagnostics::procinfo::process_facts(pid).map(Json).ok_or_else(|| (StatusCode::NOT_FOUND, format!("PID {pid} is not running.")))
}

async fn start_diagnostic_flight_handler(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(pid): Path<u32>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match engine.start_diagnostic_flight(pid) {
        Ok(msg) => Ok(Json(serde_json::json!({ "success": true, "message": msg }))),
        Err(e) => Err((StatusCode::BAD_REQUEST, e)),
    }
}

async fn stop_diagnostic_flight_handler(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(pid): Path<u32>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    match engine.stop_diagnostic_flight(pid) {
        Ok(pkg) => Ok(Json(serde_json::to_value(pkg).unwrap())),
        Err(e) => Err((StatusCode::BAD_REQUEST, e)),
    }
}

async fn get_diagnostic_flight_status_handler(
    State(engine): State<Arc<TelemetryEngine>>,
    Path(pid): Path<u32>,
) -> Json<serde_json::Value> {
    match engine.get_diagnostic_flight_status(pid) {
        Some((elapsed, count)) => Json(serde_json::json!({
            "recording": true,
            "elapsed_seconds": elapsed,
            "samples_collected": count,
        })),
        None => Json(serde_json::json!({ "recording": false })),
    }
}

async fn list_dumps_handler() -> Json<serde_json::Value> {
    let mut dumps = Vec::new();
    if let Ok(entries) = std::fs::read_dir("dumps") {
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.ends_with(".dmp") {
                        let created = meta
                            .created()
                            .or_else(|_| meta.modified())
                            .ok()
                            .and_then(|t| {
                                let duration = t.duration_since(std::time::UNIX_EPOCH).ok()?;
                                chrono::DateTime::from_timestamp(duration.as_secs() as i64, 0)
                            })
                            .map(|dt| dt.to_rfc3339())
                            .unwrap_or_default();

                        dumps.push(serde_json::json!({
                            "filename": name,
                            "size_bytes": meta.len(),
                            "created_at_iso": created,
                        }));
                    }
                }
            }
        }
    }
    // Sort newest first
    dumps.sort_by(|a, b| {
        let b_t = b.get("created_at_iso").and_then(|v| v.as_str()).unwrap_or("");
        let a_t = a.get("created_at_iso").and_then(|v| v.as_str()).unwrap_or("");
        b_t.cmp(a_t)
    });
    Json(serde_json::json!({ "dumps": dumps }))
}

async fn download_dump_handler(
    Path(filename): Path<String>,
) -> Result<impl IntoResponse, (StatusCode, String)> {
    let safe_filename = std::path::Path::new(&filename)
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| (StatusCode::BAD_REQUEST, "Invalid filename".to_string()))?;

    let path = std::path::Path::new("dumps").join(safe_filename);
    if !path.exists() {
        return Err((StatusCode::NOT_FOUND, "Dump file not found".to_string()));
    }

    let bytes = tokio::fs::read(&path)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let disposition = format!("attachment; filename=\"{}\"", safe_filename);
    let mut headers = axum::http::HeaderMap::new();
    headers.insert(
        axum::http::header::CONTENT_TYPE,
        axum::http::HeaderValue::from_static("application/octet-stream"),
    );
    if let Ok(val) = axum::http::HeaderValue::from_str(&disposition) {
        headers.insert(axum::http::header::CONTENT_DISPOSITION, val);
    }

    Ok((headers, bytes))
}

#[derive(Deserialize)]
struct HistoryQuery {
    #[serde(default)]
    since: i64,
}

async fn get_device_history_handler(
    State(engine): State<Arc<TelemetryEngine>>,
    Query(q): Query<HistoryQuery>,
) -> Json<Vec<crate::telemetry::details::DevicePoint>> {
    Json(engine.details.history_since(q.since))
}

#[derive(Deserialize)]
struct ImportRequest {
    benchmark_metadata: serde_json::Value,
    telemetry_samples: Vec<crate::models::TelemetrySample>,
}

async fn import_session_handler(
    State(engine): State<Arc<TelemetryEngine>>,
    Json(req): Json<ImportRequest>,
) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    tokio::task::spawn_blocking(move || engine.import_session(req.benchmark_metadata, req.telemetry_samples))
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .map(|session| Json(serde_json::json!({ "session": session })))
        .map_err(|e| (StatusCode::BAD_REQUEST, e))
}

async fn get_system_details_handler(
    State(engine): State<Arc<TelemetryEngine>>,
) -> Json<crate::telemetry::details::SystemDetails> {
    Json(engine.get_system_details())
}

async fn get_hardware_system_info_handler(
    State(engine): State<Arc<TelemetryEngine>>,
) -> Json<crate::models::HardwareSystemInfo> {
    Json(engine.get_hardware_system_info())
}
