mod comparison;
mod db;
mod details;
mod diagnostics;
mod models;
mod procinfo;
mod proctree;
mod routes;
mod telemetry;

use db::Database;
use routes::create_router;
use std::net::SocketAddr;
use telemetry::TelemetryEngine;
use tower_http::cors::{Any, CorsLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

// Two workers are plenty for a 10 Hz sampler and a local API; more only add idle wake-ups
#[tokio::main(worker_threads = 2)]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "tracebench_backend=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    println!("===========================================================");
    println!("  TRACEBENCH {} - 100ms Telemetry Standard", env!("CARGO_PKG_VERSION"));
    println!("===========================================================");

    // Installed and portable copies are named TraceBench.exe and keep their data beside it
    if let Ok(exe) = std::env::current_exe() {
        if exe.file_name().is_some_and(|n| n.eq_ignore_ascii_case("TraceBench.exe")) {
            if let Some(dir) = exe.parent() {
                std::env::set_current_dir(dir)?;
            }
        }
    }

    let port: u16 = std::env::var("TRACEBENCH_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(4820);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let args: Vec<String> = std::env::args().collect();
    let no_open = args.iter().any(|a| a == "--no-open" || a == "-n");

    // Claim the port before touching the database: a second launch only shows the running instance
    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(listener) => listener,
        Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
            println!("[HTTP/WS] http://{addr} is already in use; TraceBench is probably running.");
            if !no_open {
                open_browser(port);
            }
            return Ok(());
        }
        Err(e) => return Err(e.into()),
    };

    let db_path = "tracebench.db";
    let db = Database::new(db_path)?;
    println!("[DB] SQLite initialized in WAL mode at '{}'", db_path);

    let engine = TelemetryEngine::new(db);
    println!("[TELEMETRY] 100ms native OS poller & process watcher active");

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = create_router(engine).layer(cors);

    println!("[HTTP/WS] Server listening on http://{}", addr);
    if !no_open {
        open_browser(port);
    }

    axum::serve(listener, app).await?;

    Ok(())
}

fn open_browser(port: u16) {
    let url = format!("http://127.0.0.1:{port}");
    #[cfg(windows)]
    let _ = std::process::Command::new("cmd").args(["/C", "start", url.as_str()]).spawn();
    #[cfg(target_os = "linux")]
    let _ = std::process::Command::new("xdg-open").arg(&url).spawn();
}
