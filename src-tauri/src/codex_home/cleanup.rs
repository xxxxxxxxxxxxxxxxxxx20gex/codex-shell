use super::storage::{ORIGINS, display, is_link, previous_homes, walk};
use super::{
    DEFAULT_DIRECTORY_NAME, OFFICIAL_DIRECTORY_NAME, RuntimeSettings, path_is_same_or_descendant,
    validate_isolated_path,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};

#[derive(Default, Deserialize, Serialize)]
pub(super) enum Source {
    #[default]
    Legacy,
    Disabled,
    Migrated(PathBuf),
}

// The attachment origin list is not an authority to choose a deletion path.
// Older builds recorded no source in app settings: allow only the isolated default.
pub(super) fn source(
    settings: &RuntimeSettings,
    home: &Path,
    active: &Path,
) -> Result<Option<PathBuf>, String> {
    if !cfg!(windows)
        || settings.codex_home.as_deref() != Some(active)
        || active.file_name().is_none_or(|name| name != "Xizhou")
        || display(active).starts_with(r"\\")
    {
        return Ok(None);
    }
    let path = match &settings.cleanup_source {
        Source::Disabled => return Ok(None),
        Source::Legacy => home.join(DEFAULT_DIRECTORY_NAME),
        Source::Migrated(path) => path.clone(),
    };
    if !path.is_absolute()
        || path.parent().is_none()
        || display(&path).starts_with(r"\\")
        || !previous_homes(active)?.contains(&display(&path))
    {
        return Ok(None);
    }
    let Ok(resolved) = path.canonicalize() else {
        return Ok(None);
    };
    let official = home.join(OFFICIAL_DIRECTORY_NAME);
    if display(&resolved) != display(&path)
        || !resolved.is_dir()
        || path_is_same_or_descendant(&resolved, active)
        || path_is_same_or_descendant(active, &resolved)
        || validate_isolated_path(&resolved, &official).is_err()
        || validate_isolated_path(&resolved, &official.canonicalize().unwrap_or(official)).is_err()
    {
        return Ok(None);
    }
    Ok(Some(resolved))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    source: String,
    files: usize,
    bytes: u64,
    skipped: usize,
    failed: usize,
    more: bool,
    confirmation: Option<String>,
}

#[cfg(all(test, windows))]
#[path = "cleanup_tests.rs"]
mod tests;

fn managed_file(relative: &Path) -> bool {
    let Some(name) = relative.file_name().and_then(|s| s.to_str()) else {
        return false;
    };
    if relative.starts_with("sessions") || relative.starts_with("archived_sessions") {
        return name.starts_with("rollout-") && name.ends_with(".jsonl");
    }
    relative.parent() == Some(Path::new("attachments"))
        && name
            .strip_prefix("pasted-")
            .and_then(|s| s.split_once('.'))
            .is_some_and(|(id, ext)| {
                !id.is_empty()
                    && id.bytes().all(|b| b.is_ascii_digit())
                    && matches!(
                        ext,
                        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "avif"
                    )
            })
}

#[cfg(windows)]
fn open_locked(path: &Path, delete: bool) -> io::Result<File> {
    use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
    use windows::Win32::{Foundation::HANDLE, Storage::FileSystem::*};
    let file = File::options()
        .read(true)
        .access_mode(FILE_GENERIC_READ.0 | if delete { DELETE.0 } else { 0 })
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0)
        .share_mode(FILE_SHARE_READ.0)
        .open(path)?;
    let handle = HANDLE(file.as_raw_handle());
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    let mut buffer = vec![0u16; 32768];
    // SAFETY: file owns the handle and both output buffers live for the calls.
    let n = unsafe {
        GetFileInformationByHandle(handle, &mut info).map_err(io::Error::other)?;
        GetFinalPathNameByHandleW(handle, &mut buffer, FILE_NAME_NORMALIZED) as usize
    };
    if n == 0
        || n >= buffer.len()
        || info.nNumberOfLinks != 1
        || info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0
        || String::from_utf16_lossy(&buffer[..n]) != path.to_string_lossy()
    {
        return Err(io::Error::other("路径已变化或包含链接"));
    }
    Ok(file)
}

