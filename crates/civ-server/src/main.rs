use std::net::{Ipv4Addr, SocketAddr};
use std::process::ExitCode;

use civ_server::{Server, Settings};

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(_) => std::future::pending::<()>().await,
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

#[tokio::main]
async fn main() -> ExitCode {
    let settings = match Settings::from_env() {
        Ok(settings) => settings,
        Err(error) => {
            eprintln!("civ-server: {error}");
            return ExitCode::FAILURE;
        }
    };
    let address = SocketAddr::from((Ipv4Addr::UNSPECIFIED, settings.port));
    let listener = match tokio::net::TcpListener::bind(address).await {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("civ-server: cannot listen on {address}: {error}");
            return ExitCode::FAILURE;
        }
    };
    eprintln!(
        "civ-server: listening on {address} (map {}, mode {}, seed {}, {} ticks/s, public url {}, trusted proxy hops {})",
        civ_server::settings::map_label(&settings),
        settings.mode.as_str(),
        settings.seed,
        settings.ticks_per_second,
        settings.public_url,
        settings.trusted_proxy_hops
    );
    eprintln!(
        "civ-server: cost guard: {} MB a day of egress (UTC), at most {} spectators, spectators idle out after {} min",
        settings.egress_budget_mb_per_day,
        settings.max_spectators,
        settings.spectator_idle.as_secs() / 60
    );
    eprintln!(
        "civ-server: agents doze after {} min quiet and keep their token {} h; act answers within {} ms; \
         egress usage is logged every {} min",
        settings.idle_timeout.as_secs() / 60,
        settings.dormant_ttl.as_secs() / 3600,
        settings.act_wait.as_millis(),
        civ_server::sim::REPORT_PERIOD.as_secs() / 60
    );
    if !settings.public_url_configured {
        eprintln!(
            "civ-server: warning: PUBLIC_URL is not set, so /join.txt and the banner point agents at {}. \
             Set PUBLIC_URL to the address agents and spectators use, for example https://civ.example.org",
            settings.public_url
        );
    }
    if !settings.passport_key_configured {
        eprintln!(
            "civ-server: warning: PASSPORT_KEY is not set, so passports are signed with a random key that changes on every \
             restart and every passport issued before a restart stops verifying. Set PASSPORT_KEY to at least \
             {} characters, for example the output of `openssl rand -hex 32`",
            civ_server::settings::MIN_PASSPORT_KEY_LEN
        );
    }
    let server = Server::start(settings);
    let app = server.router();
    let stopper = server.shutdown.clone();
    civ_server::serve(listener, app, server.connection_limits(), async move {
        shutdown_signal().await;
        let _ = stopper.send(true);
    })
    .await;
    server.stop();
    eprintln!("civ-server: stopped");
    ExitCode::SUCCESS
}
