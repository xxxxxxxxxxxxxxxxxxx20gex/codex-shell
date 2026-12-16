use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Serialize;
use std::{fs, io, io::Read, path::Path};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

mod library;

const LIMIT: u64 = 256 * 1024;
const PET: &str = "desktop-pet";
const GIF_PREFIX: &str = "data:image/gif;base64,";

#[derive(Serialize, Debug, PartialEq)]
pub struct Clip {
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<String>,
    src: String,
}

fn valid_header(bytes: &[u8]) -> bool {
    bytes.len() >= 10
        && matches!(&bytes[..6], b"GIF87a" | b"GIF89a")
        && (1..=1024).contains(&u16::from_le_bytes([bytes[6], bytes[7]]))
        && (1..=1024).contains(&u16::from_le_bytes([bytes[8], bytes[9]]))
}

fn scan_pack(
    root: &Path,
    mut accept: impl FnMut(&fs::DirEntry, [u8; 10], fs::File) -> io::Result<bool>,
) -> Result<usize, String> {
    let mut dir = root.to_path_buf();
    for part in ["plugins", "desktop-pets", "源码", "assets"] {
        dir.push(part);
        if !dir.try_exists().map_err(|e| e.to_string())? {
            return Ok(0);
        }
        if dir.is_symlink() || !dir.is_dir() {
            return Err("桌宠素材目录无效".into());
        }
    }
    let mut count = 0;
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
        let mut file = fs::File::open(&path).map_err(|e| e.to_string())?;
        if !(14..=LIMIT).contains(&file.metadata().map_err(|e| e.to_string())?.len()) {
            continue;
        }
        let mut header = [0; 10];
        file.read_exact(&mut header).map_err(|e| e.to_string())?;
        if !valid_header(&header) {
            continue;
        }
        if !accept(&entry, header, file).map_err(|e| e.to_string())? {
            continue;
        }
        count += 1;
        if count == 32 {
            break;
        }
    }
    Ok(count)
}

fn count_pack(root: &Path) -> Result<usize, String> {
    Ok(scan_pack(root, |_, _, _| Ok(true))? + library::count(root)?)
}

fn read_pack(root: &Path) -> Result<Vec<Clip>, String> {
    let mut clips = Vec::new();
    scan_pack(root, |entry, header, file| {
        let mut bytes = header.to_vec();
        file.take(LIMIT + 1 - header.len() as u64)
            .read_to_end(&mut bytes)?;
        if !(14..=LIMIT as usize).contains(&bytes.len()) {
            return Ok(false);
        }
        let src = format!("{GIF_PREFIX}{}", STANDARD.encode(bytes));
        let name = entry
            .path()
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        clips.push(Clip {
            name,
            label: None,
            src,
        });
        Ok(true)
    })?;
    clips.sort_by(|a, b| (a.name != "sleep", &a.name).cmp(&(b.name != "sleep", &b.name)));
    clips.extend(library::read(root)?);
    Ok(clips)
}

#[tauri::command]
async fn count(app: AppHandle) -> Result<usize, String> {
    let root = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || count_pack(&root))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn clips(app: AppHandle) -> Result<Vec<Clip>, String> {
    let root = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || read_pack(&root))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn set_visible(window: WebviewWindow, visible: bool) -> Result<(), String> {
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

pub fn init() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new(PET)
        .invoke_handler(tauri::generate_handler![
            clips,
            count,
            library::edit_library,
            set_visible
        ])
        .on_event(|app, event| {
            if let tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::Destroyed,
                ..
            } = event
                && label == "main"
                && let Some(pet) = app.get_webview_window(PET)
                && let Err(error) = pet.destroy()
            {
                eprintln!("桌宠窗口关闭失败：{error}");
            }
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn optional_pack_is_bounded_and_ignores_non_gifs() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        assert!(read_pack(root).unwrap().is_empty());
        assert_eq!(count_pack(root).unwrap(), 0);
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
        let mut invalid = gif.clone();
        invalid[6..8].copy_from_slice(&1025u16.to_le_bytes());
        fs::write(assets.join("invalid.gif"), invalid).unwrap();
        assert!(read_pack(root).unwrap().is_empty());
        assert_eq!(count_pack(root).unwrap(), 0);
        fs::write(assets.join("sleep.gif"), &gif).unwrap();
        let mut other = gif.clone();
        other[13] = 255;
        fs::write(assets.join("a.GIF"), &other).unwrap();
        assert_eq!(count_pack(root).unwrap(), 2);
        assert_eq!(
            read_pack(root).unwrap(),
            [
                Clip {
                    name: "sleep".into(),
                    label: None,
                    src: format!("{GIF_PREFIX}{}", STANDARD.encode(&gif))
                },
                Clip {
                    name: "a".into(),
                    label: None,
                    src: format!("{GIF_PREFIX}{}", STANDARD.encode(&other))
                }
            ]
        );
        for i in 0..34 {
            fs::write(assets.join(format!("{i}.gif")), &gif).unwrap();
        }
        assert_eq!(read_pack(root).unwrap().len(), 32);
        assert_eq!(count_pack(root).unwrap(), 32);
    }
}
