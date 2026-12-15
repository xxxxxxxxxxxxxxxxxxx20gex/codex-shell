use super::{directory_is_empty, path_is_same_or_descendant};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

pub(super) fn display(path: &Path) -> String {
    let value = path.to_string_lossy();
    if let Some(unc) = value.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{unc}");
    }
    value.trim_start_matches(r"\\?\").to_owned()
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub(super) can_clean: bool,
    path: String,
    default_path: String,
    conversations: u64,
    attachments: u64,
    other: u64,
    partial: bool,
}

pub(super) fn is_link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}

fn transient(relative: &Path) -> bool {
    matches!(
        relative.to_str(),
        Some(
            ".tmp"
                | "tmp"
                | ".sandbox"
                | ".sandbox-bin"
                | ".sandbox-secrets"
                | ".sandbox_migration"
                | "thread-writer-locks"
                | "mcp-oauth-locks"
                | ".sqlite-maintenance.lock"
        )
    ) || relative.extension().is_some_and(|e| e == "sqlite-shm")
}

// Only traverse the active home. Usage is best-effort; copying must fail closed.
pub(super) fn walk(
    root: &Path,
    copying: bool,
    mut visit: impl FnMut(&Path, &fs::Metadata) -> io::Result<()>,
) -> io::Result<bool> {
    let mut dirs = vec![PathBuf::new()];
    let mut partial = false;
    let mut count = 0;
    let started = Instant::now();
    while let Some(dir) = dirs.pop() {
        let entries = match fs::read_dir(root.join(&dir)) {
            Ok(entries) => entries,
            Err(_) if !copying && !dir.as_os_str().is_empty() => {
                partial = true;
                continue;
            }
            Err(e) => return Err(e),
        };
        for item in entries {
            count += 1;
            if count > 200_000
                || dir.components().count() > 64
                || started.elapsed() > Duration::from_secs(if copying { 3600 } else { 8 })
            {
                if copying {
                    return Err(io::Error::other("数据目录过大或层级过深"));
                }
                return Ok(true);
            }
            let item = item?;
            let relative = dir.join(item.file_name());
            if copying && transient(&relative) {
                continue;
            }
            let meta = match if copying {
                fs::symlink_metadata(item.path())
            } else {
                item.metadata()
            } {
                Ok(meta) => meta,
                Err(_) if !copying => {
                    partial = true;
                    continue;
                }
                Err(e) => return Err(e),
            };
            if is_link(&meta) || !(meta.is_dir() || meta.is_file()) {
                if copying {
                    return Err(io::Error::other(format!(
                        "存在链接或特殊文件：{}",
                        relative.display()
                    )));
                }
                partial = true;
                continue;
            }
            visit(&relative, &meta)?;
            if meta.is_dir() {
                dirs.push(relative);
            }
        }
    }
    Ok(partial)
}

pub(super) fn usage(root: &Path, default_path: &Path) -> Result<Usage, String> {
    let mut usage = Usage {
        path: display(root),
        default_path: display(default_path),
        ..Usage::default()
    };
    usage.partial = walk(root, false, |relative, meta| {
        if meta.is_file() {
            let name = relative.to_string_lossy();
            if relative.starts_with("sessions")
                || relative.starts_with("archived_sessions")
                || name.starts_with("thread_history_")
                || name.starts_with("turn_metadata_")
            {
                usage.conversations += meta.len();
            } else if relative.starts_with("attachments") {
                usage.attachments += meta.len();
            } else {
                usage.other += meta.len();
            }
        }
        Ok(())
    })
    .map_err(|e| format!("无法统计数据占用：{e}"))?;
    Ok(usage)
}

fn open_source(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1); // deny writes and deletes during the snapshot
    }
    options.read(true).open(path)
}

fn copy_verified(from: &Path, to: &Path, size: u64, buffer: &mut [u8]) -> io::Result<()> {
    let mut input = open_source(from)?;
    let mut output = File::create_new(to)?;
    let mut digest = Sha256::new();
    loop {
        let n = input.read(buffer)?;
        if n == 0 {
            break;
        }
        output.write_all(&buffer[..n])?;
        digest.update(&buffer[..n]);
    }
    output.sync_all()?;
    drop(output);
    let mut check = Sha256::new();
    if io::copy(&mut File::open(to)?, &mut check)? != size || check.finalize() != digest.finalize()
    {
        return Err(io::Error::other("副本校验失败"));
    }
    Ok(())
}

pub(super) const ORIGINS: &str = ".xizhou-storage-origins.json";

pub(crate) fn previous_homes(root: &Path) -> Result<Vec<String>, String> {
    let path = root.join(ORIGINS);
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(Vec::new());
    }
    let meta = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
    if is_link(&meta) || !meta.is_file() || meta.len() > 65536 {
        return Err("附件迁移记录无效".into());
    }
    serde_json::from_reader(File::open(path).map_err(|e| e.to_string())?)
        .map_err(|_| "附件迁移记录损坏".into())
}

pub(super) fn migrate(source: &Path, parent: &Path) -> Result<PathBuf, String> {
    if path_is_same_or_descendant(parent, source)
        || path_is_same_or_descendant(source, parent)
        || !directory_is_empty(parent)?
    {
        return Err("请选择当前目录之外的空文件夹，不支持合并数据".into());
    }
    #[cfg(windows)]
    if display(parent).starts_with(r"\\") {
        return Err("请使用本机私有磁盘目录".into());
    }
    let stage = tempfile::Builder::new()
        .prefix("Xizhou")
        .rand_bytes(0)
        .tempdir_in(parent)
        .map_err(|e| format!("无法创建迁移目录：{e}"))?;
    let marker = stage.path().join(super::INCOMPLETE);
    File::create_new(&marker)
        .and_then(|file| file.sync_all())
        .map_err(|e| e.to_string())?;
    let mut buffer = vec![0; 256 * 1024];
    let mut snapshot = std::collections::HashMap::new();
    let mut locks = Vec::new();
    walk(source, true, |relative, meta| {
        let from = source.join(relative);
        let to = stage.path().join(relative);
        if meta.is_dir() {
            fs::create_dir(to)?;
        } else {
            if relative
                .extension()
                .is_some_and(|ext| ext == "sqlite" || ext == "sqlite-wal")
            {
                locks.push(open_source(&from)?);
            }
            copy_verified(&from, &to, meta.len(), &mut buffer)?;
        }
        snapshot.insert(relative.to_owned(), (meta.len(), meta.modified()?));
        Ok(())
    })
    .map_err(|e| format!("复制失败，请关闭其他栖舟实例并检查磁盘空间：{e}"))?;
    walk(source, true, |relative, meta| {
        if snapshot.remove(relative) != Some((meta.len(), meta.modified()?)) {
            return Err(io::Error::other(format!(
                "源目录已变化：{}",
                relative.display()
            )));
        }
        Ok(())
    })
    .map_err(|e| format!("无法确认原目录保持不变：{e}"))?;
    if !snapshot.is_empty() {
        return Err("原目录内容已发生变化，请重试".into());
    }
    super::index::relocate(stage.path(), source)?;
    let mut origins = previous_homes(stage.path())?;
    origins.push(display(source));
    origins.sort();
    origins.dedup();
    let data = serde_json::to_vec(&origins).map_err(|e| e.to_string())?;
    if data.len() > 65536 {
        return Err("附件迁移记录过长".into());
    }
    fs::write(stage.path().join(ORIGINS), data).map_err(|e| e.to_string())?;
    fs::remove_file(marker).map_err(|e| format!("无法启用已验证的副本：{e}"))?;
    Ok(stage.keep())
}
