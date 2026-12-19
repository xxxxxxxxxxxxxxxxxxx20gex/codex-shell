use super::*;
use crate::config::ModelSettings;

// Explicitly opt-in: do not load or migrate the user's settings during normal tests.
#[test]
#[ignore = "uses the explicitly named active Windows channel"]
fn probe_named_gateway() -> Result<(), String> {
    let name = std::env::var("XIZHOU_PROBE_CHANNEL").map_err(|_| "Missing channel name")?;
    let root = std::env::var_os("APPDATA").ok_or("AppData not available")?;
    let path = std::path::PathBuf::from(root).join("com.codexshell.desktop/settings.json");
    let settings: ModelSettings =
        serde_json::from_slice(&std::fs::read(path).map_err(|_| "Cannot load settings")?)
            .map_err(|_| "Invalid settings")?;
    let channel = settings
        .active_channel()
        .filter(|c| c.name == name)
        .ok_or("Active channel mismatch")?;
    let endpoint = models_endpoint(&channel.base_url)?;
    if !endpoint.starts_with("https://") {
        return Err("HTTPS required".into());
    }
    let key =
        crate::credentials::read_channel_secret(&channel.id)?.ok_or("No channel credential")?;
    let report = tauri::async_runtime::block_on(fetch_directory(endpoint, &key))
        .map_err(|_| "Directory request failed")?;
    println!("status={} models={:?}", report.status, report.model_count);
    report.model_count.ok_or("Invalid model response")?;
    if let Ok(id) = std::env::var("XIZHOU_PROBE_MODEL") {
        use crate::config::gateway::{ModelRoute, Protocol};
        if !report.models.iter().any(|m| m.id == id && !m.tool_only) {
            return Err("Model not listed".into());
        }
        let mut probe = channel.clone();
        let protocol = match std::env::var("XIZHOU_PROBE_PROTOCOL").as_deref() {
            Ok("responses") => Protocol::Responses,
            Ok("chat") => Protocol::Chat,
            Ok("claude") => Protocol::Claude,
            Ok("gemini") => Protocol::Gemini,
            _ => return Err("Choose a probe protocol".into()),
        };
        probe.catalog = crate::config::ChannelCatalog::Gateway {
            models: vec![
                ModelRoute {
                    id: id.clone(),
                    protocol,
                },
                ModelRoute {
                    id: "probe-unused".into(),
                    protocol: Protocol::Chat,
                },
            ],
        };
        let executable = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries/xizhou-bridge-x86_64-pc-windows-msvc.exe");
        let local = crate::app_server::bridge::Bridge::launch(&executable, &probe, &key)?
            .ok_or("No bridge")?;
        tauri::async_runtime::block_on(async {
            let client = reqwest::Client::builder()
                .no_proxy()
                .timeout(Duration::from_secs(45))
                .redirect(reqwest::redirect::Policy::none())
                .retry(reqwest::retry::never())
                .build()
                .map_err(|_| "Client unavailable")?;
            let mut response = client
                .post(format!("{}/responses", local.base_url))
                .bearer_auth(&local.token)
                .json(&serde_json::json!({
                    "model": id,
                    "input": [{"role":"user","content":[{"type":"input_text","text":"Answer only OK."}]}],
                    "store": false, "stream": true, "max_output_tokens": 96
                }))
                .send().await.map_err(|_| "Request failed")?;
            println!("probe status={}", response.status().as_u16());
            if !response.status().is_success() {
                return Err("Upstream rejected request");
            }
            let mut data = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(|_| "Stream failed")? {
                data.extend_from_slice(&chunk);
                if data.len() > 128 * 1024 {
                    return Err("Stream too large");
                }
            }
            let text = std::str::from_utf8(&data).map_err(|_| "Not UTF-8")?;
            if !text.contains("response.completed") || !text.contains("OK") {
                return Err("No completed text response");
            }
            println!("Live stream completed with expected text");
            Ok(())
        })?;
    }
    Ok(())
}
