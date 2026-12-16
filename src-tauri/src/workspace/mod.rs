use crate::codex_home::{
    display, lock_storage, path_is_same_or_descendant, read_settings, write_settings,
};
use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const DEFAULT_PROJECT_ROOT_NAME: &str = "Codex-Shell";

#[derive(Default, Deserialize, Serialize)]
pub(crate) struct WorkspaceRoots {
    selected: Option<PathBuf>,
    #[serde(default)]
    history: Vec<PathBuf>,
}

pub(crate) fn system_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .document_dir()
        .map(|documents| documents.join(DEFAULT_PROJECT_ROOT_NAME))
        .map_err(|error| format!("无法解析当前用户文档目录：{error}"))
}

fn ensure_separate(workspace: &Path, home: &Path) -> Result<(), String> {
    if path_is_same_or_descendant(workspace, home) || path_is_same_or_descendant(home, workspace) {
        return Err("普通对话工作目录不能与栖舟或 Codex 数据目录重叠".into());
    }
    Ok(())
}

impl WorkspaceRoots {
    pub(crate) fn validate_home(&self, default: PathBuf, home: &Path) -> Result<(), String> {
        ensure_separate(&default.canonicalize().unwrap_or(default), home)?;
        for root in self.selected.iter().chain(&self.history) {
            ensure_separate(root, home)?;
        }
        Ok(())
    }

    fn select(&mut self, next: Option<PathBuf>, default: &Path) -> Result<(), String> {
        let next = match next {
            Some(path) => {
                if !path.is_absolute() || !path.is_dir() {
                    return Err("请选择已存在的工作文件夹".into());
                }
                let path = path
                    .canonicalize()
                    .map_err(|e| format!("无法访问工作目录：{e}"))?;
                if path.parent().is_none() || display(&path).starts_with(r"\\") {
                    return Err("请选择本机磁盘下的文件夹".into());
                }
                (default.canonicalize().ok().as_ref() != Some(&path)).then_some(path)
            }
            None => None,
        };
        if let Some(old) = self.selected.take() {
            self.history.push(old);
        }
        self.history.retain(|root| Some(root) != next.as_ref());
        if self.history.len() + usize::from(next.is_some()) > 256 {
            return Err("已记录 256 个工作目录，请选择用过的目录或恢复默认。".into());
        }
        self.selected = next;
        Ok(())
    }

    fn prepare_day(
        &self,
        root: &Path,
        date: &str,
        private_roots: &[PathBuf],
    ) -> Result<PathBuf, String> {
        for home in private_roots {
            ensure_separate(root, home)?;
        }
        if self.selected.is_none() {
            fs::create_dir_all(root).map_err(|e| format!("无法创建默认工作目录：{e}"))?;
        }
        let resolved = root
            .canonicalize()
            .map_err(|e| format!("工作目录不可用，请在运行环境中更改位置或恢复默认：{e}"))?;
        for home in private_roots {
            ensure_separate(
                &resolved,
                &home.canonicalize().unwrap_or_else(|_| home.clone()),
            )?;
        }
        let path = root.join(date);
        fs::create_dir_all(&path)
            .map_err(|e| format!("无法创建普通对话目录（{}）：{e}", display(&path)))?;
        let actual = path
            .canonicalize()
            .map_err(|e| format!("无法访问普通对话目录：{e}"))?;
        if actual.parent() != Some(resolved.as_path()) {
            return Err("日期目录指向工作目录之外，请更换工作目录".into());
        }
        Ok(PathBuf::from(display(&path)))
    }

    fn directory(
        &self,
        default: &Path,
        date: &str,
        private_roots: &[PathBuf],
    ) -> DefaultProjectDirectory {
        let root = self.selected.as_deref().unwrap_or(default);
        let (path, error) = match self.prepare_day(root, date, private_roots) {
            Ok(path) => (Some(path), None),
            Err(error) => (None, Some(error)),
        };
        DefaultProjectDirectory {
            root_path: display(root),
            path,
            error,
            custom: self.selected.is_some(),
            root_paths: std::iter::once(default)
                .chain(
                    self.selected
                        .iter()
                        .chain(&self.history)
                        .map(PathBuf::as_path),
                )
                .map(display)
                .collect(),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DefaultProjectDirectory {
    pub root_path: String,
    pub path: Option<PathBuf>,
    pub error: Option<String>,
    pub custom: bool,
    pub root_paths: Vec<String>,
}

fn today() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

pub fn resolve_default_project_directory(
    app: &AppHandle,
) -> Result<DefaultProjectDirectory, String> {
    let settings = read_settings(app)?;
    Ok(settings
        .workspaces
        .directory(&system_root(app)?, &today(), &settings.private_roots(app)?))
}

#[tauri::command]
pub async fn get_default_project_directory(
    app: AppHandle,
) -> Result<DefaultProjectDirectory, String> {
    tauri::async_runtime::spawn_blocking(move || resolve_default_project_directory(&app))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_default_project_directory(
    app: AppHandle,
    path: Option<PathBuf>,
) -> Result<DefaultProjectDirectory, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = lock_storage(&app)?;
        let mut settings = read_settings(&app)?;
        let default = system_root(&app)?;
        settings.workspaces.select(path, &default)?;
        let directory =
            settings
                .workspaces
                .directory(&default, &today(), &settings.private_roots(&app)?);
        if let Some(error) = directory.error {
            return Err(error);
        }
        write_settings(&app, &settings)?;
        Ok(directory)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn reveal_path_in_explorer(path: String) -> Result<(), String> {
    let target = PathBuf::from(path);
    if !target.is_absolute() {
        return Err("只能打开绝对本地路径".to_string());
    }
    if !target.is_file() && !target.is_dir() {
        return Err("只能定位到已存在的文件或文件夹".to_string());
    }
    if target.is_dir() {
        tauri_plugin_opener::open_path(&target, None::<&str>)
            .map_err(|error| format!("打开文件夹失败：{error}"))
    } else {
        tauri_plugin_opener::reveal_item_in_dir(&target)
            .map_err(|error| format!("定位文件失败：{error}"))
    }
}

#[cfg(test)]
#[path = "workspace_tests.rs"]
mod tests;
