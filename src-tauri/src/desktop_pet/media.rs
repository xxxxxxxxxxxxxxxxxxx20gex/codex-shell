use super::{GIF_PREFIX, LIMIT, STANDARD, gif_data::inspect, library, scan_pack};
use base64::Engine;
use serde::Serialize;
use std::{io::Read, path::Path};
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Media {
    src: String,
    duration_ms: u32,
}

fn read(root: &Path, name: &str, poster: bool) -> Result<Media, String> {
    let mut bytes = Vec::new();
    if let Some((_, data)) = super::BUNDLED.iter().find(|(tag, _)| *tag == name) {
        bytes.extend_from_slice(data);
    } else if name.starts_with("custom:") {
        bytes = library::bytes(root, name)?;
    } else {
        // Match an enumerated entry. The renderer never supplies a filesystem path.
        scan_pack(root, |entry, header, file| {
            if entry.path().file_stem().and_then(|s| s.to_str()) != Some(name) {
                return Ok(true);
            }
            bytes.extend_from_slice(&header);
            file.take(LIMIT + 1 - header.len() as u64)
                .read_to_end(&mut bytes)?;
            Ok(false)
        })?;
        if bytes.is_empty() || bytes.len() > LIMIT as usize {
            return Err("原版表情已失效".into());
        }
    }
    let (duration_ms, thumb) = inspect(&bytes, poster)?;
    Ok(Media {
        src: format!(
            "{GIF_PREFIX}{}",
            STANDARD.encode(if poster { thumb } else { bytes })
        ),
        duration_ms,
    })
}

#[tauri::command]
pub async fn clip_media(app: AppHandle, name: String, poster: bool) -> Result<Media, String> {
    let root = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || read(&root, &name, poster))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bundled_clips_support_playback_and_gallery_posters_without_local_files() {
        let root = tempfile::tempdir().unwrap();
        for &(tag, data) in super::super::BUNDLED {
            let clip = read(root.path(), tag, false).unwrap();
            assert!(clip.duration_ms > 0, "{tag}");
            assert_eq!(
                clip.src.strip_prefix(GIF_PREFIX).unwrap(),
                STANDARD.encode(data)
            );
            let poster = read(root.path(), tag, true).unwrap();
            let still = STANDARD
                .decode(poster.src.strip_prefix(GIF_PREFIX).unwrap())
                .unwrap();
            assert_eq!(inspect(&still, false).unwrap().0, 0, "{tag}");
        }
    }

    #[test]
    fn preserves_animation_but_sends_a_single_static_poster() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("plugins/desktop-pets/源码/assets");
        std::fs::create_dir_all(&dir).unwrap();
        let source = "R0lGODlhAgACAIEAAAAA/wAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAEgAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBEgABACwAAAAAAgACAIH///8AAAAAAAAAAAAIBgABCAQQEAA7";
        std::fs::write(dir.join("rest.gif"), STANDARD.decode(source).unwrap()).unwrap();
        let original = read(root.path(), "rest", false).unwrap();
        assert_eq!(original.duration_ms, 360);
        assert_eq!(original.src, format!("{GIF_PREFIX}{source}"));
        let poster = read(root.path(), "rest", true).unwrap();
        let data = STANDARD
            .decode(poster.src.strip_prefix(GIF_PREFIX).unwrap())
            .unwrap();
        assert_eq!(inspect(&data, false).unwrap().0, 0);
        assert!(read(root.path(), "../rest", false).is_err());
    }
}
