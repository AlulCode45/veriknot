use anyhow::Result;
use axum::{routing::get, Json, Router};
use serde_json::{json, Value};
use std::net::SocketAddr;
use tokio::net::TcpListener;

async fn health() -> Json<Value> {
    Json(json!({
        "status": "ok",
        "service": "veriknot",
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

/// Build the Axum router for VeriKnot API and embedded Web UI.
pub fn build_router() -> Router {
    Router::new().route("/api/v1/health", get(health))
}

/// Start the HTTP server on the given socket address.
pub async fn serve(addr: SocketAddr) -> Result<()> {
    let listener = TcpListener::bind(addr).await?;
    tracing::info!("VeriKnot server listening on http://{}", addr);
    axum::serve(listener, build_router()).await?;
    Ok(())
}
