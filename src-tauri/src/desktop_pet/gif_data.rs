pub(super) fn valid_header(bytes: &[u8]) -> bool {
    bytes.len() >= 10
        && matches!(&bytes[..6], b"GIF87a" | b"GIF89a")
        && (1..=1024).contains(&u16::from_le_bytes([bytes[6], bytes[7]]))
        && (1..=1024).contains(&u16::from_le_bytes([bytes[8], bytes[9]]))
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
