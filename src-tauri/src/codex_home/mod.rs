use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, Manager};

mod cleanup;
mod index;
mod storage;
pub(crate) use storage::{display, previous_homes};

const SETTINGS_FILE_NAME: &str = "runtime-settings.json";
const INCOMPLETE: &str = ".xizhou-incomplete";
const DEFAULT_DIRECTORY_NAME: &str = ".codex-shell";
const OFFICIAL_DIRECTORY_NAME: &str = ".codex";
const LEGACY_DIRECTORY_NAME: &str = "codex-home";

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RuntimeSettings {
    codex_home: Option<PathBuf>,
    #[serde(default)]
    cleanup_source: cleanup::Source,
    #[serde(default)]
    pub(crate) workspaces: crate::workspace::WorkspaceRoots,
}

impl RuntimeSettings {
    pub(crate) fn private_roots(&self, app: &AppHandle) -> Result<Vec<PathBuf>, String> {
        let home = user_home(app)?;
        let mut roots = vec![
            home.join(DEFAULT_DIRECTORY_NAME),
            home.join(OFFICIAL_DIRECTORY_NAME),
        ];
        roots.extend(self.codex_home.iter().cloned());
        if let cleanup::Source::Migrated(source) = &self.cleanup_source {
            roots.push(source.clone());
        }
        Ok(roots)
    }
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|directory| directory.join(SETTINGS_FILE_NAME))
        .map_err(|error| format!("无法解析 栖舟 配置目录：{error}"))
}

pub(crate) fn read_settings(app: &AppHandle) -> Result<RuntimeSettings, String> {
    let path = settings_path(app)?;
    if !path.exists() {
        return Ok(RuntimeSettings::default());
    }

    let contents = fs::read_to_string(&path)
        .map_err(|error| format!("读取 CODEX_HOME 配置失败（{}）：{error}", path.display()))?;
    serde_json::from_str(&contents).map_err(|error| format!("CODEX_HOME 配置格式无效：{error}"))
}

pub(crate) fn write_settings(app: &AppHandle, settings: &RuntimeSettings) -> Result<(), String> {
    let path = settings_path(app)?;
    let directory = path
        .parent()
        .ok_or_else(|| "CODEX_HOME 配置路径缺少父目录".to_string())?;
    fs::create_dir_all(directory).map_err(|error| format!("创建配置目录失败：{error}"))?;
    let contents = serde_json::to_string_pretty(settings)
        .map_err(|error| format!("序列化 CODEX_HOME 配置失败：{error}"))?;
    let mut file = tempfile::NamedTempFile::new_in(directory).map_err(|e| e.to_string())?;
    file.write_all(contents.as_bytes())
        .and_then(|_| file.as_file().sync_all())
        .map_err(|e| format!("写入数据目录配置失败：{e}"))?;
    file.persist(&path)
        .map_err(|e| format!("保存数据目录配置失败：{e}"))?;
    Ok(())
}

fn user_home(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .home_dir()
        .map_err(|error| format!("无法解析当前用户目录：{error}"))
}

fn normalized(path: &Path) -> PathBuf {
    let mut result = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                result.pop();
            }
            _ => result.push(component.as_os_str()),
        }
    }
    result
}

