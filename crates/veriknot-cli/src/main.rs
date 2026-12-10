use anyhow::Result;
use clap::{Parser, Subcommand};
use std::net::SocketAddr;
use std::path::PathBuf;
use tracing_subscriber::EnvFilter;

#[derive(Parser)]
#[command(
    name = "veriknot",
    version,
    about = "Scheduled Visual AAA Testing & Synthetic Monitoring CLI"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Start the VeriKnot Web UI, API server, and Cron scheduler
    Serve {
        #[arg(long, default_value = "127.0.0.1")]
        host: String,
        #[arg(long, default_value_t = 8080)]
        port: u16,
    },
    /// Execute a .veriknot.yaml flow once from the terminal or CI
    Run {
        file: PathBuf,
        #[arg(long)]
        json: bool,
    },
    /// Validate a .veriknot.yaml flow schema and DAG without executing
    Validate { file: PathBuf },
}

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env().add_directive("info".parse()?))
        .init();

    let cli = Cli::parse();

    match cli.command {
        Commands::Serve { host, port } => {
            let addr: SocketAddr = format!("{host}:{port}").parse()?;
            veriknot_server::serve(addr).await?;
        }
        Commands::Run { file, json } => {
            println!(
                "[veriknot] runner not yet wired (file: {}, json: {json}) — coming in Step 2",
                file.display()
            );
        }
        Commands::Validate { file } => {
            println!(
                "[veriknot] validator not yet wired (file: {}) — coming in Step 2",
                file.display()
            );
        }
    }

    Ok(())
}
