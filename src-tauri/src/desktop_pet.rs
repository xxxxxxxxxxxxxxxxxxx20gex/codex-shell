use base64::{Engine, engine::general_purpose::STANDARD};
use std::{fs, io::Read, path::Path};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LIMIT: u64 = 256 * 1024;
const PET: &str = "desktop-pet";

fn read_pack(root: &Path) -> Result<Vec<String>, String> {
    let mut dir = root.to_path_buf();
    for part in ["plugins", "desktop-pets", "源码", "assets"] {
        dir.push(part);
        if !dir.try_exists().map_err(|e| e.to_string())? {
            return Ok(Vec::new());
        }
        if dir.is_symlink() || !dir.is_dir() {
            return Err("桌宠素材目录无效".into());
        }
    }
    let mut clips = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())?.take(128) {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path
            .extension()
            .is_none_or(|ext| !ext.eq_ignore_ascii_case("gif"))
            || !entry.file_type().map_err(|e| e.to_string())?.is_file()
        {
            continue;
        }
        let mut bytes = Vec::new();
        fs::File::open(&path)
            .and_then(|file| file.take(LIMIT + 1).read_to_end(&mut bytes))
            .map_err(|e| e.to_string())?;
        if bytes.len() < 14
            || bytes.len() as u64 > LIMIT
            || !matches!(&bytes[..6], b"GIF87a" | b"GIF89a")
            || !(1..=1024).contains(&u16::from_le_bytes([bytes[6], bytes[7]]))
            || !(1..=1024).contains(&u16::from_le_bytes([bytes[8], bytes[9]]))
        {
            continue;
        }
        clips.push((
            entry.file_name(),
            format!("data:image/gif;base64,{}", STANDARD.encode(bytes)),
        ));
        if clips.len() == 32 {
            break;
        }
    }
    clips.sort_by_key(|(name, _)| (name != "sleep.gif", name.clone()));
    Ok(clips.into_iter().map(|(_, url)| url).collect())
}

#[tauri::command]
pub async fn desktop_pet_clips(app: AppHandle) -> Result<Vec<String>, String> {
    let root = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || read_pack(&root))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_desktop_pet(window: WebviewWindow, visible: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("仅主窗口可设置桌宠".into());
    }
    let app = window.app_handle();
    if let Some(pet) = app.get_webview_window(PET) {
        return if visible { pet.show() } else { pet.destroy() }.map_err(|e| e.to_string());
    }
    if !visible {
        return Ok(());
    }
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("找不到显示器")?;
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    let x = (f64::from(area.position.x) + f64::from(area.size.width)) / scale - 184.;
    let y = (f64::from(area.position.y) + f64::from(area.size.height)) / scale - 164.;
    WebviewWindowBuilder::new(app, PET, WebviewUrl::App("index.html".into()))
        .title("栖舟桌宠")
        .inner_size(162., 140.)
        .position(x, y)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn close_with_main(window: &WebviewWindow) {
    let app = window.app_handle().clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed)
            && let Some(pet) = app.get_webview_window(PET)
        {
            let _ = pet.destroy();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn optional_pack_is_bounded_and_ignores_non_gifs() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        assert!(read_pack(root).unwrap().is_empty());
        let assets = root.join("plugins/desktop-pets/源码/assets");
        fs::create_dir_all(&assets).unwrap();
        let gif = STANDARD
            .decode("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==")
            .unwrap();
        fs::write(assets.join("fake.gif"), b"not a gif").unwrap();
        fs::write(assets.join("skip.js"), &gif).unwrap();
        let mut large = gif.clone();
        large.resize(LIMIT as usize + 1, 0);
        fs::write(assets.join("large.gif"), large).unwrap();
        assert!(read_pack(root).unwrap().is_empty());
        for i in 0..34 {
            fs::write(assets.join(format!("{i}.gif")), &gif).unwrap();
        }
        assert_eq!(read_pack(root).unwrap().len(), 32);
    }
}