#[cfg(windows)]
pub(crate) fn path_is_same_or_descendant(path: &Path, parent: &Path) -> bool {
    let path = normalized(path)
        .to_string_lossy()
        .replace('/', "\\")
        .trim_start_matches(r"\\?\")
        .to_lowercase();
    let parent = normalized(parent)
        .to_string_lossy()
        .replace('/', "\\")
        .trim_start_matches(r"\\?\")
        .trim_end_matches('\\')
        .to_lowercase();
    path == parent
        || path
            .strip_prefix(&parent)
            .is_some_and(|rest| rest.starts_with('\\'))
}

#[cfg(not(windows))]
pub(crate) fn path_is_same_or_descendant(path: &Path, parent: &Path) -> bool {
    normalized(path).starts_with(normalized(parent))
}

fn validate_isolated_path(path: &Path, official_home: &Path) -> Result<(), String> {
    if !path.is_absolute() {
        return Err("CODEX_HOME 必须是绝对路径".to_string());
    }
    if path_is_same_or_descendant(path, official_home)
        || path_is_same_or_descendant(official_home, path)
    {
        return Err("栖舟 目录不能与官方 ~/.codex 目录重叠".to_string());
    }
    Ok(())
}

fn prepare_custom_path(path: &Path, official_home: &Path) -> Result<PathBuf, String> {
    validate_isolated_path(path, official_home)?;
    fs::create_dir_all(path)
        .map_err(|error| format!("创建自定义 CODEX_HOME（{}）失败：{error}", path.display()))?;
    let resolved = path
        .canonicalize()
        .map_err(|error| format!("解析自定义 CODEX_HOME（{}）失败：{error}", path.display()))?;
    let resolved_official = official_home
        .canonicalize()
        .unwrap_or_else(|_| normalized(official_home));
    validate_isolated_path(&resolved, &resolved_official)?;
    if resolved
        .join(INCOMPLETE)
        .try_exists()
        .map_err(|e| e.to_string())?
    {
        return Err("此目录包含未完成的迁移，请选择原目录或新的空目录".into());
    }
    Ok(resolved)
}

fn directory_is_empty(path: &Path) -> Result<bool, String> {
    fs::read_dir(path)
        .map_err(|error| format!("读取 CODEX_HOME 目录（{}）失败：{error}", path.display()))
        .map(|mut entries| entries.next().is_none())
}

fn prepare_default_path(
    default_home: &Path,
    legacy_home: &Path,
    official_home: &Path,
) -> Result<PathBuf, String> {
    validate_isolated_path(default_home, official_home)?;
    let resolved_official = official_home
        .canonicalize()
        .unwrap_or_else(|_| normalized(official_home));
    if default_home.exists() {
        let resolved_default = default_home.canonicalize().map_err(|error| {
            format!(
                "解析默认 CODEX_HOME（{}）失败：{error}",
                default_home.display()
            )
        })?;
        validate_isolated_path(&resolved_default, &resolved_official)?;
    }
    if legacy_home.exists() {
        let resolved_legacy = legacy_home.canonicalize().map_err(|error| {
            format!(
                "解析旧 CODEX_HOME（{}）失败：{error}",
                legacy_home.display()
            )
        })?;
        validate_isolated_path(&resolved_legacy, &resolved_official)?;

        if default_home.exists() {
            match (
                directory_is_empty(default_home)?,
                directory_is_empty(legacy_home)?,
            ) {
                (_, true) => fs::remove_dir(legacy_home).map_err(|error| {
                    format!(
                        "清理空的旧 CODEX_HOME（{}）失败：{error}",
                        legacy_home.display()
                    )
                })?,
                (true, false) => fs::remove_dir(default_home).map_err(|error| {
                    format!(
                        "清理空的默认 CODEX_HOME（{}）失败：{error}",
                        default_home.display()
                    )
                })?,
                (false, false) => {
                    return Err(format!(
                        "检测到两个非空的 栖舟 数据目录：{} 和 {}。为避免历史丢失，未自动选择或合并，请先备份并整理后重试。",
                        default_home.display(),
                        legacy_home.display()
                    ));
                }
            }
        }
    }

    if !default_home.exists() && legacy_home.exists() {
        let parent = default_home
            .parent()
            .ok_or_else(|| "默认 CODEX_HOME 缺少父目录".to_string())?;
        fs::create_dir_all(parent).map_err(|error| format!("创建用户目录失败：{error}"))?;
        fs::rename(legacy_home, default_home).map_err(|error| {
            format!(
                "迁移旧 CODEX_HOME（{} → {}）失败：{error}",
                legacy_home.display(),
                default_home.display()
            )
        })?;
    }

    fs::create_dir_all(default_home).map_err(|error| {
        format!(
            "创建 栖舟 默认 CODEX_HOME（{}）失败：{error}",
            default_home.display()
        )
    })?;
    let resolved = default_home.canonicalize().map_err(|error| {
        format!(
            "解析默认 CODEX_HOME（{}）失败：{error}",
            default_home.display()
        )
    })?;
    validate_isolated_path(&resolved, &resolved_official)?;
    Ok(resolved)
}

pub fn resolve_codex_home(app: &AppHandle) -> Result<PathBuf, String> {
    let home = user_home(app)?;
    let official_home = home.join(OFFICIAL_DIRECTORY_NAME);
    if let Some(custom_home) = read_settings(app)?.codex_home {
        return prepare_custom_path(&custom_home, &official_home);
    }

    resolve_default(app, &home, &official_home)
}

fn resolve_default(app: &AppHandle, home: &Path, official_home: &Path) -> Result<PathBuf, String> {
    let default_home = home.join(DEFAULT_DIRECTORY_NAME);
    let legacy_home = app
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("无法解析 栖舟 旧数据目录：{error}"))?
        .join(LEGACY_DIRECTORY_NAME);
    prepare_default_path(&default_home, &legacy_home, official_home)
}

#[tauri::command]
pub async fn storage_info(app: AppHandle) -> Result<storage::Usage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = resolve_codex_home(&app)?;
        let home = user_home(&app)?;
        let mut info = storage::usage(&path, &home.join(DEFAULT_DIRECTORY_NAME))?;
        info.can_clean = cleanup::source(&read_settings(&app)?, &home, &path)?.is_some();
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub(crate) fn lock_storage(app: &AppHandle) -> Result<(fs::File, std::sync::MutexGuard<'_, bool>), String> {
    let active = app.state::<crate::app_server::AppServerState>().inner().active()?;
    let path = settings_path(app)?.with_extension("lock");
    fs::create_dir_all(path.parent().ok_or("缺少配置目录")?).map_err(|e| e.to_string())?;
    let lock = fs::File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path)
        .map_err(|e| format!("无法打开数据目录锁：{e}"))?;
    lock.try_lock()
        .map_err(|_| "正在切换或清理数据目录，请稍后重试")?;
    Ok((lock, active))
}

