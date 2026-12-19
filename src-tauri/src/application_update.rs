use futures_util::future::{AbortHandle, Abortable};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{Read, Seek, Write},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Manager, Resource, ResourceId, Webview, ipc::Channel};
use tauri_plugin_updater::Update;

#[derive(Default)]
pub struct DownloadState(Mutex<Option<(ResourceId, AbortHandle)>>);

impl DownloadState {
    fn cancel(&self, rid: ResourceId) -> Result<(), String> {
        let active = self.0.lock().map_err(|e| e.to_string())?;
        if let Some((_, handle)) = active.as_ref().filter(|(id, _)| *id == rid) {
            handle.abort();
        }
        Ok(())
    }
}

// Keep the verified installer off the heap while waiting for user confirmation.
// Recheck the exact bytes before handing them to the original updater.
struct VerifiedUpdate {
    update: Arc<Update>,
    file: File,
    digest: [u8; 32],
}

impl Resource for VerifiedUpdate {}

fn stage(bytes: &[u8]) -> std::io::Result<File> {
    let mut file = tempfile::tempfile()?;
    file.write_all(bytes)?;
    file.rewind()?;
    Ok(file)
}

fn read_verified(mut file: &File, digest: &[u8; 32]) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if Sha256::digest(&bytes)[..] != digest[..] {
        return Err("更新包已变化，请重新下载".into());
    }
    Ok(bytes)
}

#[tauri::command]
pub fn cancel_update(webview: Webview, rid: ResourceId) -> Result<(), String> {
    if webview.label() != "main" {
        return Err("只能从主窗口取消更新".into());
    }
    webview.state::<DownloadState>().cancel(rid)
}

#[tauri::command]
pub async fn download_update(
    webview: Webview,
    rid: ResourceId,
    on_progress: Channel<(u64, Option<u64>)>,
) -> Result<ResourceId, String> {
    if webview.label() != "main" {
        return Err("只能从主窗口下载更新".into());
    }
    let update = webview
        .resources_table()
        .get::<Update>(rid)
        .map_err(|e| e.to_string())?;
    let state = webview.state::<DownloadState>();
    let (handle, registration) = AbortHandle::new_pair();
    {
        let mut active = state.0.lock().map_err(|e| e.to_string())?;
        if active.is_some() {
            return Err("已有更新正在下载".into());
        }
        *active = Some((rid, handle));
    }
    let mut request = (*update).clone();
    request.timeout = Some(Duration::from_secs(15 * 60));
    let mut received = 0;
    let mut last = Instant::now();
    let download = request.download(
        |chunk, total| {
            received += chunk as u64;
            if last.elapsed() >= Duration::from_millis(250) || total == Some(received) {
                let _ = on_progress.send((received, total));
                last = Instant::now();
            }
        },
        || {},
    );
    let result = Abortable::new(download, registration).await;
    *state.0.lock().map_err(|e| e.to_string())? = None;
    let bytes = result
        .map_err(|_| "已取消下载")?
        .map_err(|e| e.to_string())?;
    let package = tauri::async_runtime::spawn_blocking(move || {
        let digest = Sha256::digest(&bytes).into();
        stage(&bytes).map(|file| VerifiedUpdate {
            update,
            file,
            digest,
        })
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    Ok(webview.resources_table().add(package))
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
        let bytes = read_verified(&package.file, &package.digest)?;
        webview.state::<crate::AppServerState>().shutdown(|| {
            package.update.install(&bytes).map_err(|error| {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancellation_only_affects_matching_download() {
        let (handle, _) = AbortHandle::new_pair();
        let state = DownloadState(Mutex::new(Some((5, handle.clone()))));
        state.cancel(4).unwrap();
        assert!(!handle.is_aborted());
        state.cancel(5).unwrap();
        assert!(handle.is_aborted());
    }

    #[test]
    fn only_staged_bytes_matching_the_verified_download_can_install() {
        let digest = Sha256::digest(b"verified").into();
        assert_eq!(
            read_verified(&stage(b"verified").unwrap(), &digest).unwrap(),
            b"verified"
        );
        assert!(read_verified(&stage(b"changed").unwrap(), &digest).is_err());
    }
}
