use super::{Clip, GIF_PREFIX, STANDARD, valid_header};
use base64::Engine;
use rusqlite::{Connection, OpenFlags, params};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};
use tauri::{Manager, WebviewWindow};

const MAX_CLIPS: usize = 32;
const MAX_FILE: usize = 2 * 1024 * 1024;
const MAX_TOTAL: usize = 16 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum LibraryEdit {
    Import { paths: Vec<PathBuf> },
    Rename { id: String, label: String },
    Delete { id: String },
}

fn linked(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}

fn database(root: &Path, write: bool) -> Result<Option<Connection>, String> {
    let mut path = root.to_path_buf();
    for part in ["plugins", "desktop-pets", "custom.sqlite3"] {
        path.push(part);
        match path.symlink_metadata() {
            Ok(meta) if linked(&meta) => return Err("桌宠素材库不支持链接目录或文件".into()),
            Ok(_) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                if !write {
                    return Ok(None);
                }
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    let db = if write {
        fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
        let db = Connection::open(path).map_err(|e| e.to_string())?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS clips (
            id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL COLLATE NOCASE UNIQUE,
            hash BLOB NOT NULL UNIQUE, data BLOB NOT NULL)",
        )
        .map_err(|e| e.to_string())?;
        db
    } else {
        Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| e.to_string())?
    };
    Ok(Some(db))
}

fn usage(db: &Connection) -> Result<(usize, usize), String> {
    let (count, total, largest): (usize, usize, usize) = db
        .query_row(
            "SELECT count(*), coalesce(sum(length(data)),0), coalesce(max(length(data)),0) FROM clips",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(|e| e.to_string())?;
    if count > MAX_CLIPS || total > MAX_TOTAL || largest > MAX_FILE {
        return Err("桌宠素材库超出容量限制".into());
    }
    Ok((count, total))
}

pub(super) fn count(root: &Path) -> Result<usize, String> {
    let Some(db) = database(root, false)? else {
        return Ok(0);
    };
    Ok(usage(&db)?.0)
}

pub(super) fn read(root: &Path) -> Result<Vec<Clip>, String> {
    let Some(db) = database(root, false)? else {
        return Ok(vec![]);
    };
    let tx = db.unchecked_transaction().map_err(|e| e.to_string())?;
    usage(&tx)?;
    let mut query = tx
        .prepare("SELECT id,label,data FROM clips ORDER BY id")
        .map_err(|e| e.to_string())?;
    query
        .query_map([], |row| {
            let data: Vec<u8> = row.get(2)?;
            Ok(Clip {
                name: format!("custom:{}", row.get::<_, i64>(0)?),
                label: Some(row.get(1)?),
                src: format!("{GIF_PREFIX}{}", STANDARD.encode(data)),
            })
        })
        .and_then(Iterator::collect)
        .map_err(|e| e.to_string())
}

fn load_gif(path: &Path) -> Result<Vec<u8>, String> {
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("gif"))
    {
        return Err("请选择本地 GIF 文件".into());
    }
    let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() || linked(&meta) {
        return Err("仅支持普通文件".into());
    }
    let mut data = Vec::new();
    fs::File::open(path)
        .and_then(|file| file.take(MAX_FILE as u64 + 1).read_to_end(&mut data))
        .map_err(|e| e.to_string())?;
    if data.len() > MAX_FILE {
        return Err("单个 GIF 不能超过 2 MiB".into());
    }
    if !valid_header(&data) {
        return Err("请使用宽高不超过 1024 像素的有效 GIF".into());
    }
    let mut options = gif::DecodeOptions::new();
    options.check_frame_consistency(true);
    let mut decoder = options.read_info(&data[..]).map_err(|_| "GIF 无法解码")?;
    let area = u64::from(decoder.width()) * u64::from(decoder.height());
    let mut frames = 0;
    while decoder
        .read_next_frame()
        .map_err(|_| "GIF 帧损坏")?
        .is_some()
    {
        frames += 1;
        if frames > 300 || frames * area > 32_000_000 {
            return Err("动画过长，请减少帧数或缩小尺寸".into());
        }
    }
    if frames == 0 {
        return Err("GIF 不含可播放的帧".into());
    }
    Ok(data)
}

