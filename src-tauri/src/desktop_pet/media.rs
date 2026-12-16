use super::{GIF_PREFIX, LIMIT, STANDARD, library, scan_pack, valid_header};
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

// Read the original palette and frame delays. Only gallery posters are re-encoded.
pub(super) fn inspect(data: &[u8], poster: bool) -> Result<(u32, Vec<u8>), String> {
    if !valid_header(data) {
        return Err("请使用宽高不超过 1024 像素的有效 GIF".into());
    }
    let mut options = gif::DecodeOptions::new();
    options.check_frame_consistency(true);
    let mut decoder = options.read_info(data).map_err(|_| "GIF 无法解码")?;
    let (w, h) = (decoder.width(), decoder.height());
    let palette = decoder.global_palette().unwrap_or_default().to_vec();
    let area = u64::from(w) * u64::from(h);
    let mut frames = 0;
    let mut duration = 0;
    let mut thumbnail = Vec::new();
    while let Some(frame) = decoder.read_next_frame().map_err(|_| "GIF 帧损坏")? {
        frames += 1;
        if frames > 300 || frames * area > 32_000_000 {
            return Err("动画过长，请减少帧数或缩小尺寸".into());
        }
        // WebView2 normalizes GIF delays shorter than two centiseconds.
        duration += if frame.delay < 2 {
            100
        } else {
            u32::from(frame.delay) * 10
        };
        if poster && frame.buffer.iter().any(|v| Some(*v) != frame.transparent) {
            let mut encoder =
                gif::Encoder::new(&mut thumbnail, w, h, &palette).map_err(|e| e.to_string())?;
            encoder.write_frame(frame).map_err(|e| e.to_string())?;
            break;
        }
    }
    if frames == 0 || poster && thumbnail.is_empty() {
        return Err("GIF 不含可播放的帧".into());
    }
    Ok((if frames > 1 { duration } else { 0 }, thumbnail))
}

fn read(root: &Path, name: &str, poster: bool) -> Result<Media, String> {
    let mut bytes = Vec::new();
    if name.starts_with("custom:") {
        bytes = library::bytes(root, name)?;
    } else {
        // Match an enumerated entry. The renderer never supplies a filesystem path.
        scan_pack(root, |entry, header, file| {
            if bytes.is_empty() && entry.path().file_stem().and_then(|s| s.to_str()) == Some(name) {
                bytes.extend_from_slice(&header);
                file.take(LIMIT + 1 - header.len() as u64)
                    .read_to_end(&mut bytes)?;
            }
            Ok(true)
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
