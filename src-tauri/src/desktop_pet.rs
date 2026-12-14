use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use std::{fs, io, io::Read, path::Path};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LIMIT: u64 = 256 * 1024;
const PET: &str = "desktop-pet";
const CUSTOM: &str = "desktop-pet-custom.json";
const GIF_PREFIX: &str = "data:image/gif;base64,";

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Clip {
    name: String,
    src: String,
}

fn valid_header(bytes: &[u8]) -> bool {
    bytes.len() >= 10
        && matches!(&bytes[..6], b"GIF87a" | b"GIF89a")
        && (1..=1024).contains(&u16::from_le_bytes([bytes[6], bytes[7]]))
        && (1..=1024).contains(&u16::from_le_bytes([bytes[8], bytes[9]]))
}

fn validate_custom(clips: &[Clip]) -> Result<(), String> {
    if !(1..=32).contains(&clips.len()) {
        return Err("请选择 1–32 个 GIF".into());
    }
    let mut names = std::collections::HashSet::new();
    for clip in clips {
        if clip.name.trim().is_empty()
            || clip.name.chars().count() > 80
            || clip.name.chars().any(char::is_control)
            || !names.insert(clip.name.to_lowercase())
        {
            return Err("表情名称无效或重复".into());
        }
        let data = clip
            .src
            .strip_prefix(GIF_PREFIX)
            .filter(|s| s.len() <= (LIMIT as usize).div_ceil(3) * 4)
            .ok_or("仅支持 256 KiB 以内的 GIF")?;
        let bytes = STANDARD.decode(data).map_err(|_| "GIF 编码无效")?;
        if !(14..=LIMIT as usize).contains(&bytes.len()) || !valid_header(&bytes) {
            return Err("GIF 无效、过大或尺寸超过 1024 像素".into());
        }
    }
    Ok(())
}

fn save_custom(root: &Path, clips: &[Clip]) -> Result<(), String> {
    validate_custom(clips)?;
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let mut staged = tempfile::NamedTempFile::new_in(root).map_err(|e| e.to_string())?;
    serde_json::to_writer(&mut staged, clips).map_err(|e| e.to_string())?;
    staged
        .persist(root.join(CUSTOM))
        .map_err(|e| e.error.to_string())?;
    Ok(())
}

fn read_custom(root: &Path) -> Result<Vec<Clip>, String> {
    let path = root.join(CUSTOM);
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(vec![]);
    }
    if path.is_symlink() || !path.is_file() {
        return Err("自定义表情包文件无效".into());
    }
    let file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut data = Vec::new();
    file.take(12 * 1024 * 1024)
        .read_to_end(&mut data)
        .map_err(|e| e.to_string())?;
    if data.len() >= 12 * 1024 * 1024 {
        return Err("自定义表情包过大".into());
    }
    let clips: Vec<Clip> = serde_json::from_slice(&data).map_err(|e| e.to_string())?;
    validate_custom(&clips)?;
    Ok(clips)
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
    scan_pack(root, |_, _, _| Ok(true))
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
        clips.push(Clip { name, src });
        Ok(true)
    })?;
    clips.sort_by(|a, b| (a.name != "sleep", &a.name).cmp(&(b.name != "sleep", &b.name)));
    Ok(clips)
}

#[tauri::command]
pub async fn desktop_pet_count(app: AppHandle) -> Result<usize, String> {
    let root = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || count_pack(&root))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn desktop_pet_clips(app: AppHandle, custom: bool) -> Result<Vec<Clip>, String> {
    let root = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        if custom {
            read_custom(&root)
        } else {
            read_pack(&root)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_desktop_pet_pack(window: WebviewWindow, clips: Vec<Clip>) -> Result<(), String> {
    if window.label() != "main" {
        return Err("仅主窗口可导入桌宠".into());
    }
    let root = window
        .app_handle()
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || save_custom(&root, &clips))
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
                    src: format!("{GIF_PREFIX}{}", STANDARD.encode(&gif))
                },
                Clip {
                    name: "a".into(),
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

    #[test]
    fn rejected_import_keeps_last_pack_and_never_writes_the_source_directory() {
        let root = tempfile::tempdir().unwrap();
        let clip = |name: &str| Clip {
            name: name.into(),
            src: format!("{GIF_PREFIX}R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="),
        };
        assert!(read_custom(root.path()).unwrap().is_empty());
        save_custom(root.path(), &[clip("原图")]).unwrap();
        assert!(save_custom(root.path(), &[clip("A"), clip("a")]).is_err());
        assert!(
            save_custom(
                root.path(),
                &[Clip {
                    name: "图".into(),
                    src: "https://invalid".into()
                }]
            )
            .is_err()
        );
        assert!(save_custom(root.path(), &[]).is_err());
        assert_eq!(read_custom(root.path()).unwrap(), [clip("原图")]);
        assert!(!root.path().join("plugins").exists());
    }
}