fn custom_id(id: &str) -> Result<i64, String> {
    id.strip_prefix("custom:")
        .and_then(|value| value.parse().ok())
        .filter(|n| *n > 0)
        .ok_or_else(|| "只能修改自己导入的表情".into())
}

fn edit(root: &Path, edit: LibraryEdit) -> Result<Vec<Clip>, String> {
    let mut db = database(root, true)?.ok_or("无法打开桌宠素材库")?;
    let tx = db
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    let mut added = Vec::new();
    let changed = match edit {
        LibraryEdit::Import { paths } => {
            let (count, mut total) = usage(&tx)?;
            if paths.is_empty() || paths.len() > MAX_CLIPS - count {
                return Err(format!(
                    "最多保存 32 个自定义表情，还可导入 {} 个",
                    MAX_CLIPS - count
                ));
            }
            for path in paths {
                let filename = path.file_name().unwrap_or_default().to_string_lossy();
                let data = load_gif(&path).map_err(|e| format!("{filename}：{e}"))?;
                total += data.len();
                if total > MAX_TOTAL {
                    return Err(format!("{filename}：素材库总大小不能超过 16 MiB"));
                }
                let hash = Sha256::digest(&data);
                if tx
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM clips WHERE hash=?)",
                        [&hash[..]],
                        |row| row.get::<_, bool>(0),
                    )
                    .map_err(|e| e.to_string())?
                {
                    return Err(format!("{filename}：GIF 内容重复"));
                }
                let stem = path.file_stem().unwrap_or_default().to_string_lossy();
                let base: String = stem.trim().chars().take(32).collect();
                let base = if base.is_empty() { "表情" } else { &base };
                let mut label = base.to_owned();
                let mut n = 1;
                while tx
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM clips WHERE label=?)",
                        [&label],
                        |row| row.get::<_, bool>(0),
                    )
                    .map_err(|e| e.to_string())?
                {
                    n += 1;
                    label = format!("{base} ({n})");
                }
                tx.execute(
                    "INSERT INTO clips (label,hash,data) VALUES (?,?,?)",
                    params![label, &hash[..], data],
                )
                .map_err(|e| e.to_string())?;
                added.push(Clip {
                    name: format!("custom:{}", tx.last_insert_rowid()),
                    label: Some(label),
                    src: format!("{GIF_PREFIX}{}", STANDARD.encode(data)),
                });
            }
            added.len()
        }
        LibraryEdit::Rename { id, label } => {
            let label = label.trim();
            if label.is_empty() || label.chars().count() > 40 || label.chars().any(char::is_control)
            {
                return Err("名称须为 1–40 个可见字符".into());
            }
            tx.execute(
                "UPDATE clips SET label=? WHERE id=?",
                params![label, custom_id(&id)?],
            )
            .map_err(|e| {
                if e.sqlite_error_code() == Some(rusqlite::ErrorCode::ConstraintViolation) {
                    "表情名称已存在".to_owned()
                } else {
                    e.to_string()
                }
            })?
        }
        LibraryEdit::Delete { id } => tx
            .execute("DELETE FROM clips WHERE id=?", [custom_id(&id)?])
            .map_err(|e| e.to_string())?,
    };
    if changed == 0 {
        return Err("表情已不存在，请重新打开应用".into());
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(added)
}