#[tauri::command]
pub async fn cleanup_storage(
    app: AppHandle,
    expected: String,
    confirmation: Option<String>,
) -> Result<cleanup::Summary, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = lock_storage(&app)?;
        let active = resolve_codex_home(&app)?;
        if storage::display(&active) != expected {
            return Err("数据目录已变化，请重新打开设置".into());
        }
        let source = cleanup::source(&read_settings(&app)?, &user_home(&app)?, &active)?
            .ok_or("无法确认迁移来源，未清理")?;
        cleanup::run(&source, &active, confirmation.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_codex_home(
    app: AppHandle,
    path: Option<PathBuf>,
    migrate: bool,
    expected: Option<PathBuf>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<crate::app_server::AppServerState>()
            .while_stopped(|| change_home(&app, path, migrate, expected))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn change_home(
    app: &AppHandle,
    path: Option<PathBuf>,
    migrate: bool,
    expected: Option<PathBuf>,
) -> Result<(), String> {
    let _lock = lock_storage(app)?;
    let mut settings = read_settings(app)?;
    let home = user_home(app)?;
    let official_home = home.join(OFFICIAL_DIRECTORY_NAME);
    let source = if let Some(expected) = expected {
        let active = resolve_codex_home(app)?;
        if expected.canonicalize().ok().as_ref() != Some(&active) {
            return Err("当前数据目录已变化，请重新打开设置".into());
        }
        Some(active)
    } else {
        None
    };
    let target = match path {
        Some(path) => prepare_custom_path(&path, &official_home)?,
        None if migrate => return Err("恢复默认目录不支持合并数据".into()),
        None => resolve_default(app, &home, &official_home)?,
    };
    settings
        .workspaces
        .validate_home(crate::workspace::system_root(app)?, &target)?;
    let (target, cleanup_source) = if migrate {
        let source = source.ok_or("请先确认原目录")?;
        (
            storage::migrate(&source, &target)?,
            cleanup::Source::Migrated(source),
        )
    } else {
        (target, cleanup::Source::Disabled)
    };
    settings.cleanup_source = cleanup_source;
    settings.codex_home = (home
        .join(DEFAULT_DIRECTORY_NAME)
        .canonicalize()
        .ok()
        .as_ref()
        != Some(&target))
    .then_some(target);
    write_settings(app, &settings)
}

#[cfg(test)]
#[path = "codex_home_tests.rs"]
mod tests;
