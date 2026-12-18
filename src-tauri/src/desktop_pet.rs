use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use std::{fs, io, io::Read, path::Path};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

mod collection;
mod gif_data;
mod library;
mod media;
mod menu;
use gif_data::valid_header;

const LIMIT: u64 = 256 * 1024;
const PET: &str = "desktop-pet";
const GIF_PREFIX: &str = "data:image/gif;base64,";

const BUNDLED: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/pet_clips.rs"));

#[derive(Serialize, Debug, PartialEq)]
pub struct Clip {
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tag: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    duplicate: bool,
}

// Stop after the first match when reading a single clip; listing and hashing visit the full pack.
fn scan_pack(
    root: &Path,
    mut visit: impl FnMut(&fs::DirEntry, [u8; 10], fs::File) -> io::Result<bool>,
) -> Result<usize, String> {
    let mut dir = root.to_path_buf();
    for part in ["plugins", "desktop-pets", "源码", "assets"] {
        dir.push(part);
        if !dir.try_exists().map_err(|e| e.to_string())? {
            return Ok(0);
        }
        if library::linked(&dir.symlink_metadata().map_err(|e| e.to_string())?) || !dir.is_dir() {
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
        count += 1;
        if !visit(&entry, header, file).map_err(|e| e.to_string())? || count == 32 {
            break;
        }
    }
    Ok(count)
}

fn count_pack(root: &Path) -> Result<usize, String> {
    Ok(BUNDLED.len() + scan_pack(root, |_, _, _| Ok(true))? + library::count(root)?)
}

fn read_pack(root: &Path) -> Result<Vec<Clip>, String> {
    let mut clips = Vec::new();
    scan_pack(root, |entry, _, _| {
        let name = entry
            .path()
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        clips.push(Clip {
            name,
            label: None,
            tag: None,
            duplicate: false,
        });
        Ok(true)
    })?;
    clips.sort_by(|a, b| (a.name != "sleep", &a.name).cmp(&(b.name != "sleep", &b.name)));
    // Tags contain slashes and cannot collide with a flat asset filename or custom ID.
    clips.splice(
        0..0,
        BUNDLED.iter().map(|&(tag, _)| Clip {
            name: tag.to_owned(),
            label: None,
            tag: Some(tag.to_owned()),
            duplicate: false,
        }),
    );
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
    let y = (f64::from(area.position.y) + f64::from(area.size.height)) / scale - 147.;
    WebviewWindowBuilder::new(app, PET, WebviewUrl::App("index.html".into()))
        .title("栖舟桌宠")
        .inner_size(162., 123.)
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
            media::clip_media,
            count,
            library::edit_library,
            menu::show_menu,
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
    use base64::Engine;

    #[test]
    fn clean_install_has_the_whole_curated_pack() {
        let tmp = tempfile::tempdir().unwrap();
        let clips = read_pack(tmp.path()).unwrap();
        assert_eq!(clips.len(), 72);
        assert_eq!(count_pack(tmp.path()).unwrap(), clips.len());
        assert_eq!(collection::originals(tmp.path()).unwrap().len(), clips.len());
        for (clip, &(tag, _)) in clips.iter().zip(BUNDLED) {
            assert_eq!(clip.name, tag);
            assert_eq!(clip.tag.as_deref(), Some(tag));
            assert!(clip.label.is_none());
        }
    }

    #[test]
    fn optional_pack_is_bounded_and_ignores_non_gifs() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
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
        assert_eq!(read_pack(root).unwrap().len(), BUNDLED.len());
        assert_eq!(count_pack(root).unwrap(), BUNDLED.len());
        fs::write(assets.join("sleep.gif"), &gif).unwrap();
        let mut other = gif.clone();
        other[13] = 255;
        fs::write(assets.join("a.GIF"), &other).unwrap();
        assert_eq!(count_pack(root).unwrap(), BUNDLED.len() + 2);
        assert_eq!(
            read_pack(root).unwrap()[BUNDLED.len()..],
            [
                Clip {
                    name: "sleep".into(),
                    label: None,
                    tag: None,
                    duplicate: false,
                },
                Clip {
                    name: "a".into(),
                    label: None,
                    tag: None,
                    duplicate: false,
                }
            ]
        );
        for i in 0..34 {
            fs::write(assets.join(format!("{i}.gif")), &gif).unwrap();
        }
        assert_eq!(read_pack(root).unwrap().len(), BUNDLED.len() + 32);
        assert_eq!(count_pack(root).unwrap(), BUNDLED.len() + 32);
    }
}
