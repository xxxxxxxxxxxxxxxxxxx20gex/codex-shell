use std::sync::Arc;
use tauri::{Manager, Resource, ResourceId, Webview};
use tauri_plugin_updater::Update;

// Keep signed bytes paired with their original updater; JS only sees a handle.
struct VerifiedUpdate {
    update: Arc<Update>,
    bytes: Vec<u8>,
}

impl Resource for VerifiedUpdate {}

#[tauri::command]
pub async fn download_update(webview: Webview, rid: ResourceId) -> Result<ResourceId, String> {
    if webview.label() != "main" {
        return Err("只能从主窗口下载更新".into());
    }
    let update = webview
        .resources_table()
        .get::<Update>(rid)
        .map_err(|e| e.to_string())?;
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    Ok(webview
        .resources_table()
        .add(VerifiedUpdate { update, bytes }))
}

#[tauri::command]
pub async fn install_update(webview: Webview, rid: ResourceId) -> Result<(), String> {
    if webview.label() != "main" {
        return Err("只能从主窗口安装更新".into());
    }
    let package = webview
        .resources_table()
        .get::<VerifiedUpdate>(rid)
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        webview.state::<crate::AppServerState>().shutdown(|| {
            package.update.install(&package.bytes).map_err(|error| {
                // Updater hides windows before ShellExecuteW, which can still fail.
                #[cfg(windows)]
                crate::window_tray::restore(webview.app_handle());
                error.to_string()
            })
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