#[cfg(windows)]
fn delete_locked(file: &File) -> io::Result<()> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::{Foundation::HANDLE, Storage::FileSystem::*};
    let info = FILE_DISPOSITION_INFO { DeleteFile: true };
    // SAFETY: mark the same verified handle for deletion on close, never reopen by path.
    unsafe {
        SetFileInformationByHandle(
            HANDLE(file.as_raw_handle()),
            FileDispositionInfo,
            std::ptr::from_ref(&info).cast(),
            size_of_val(&info) as u32,
        )
        .map_err(io::Error::other)
    }
}

#[cfg(not(windows))]
fn open_locked(_: &Path, _: bool) -> io::Result<File> {
    Err(io::ErrorKind::Unsupported.into())
}

#[cfg(not(windows))]
fn delete_locked(_: &File) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}

fn digest(mut file: &File) -> io::Result<[u8; 32]> {
    let mut hash = Sha256::new();
    io::copy(&mut file, &mut hash)?;
    Ok(hash.finalize().into())
}

struct Duplicate {
    old: File,
    copy: File,
    size: u64,
    hash: [u8; 32],
}

fn compare(
    old: &Path,
    copy: &Path,
    migrated: std::time::SystemTime,
) -> io::Result<Option<Duplicate>> {
    let old = open_locked(old, true)?;
    let copy = open_locked(copy, false)?;
    let meta = old.metadata()?;
    let target = copy.metadata()?;
    if meta.len() != target.len()
        || meta.modified()? > migrated
        || meta.created()? > migrated
        || target.created()? > migrated
    {
        return Ok(None);
    }
    let hash = digest(&old)?;
    if hash != digest(&copy)? {
        return Ok(None);
    }
    Ok(Some(Duplicate {
        old,
        copy,
        size: meta.len(),
        hash,
    }))
}

// Bound the number of open file pairs during confirmation. A later scan can
// handle the next batch without ever trusting a path supplied by the WebView.
const BATCH: usize = 1024;

pub(super) fn run(
    source: &Path,
    active: &Path,
    confirmation: Option<&str>,
) -> Result<Summary, String> {
    let mut summary = Summary {
        source: display(source),
        files: 0,
        bytes: 0,
        skipped: 0,
        failed: 0,
        more: false,
        confirmation: None,
    };
    let mut fingerprint = Sha256::new();
    fingerprint.update(format!("{source:?}:{active:?}"));
    let mut locked = Vec::new();
    let marker =
        open_locked(&active.join(ORIGINS), false).map_err(|e| format!("无法核实迁移记录：{e}"))?;
    let migrated = marker
        .metadata()
        .and_then(|m| m.modified())
        .map_err(|e| e.to_string())?;
    let mut candidates = Vec::new();
    for dir in ["sessions", "archived_sessions", "attachments"] {
        let root = source.join(dir);
        if !root.try_exists().map_err(|e| e.to_string())? {
            continue;
        }
        let meta = fs::symlink_metadata(&root).map_err(|e| e.to_string())?;
        if !meta.is_dir() || is_link(&meta) {
            return Err("原目录包含链接或异常路径，未清理".into());
        }
        walk(&root, true, |relative, meta| {
            let relative = Path::new(dir).join(relative);
            if meta.is_file() && managed_file(&relative) {
                candidates.push(relative);
            }
            Ok(())
        })
        .map_err(|e| format!("无法检查原目录：{e}"))?;
    }
    candidates.sort_unstable();
    for relative in candidates {
        if summary.files >= BATCH {
            summary.more = true;
            break;
        }
        let Ok(Some(pair)) = compare(&source.join(&relative), &active.join(&relative), migrated)
        else {
            summary.skipped += 1;
            continue;
        };
        fingerprint.update(relative.as_os_str().as_encoded_bytes());
        fingerprint.update(pair.hash);
        summary.files += 1;
        summary.bytes += pair.size;
        if confirmation.is_some() {
            locked.push(pair);
        }
    }
    let token = format!("{:x}", fingerprint.finalize());
    if let Some(expected) = confirmation {
        if expected != token {
            return Err("文件已变化，未清理。请重新检查。".into());
        }
        for pair in locked {
            if delete_locked(&pair.old).is_err() {
                summary.failed += 1;
                summary.files -= 1;
                summary.bytes -= pair.size;
            }
            drop(pair.old);
            drop(pair.copy);
        }
    } else if summary.files > 0 {
        summary.confirmation = Some(token);
    }
    Ok(summary)
}
