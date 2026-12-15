use super::storage::display;
use rusqlite::{Connection, OpenFlags, config::DbConfig};
use std::fs;
use std::path::{Component, Path};

// Core 0.177.4 lists copied rollouts under the new home but resumes by absolute
// path from state_5. Only rebase the verified copy, never the original or JSONL.
pub(super) fn relocate(stage: &Path, source: &Path) -> Result<(), String> {
    for entry in fs::read_dir(stage).map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?.path();
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        if name.starts_with("state_") && name.ends_with(".sqlite") && name != "state_5.sqlite" {
            return Err(format!("尚不支持迁移此版本的历史索引：{name}"));
        }
    }
    let path = stage.join("state_5.sqlite");
    if !path.exists() {
        return Ok(());
    }
    let db_error = |e: rusqlite::Error| format!("历史索引校验失败：{e}");
    let mut db =
        Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(db_error)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_ENABLE_TRIGGER, false)
        .map_err(db_error)?;
    db.pragma_update(None, "trusted_schema", false)
        .map_err(db_error)?;
    let tx = db.transaction().map_err(db_error)?;
    let source = display(source);
    let target = display(stage);
    {
        let mut query = tx
            .prepare("SELECT id, rollout_path FROM threads")
            .map_err(db_error)?;
        let mut update = tx
            .prepare("UPDATE threads SET rollout_path = ?1 WHERE id = ?2")
            .map_err(db_error)?;
        let mut rows = query.query([]).map_err(db_error)?;
        while let Some(row) = rows.next().map_err(db_error)? {
            let id: String = row.get(0).map_err(db_error)?;
            let path: String = row.get(1).map_err(db_error)?;
            let path = display(Path::new(&path));
            let relative = Path::new(&path)
                .strip_prefix(&source)
                .map_err(|_| "历史索引指向当前目录之外，已停止迁移")?;
            if !(relative.starts_with("sessions") || relative.starts_with("archived_sessions"))
                || relative
                    .components()
                    .any(|c| !matches!(c, Component::Normal(_)))
            {
                return Err("历史索引包含非标准路径，已停止迁移".into());
            }
            update
                .execute((Path::new(&target).join(relative).to_string_lossy(), id))
                .map_err(db_error)?;
        }
    }
    let result: String = tx
        .query_row("PRAGMA quick_check(1)", [], |row| row.get(0))
        .map_err(db_error)?;
    if result != "ok" {
        return Err("历史索引完整性校验未通过".into());
    }
    tx.commit().map_err(db_error)?;
    db.close().map_err(|(_, e)| db_error(e))
}