#[tauri::command]
pub async fn edit_desktop_pet(
    window: WebviewWindow,
    change: LibraryEdit,
) -> Result<Vec<Clip>, String> {
    if window.label() != "main" {
        return Err("仅主窗口可编辑桌宠素材".into());
    }
    let root = window
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || edit(&root, change))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::{LibraryEdit::*, *};
    fn gif() -> Vec<u8> {
        STANDARD.decode("R0lGODlhAgACAIEAAAAA/wAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAEgAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBEgABACwAAAAAAgACAIH///8AAAAAAAAAAAAIBgABCAQQEAA7").unwrap()
    }

    #[test]
    fn custom_clips_are_copies_with_stable_ids() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let source = root.join("猫.gif");
        fs::write(&source, gif()).unwrap();
        let original = root.join("plugins/desktop-pets/源码/assets");
        fs::create_dir_all(&original).unwrap();
        fs::write(original.join("sleep.gif"), gif()).unwrap();
        let added = edit(
            root,
            Import {
                paths: vec![source.clone()],
            },
        )
        .unwrap();
        assert_eq!(added, read(root).unwrap());
        let id = added[0].name.clone();
        edit(
            root,
            Rename {
                id: id.clone(),
                label: " 早安 ".into(),
            },
        )
        .unwrap();
        let all = super::super::read_pack(root).unwrap();
        assert_eq!(super::super::count_pack(root).unwrap(), 2);
        assert_eq!(all[1].label.as_deref(), Some("早安"));
        assert_eq!(all[1].name, id);
        assert!(edit(root, Delete { id: "sleep".into() }).is_err());
        edit(root, Delete { id: id.clone() }).unwrap();
        assert_eq!(super::super::count_pack(root).unwrap(), 1);
        assert_eq!(fs::read(&source).unwrap(), gif());
        let next = edit(
            root,
            Import {
                paths: vec![source],
            },
        )
        .unwrap();
        assert_ne!(next[0].name, id);
    }

    #[test]
    fn total_limit_includes_previous_imports_and_rejects_excess_frames() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let source = root.join("test.gif");
        let db = database(root, true).unwrap().unwrap();
        for n in 0..MAX_TOTAL / MAX_FILE {
            db.execute(
                "INSERT INTO clips (label,hash,data) VALUES (?1,?1,zeroblob(?2))",
                params![n, MAX_FILE],
            )
            .unwrap();
        }
        fs::write(&source, gif()).unwrap();
        let result = edit(
            root,
            Import {
                paths: vec![source.clone()],
            },
        );
        assert!(result.unwrap_err().contains("16 MiB"));
        assert_eq!(count(root).unwrap(), MAX_TOTAL / MAX_FILE);
        let mut animation = vec![];
        {
            let mut encoder =
                gif::Encoder::new(&mut animation, 1, 1, &[0, 0, 0, 255, 255, 255]).unwrap();
            let frame = gif::Frame::from_indexed_pixels(1, 1, vec![0], None);
            for _ in 0..301 {
                encoder.write_frame(&frame).unwrap();
            }
        }
        fs::write(&source, animation).unwrap();
        assert!(load_gif(&source).unwrap_err().contains("动画过长"));
    }

    #[test]
    fn failed_imports_are_atomic_and_bounded() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let first = root.join("猫.gif");
        fs::write(&first, gif()).unwrap();
        fs::create_dir(root.join("other")).unwrap();
        let second = root.join("other/猫.gif");
        let batch = || Import {
            paths: vec![first.clone(), second.clone()],
        };
        for invalid in [gif()[..40].to_vec(), gif(), vec![0; MAX_FILE + 1]] {
            fs::write(&second, invalid).unwrap();
            assert!(edit(root, batch()).is_err());
            assert_eq!(count(root).unwrap(), 0);
        }
        assert!(
            edit(
                root,
                Import {
                    paths: vec![first.clone(); 33]
                }
            )
            .is_err()
        );
        let mut distinct = gif();
        distinct[13] = 128;
        fs::write(&second, distinct).unwrap();
        let added = edit(root, batch()).unwrap();
        assert_eq!(added[1].label.as_deref(), Some("猫 (2)"));
        assert!(
            edit(
                root,
                Rename {
                    id: added[1].name.clone(),
                    label: "猫".into()
                }
            )
            .is_err()
        );
        assert_eq!(added, read(root).unwrap());
    }
}
