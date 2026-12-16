use crate::skill_files::{backup_skill, copy_skill, plain_directory, skill_entries};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

pub const SKILL_NAME: &str = "image-gen";
pub const CS_DOCS_SKILL_NAME: &str = "cs-docs";

const DOC_AUDIT: &str = "project-doc-audit";
const BUILTINS: &[&str] = &[
    SKILL_NAME, CS_DOCS_SKILL_NAME, "amap", "project-management-docs", DOC_AUDIT, "local-credential-memory",
];
const BASELINE: &str = ".xizhou-builtin.sha256";

fn resolve_source(resource_root: &Path, skill_name: &str, development_root: Option<&Path>) -> Result<PathBuf, String> {
    // Tauri normally preserves parent resource paths under _up_. Debug/no-bundle
    // layouts may expose the same resource directly below resource_dir.
    let bundled_roots = [
        resource_root.join("_up_").join("bundled").join("skills"),
        resource_root.join("bundled").join("skills"),
    ];
    for root in bundled_roots {
        let candidate = root.join(skill_name);
        if candidate.join("SKILL.md").is_file() {
            return Ok(candidate);
        }
    }
    if let Some(root) = development_root {
        let candidate = root.join(skill_name);
        if candidate.join("SKILL.md").is_file() {
            return Ok(candidate);
        }
    }
    Err(format!("找不到内置 Skill：{skill_name}，请重新构建或安装应用"))
}

fn source(app: &AppHandle, skill_name: &str) -> Result<PathBuf, String> {
    let resource_root = app.path().resource_dir()
        .map_err(|error| format!("无法解析内置 Skill 资源目录：{error}"))?;
    #[cfg(debug_assertions)]
    let development_root = Some(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../bundled/skills"));
    #[cfg(not(debug_assertions))]
    let development_root: Option<PathBuf> = None;
    resolve_source(&resource_root, skill_name, development_root.as_deref())
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Update {
    Current,
    Modified,
    Available { installed: String, bundled: String },
    Untracked { installed: String, bundled: String },
    Failed { error: String },
}

// Hash relative names and content separately so a rename or empty directory counts as a change.
fn snapshot(dir: &Path) -> Result<(String, Option<String>), String> {
    let mut hash = Sha256::new();
    let mut baseline = None;
    for (relative, directory) in skill_entries(dir)? {
        let path = dir.join(&relative);
        if relative == Path::new(BASELINE) {
            let value = fs::read_to_string(path).map_err(|e| format!("无法读取安装记录：{e}"))?;
            if value.len() != 64 || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("安装记录损坏，已保留本地副本".into());
            }
            baseline = Some(value);
            continue;
        }
        hash.update(relative.to_str().ok_or("技能文件名无效")?.replace('\\', "/"));
        hash.update([0, u8::from(directory)]);
        if !directory {
            hash.update(Sha256::digest(fs::read(path).map_err(|e| format!("读取技能文件失败：{e}"))?));
        }
    }
    Ok((format!("{:x}", hash.finalize()), baseline))
}

fn package_hash(bundled_dir: &Path) -> Result<String, String> {
    let (bundled, marker) = snapshot(bundled_dir)?;
    if marker.is_some() || !bundled_dir.join("SKILL.md").is_file() {
        return Err("随包技能格式无效".into());
    }
    Ok(bundled)
}

fn check(installed_dir: &Path, bundled: &str) -> Result<Update, String> {
    let (installed, baseline) = snapshot(installed_dir)?;
    let bundled = bundled.to_owned();
    Ok(if installed == bundled {
        Update::Current
    } else if let Some(original) = baseline {
        if original == installed { Update::Available { installed, bundled } } else { Update::Modified }
    } else {
        Update::Untracked { installed, bundled }
    })
}

fn stage(home: &Path, source: &Path) -> Result<(tempfile::TempDir, String), String> {
    let staging = tempfile::Builder::new().prefix(".skill-").tempdir_in(home).map_err(|e| e.to_string())?;
    let pending = staging.path().join("new");
    copy_skill(source, &pending)?;
    let hash = package_hash(&pending)?;
    fs::write(pending.join(BASELINE), &hash).map_err(|e| format!("写入技能安装记录失败：{e}"))?;
    Ok((staging, hash))
}

fn install(app: AppHandle, skill_name: &str, label: &str) -> Result<String, String> {
    let source = source(&app, skill_name)?;
    let home = crate::codex_home::resolve_codex_home(&app)?;
    let root = home.join("skills");
    fs::create_dir_all(&root).map_err(|error| format!("创建 Skill 目录失败：{error}"))?;
    plain_directory(&root)?;
    let destination = root.join(skill_name);
    if destination.exists() {
        return Err(format!("{label} Skill 已安装"));
    }
    let (staging, _) = stage(&home, &source)?;
    fs::rename(staging.path().join("new"), &destination).map_err(|error| format!("完成 Skill 安装失败：{error}"))?;
    Ok(destination.join("SKILL.md").to_string_lossy().into_owned())
}

fn checked_home(app: &AppHandle, expected: &Path) -> Result<PathBuf, String> {
    let home = crate::codex_home::resolve_codex_home(app)?;
    if !expected.is_absolute() || home != expected.canonicalize().map_err(|e| e.to_string())? {
        return Err("数据目录已切换，请重新打开技能页".into());
    }
    Ok(home)
}

#[tauri::command]
pub async fn builtin_skill_updates(app: AppHandle, codex_home: PathBuf) -> Result<BTreeMap<String, Update>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = checked_home(&app, &codex_home)?.join("skills");
        let mut updates = BTreeMap::new();
        if !root.try_exists().map_err(|e| e.to_string())? { return Ok(updates); }
        plain_directory(&root)?;
        for &name in BUILTINS {
            let installed = root.join(name);
            if !installed.try_exists().map_err(|e| e.to_string())? { continue; }
            let status = source(&app, name).and_then(|dir| check(&installed, &package_hash(&dir)?))
                .unwrap_or_else(|error| Update::Failed { error });
            updates.insert(name.to_owned(), status);
        }
        Ok(updates)
    }).await.map_err(|e| e.to_string())?
}

fn replace(home: &Path, target: &Path, pending: &Path, bundled: &str, expected: &Update) -> Result<(), String> {
    if !matches!(expected, Update::Available {..} | Update::Untracked {..}) {
        return Err("该技能不可直接更新".into());
    }
    if check(target, bundled)? != *expected {
        return Err("技能内容已变化，请重新核对后更新".into());
    }
    let backup = backup_skill(home, target)?;
    // Recheck the directory actually moved, including its baseline, before publishing.
    let publish = || {
        if check(&backup, bundled)? != *expected {
            return Err("备份期间技能内容已变化".to_string());
        }
        fs::rename(pending, target).map_err(|e| format!("切换技能版本失败：{e}"))
    };
    if let Err(error) = publish() {
        return match fs::rename(&backup, target) {
            Ok(()) => Err(format!("{error}，已恢复原版本")),
            Err(restore) => Err(format!("{error}，自动恢复失败：{restore}。原版本保存在 {}", backup.display())),
        };
    }
    Ok(())
}

#[tauri::command]
pub async fn update_builtin_skill(app: AppHandle, codex_home: PathBuf, name: String, expected: Update) -> Result<(), String> {
    if !BUILTINS.contains(&name.as_str()) { return Err("仅可更新栖舟随包技能".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let home = checked_home(&app, &codex_home)?;
        plain_directory(&home.join("skills"))?;
        let (staging, hash) = stage(&home, &source(&app, &name)?)?;
        replace(&home, &home.join("skills").join(name), &staging.path().join("new"), &hash, &expected)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn install_builtin_skill(app: AppHandle) -> Result<String, String> {
    install(app, SKILL_NAME, "image-gen")
}

#[tauri::command]
pub fn install_builtin_cs_docs(app: AppHandle) -> Result<String, String> {
    install(app, CS_DOCS_SKILL_NAME, "cs-docs")
}

#[tauri::command]
pub fn install_builtin_amap(app: AppHandle) -> Result<String, String> {
    install(app, "amap", "高德地图")
}

#[tauri::command]
pub fn install_builtin_project_docs(app: AppHandle) -> Result<String, String> {
    install(app, "project-management-docs", "项目文档管理")
}

#[tauri::command]
pub fn install_builtin_project_doc_audit(app: AppHandle) -> Result<String, String> {
    install(app, DOC_AUDIT, "项目文档质量治理规范")
}

#[tauri::command]
pub fn install_builtin_credentials(app: AppHandle) -> Result<String, String> {
    install(app, "local-credential-memory", "凭证管理")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(tracked: bool) -> (tempfile::TempDir, PathBuf, PathBuf) {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("bundle");
        let installed = root.path().join("skills/amap");
        fs::create_dir_all(installed.join("scripts")).unwrap();
        fs::write(installed.join("SKILL.md"), "old").unwrap();
        fs::write(installed.join("scripts/old.py"), "old").unwrap();
        if tracked {
            fs::write(installed.join(BASELINE), package_hash(&installed).unwrap()).unwrap();
        }
        fs::create_dir(&source).unwrap();
        fs::write(source.join("SKILL.md"), "new").unwrap();
        (root, source, installed)
    }

    #[test]
    fn tracked_and_confirmed_legacy_updates_preserve_the_entire_old_tree() {
        for tracked in [true, false] {
            let (root, source, installed) = fixture(tracked);
            let home = root.path();
            let (staging, hash) = stage(home, &source).unwrap();
            let expected = check(&installed, &hash).unwrap();
            let json = serde_json::to_value(&expected).unwrap();
            assert_eq!(json["state"], if tracked { "available" } else { "untracked" });
            replace(home, &installed, &staging.path().join("new"), &hash, &expected).unwrap();
            assert_eq!(snapshot(&installed).unwrap(), (hash.clone(), Some(hash)));
            assert!(!installed.join("scripts").exists());
            let backup = fs::read_dir(home.join("uninstalled-skills")).unwrap().next().unwrap().unwrap().path();
            assert_eq!(fs::read_to_string(backup.join("scripts/old.py")).unwrap(), "old");
            assert_eq!(backup.join(BASELINE).exists(), tracked);
        }
    }

    #[test]
    fn changed_files_or_package_invalidate_the_update_before_backup() {
        let (root, source, installed) = fixture(true);
        let home = root.path();
        let (staging, hash) = stage(home, &source).unwrap();
        let pending = staging.path().join("new");
        let expected = check(&installed, &hash).unwrap();
        assert!(replace(home, &installed, &pending, "different", &expected).is_err());
        fs::write(installed.join("scripts/old.py"), "user").unwrap();
        assert_eq!(check(&installed, &hash).unwrap(), Update::Modified);
        for status in [expected, Update::Modified] {
            assert!(replace(home, &installed, &pending, &hash, &status).is_err());
        }
        assert_eq!(fs::read_to_string(installed.join("scripts/old.py")).unwrap(), "user");
        assert!(!home.join("uninstalled-skills").exists());
    }

    #[test]
    fn unknown_copy_cannot_be_silently_promoted_and_bad_markers_fail_closed() {
        let (root, source, installed) = fixture(false);
        let (staging, hash) = stage(root.path(), &source).unwrap();
        let forged = Update::Available { installed: snapshot(&installed).unwrap().0, bundled: hash.clone() };
        assert!(replace(root.path(), &installed, &staging.path().join("new"), &hash, &forged).is_err());
        fs::write(installed.join(BASELINE), "broken").unwrap();
        assert!(check(&installed, &hash).is_err());
        assert!(!root.path().join("uninstalled-skills").exists());
    }

    #[test]
    fn additions_deletions_and_oversize_trees_are_not_update_candidates() {
        let (_root, source, installed) = fixture(true);
        let hash = package_hash(&source).unwrap();
        fs::create_dir(installed.join("notes")).unwrap();
        assert_eq!(check(&installed, &hash).unwrap(), Update::Modified);
        fs::remove_dir(installed.join("notes")).unwrap();
        fs::remove_file(installed.join("scripts/old.py")).unwrap();
        assert_eq!(check(&installed, &hash).unwrap(), Update::Modified);
        fs::File::create(installed.join("large")).unwrap().set_len(21 * 1024 * 1024).unwrap();
        assert!(check(&installed, &hash).unwrap_err().contains("20 MiB"));
    }

    #[test]
    fn backup_and_publish_errors_leave_original_at_same_path() {
        for block_backup in [true, false] {
            let (root, source, installed) = fixture(true);
            let home = root.path();
            if block_backup { fs::write(home.join("uninstalled-skills"), "blocked").unwrap(); }
            let hash = package_hash(&source).unwrap();
            let expected = check(&installed, &hash).unwrap();
            let error = replace(home, &installed, &home.join("missing"), &hash, &expected).unwrap_err();
            if !block_backup { assert!(error.contains("已恢复原版本")); }
            assert_eq!(check(&installed, &hash).unwrap(), expected);
        }
    }

    #[test]
    fn packaged_skills_install_without_development_source() {
        let root = tempfile::tempdir().unwrap();
        for &name in BUILTINS {
            let packaged = root.path().join("_up_/bundled/skills").join(name);
            fs::create_dir_all(packaged.join("scripts")).unwrap();
            fs::write(packaged.join("SKILL.md"), "packaged skill").unwrap();
            fs::write(packaged.join("scripts/helper.py"), "helper").unwrap();
            let source = resolve_source(root.path(), name, None).unwrap();
            assert_eq!(source, packaged);
            let (staged, hash) = stage(root.path(), &source).unwrap();
            let installed = staged.path().join("new");
            assert_eq!(check(&installed, &hash).unwrap(), Update::Current);
            assert_eq!(fs::read_to_string(installed.join("scripts/helper.py")).unwrap(), "helper");
        }
    }

    #[test]
    fn development_fallback_is_explicit_and_packaged_source_wins() {
        let root = tempfile::tempdir().unwrap();
        let dev = root.path().join("development");
        fs::create_dir_all(dev.join("amap")).unwrap();
        fs::write(dev.join("amap/SKILL.md"), "development").unwrap();
        assert!(resolve_source(root.path(), "amap", None).is_err());
        assert_eq!(resolve_source(root.path(), "amap", Some(&dev)).unwrap(), dev.join("amap"));
        let packaged = root.path().join("_up_/bundled/skills/amap");
        fs::create_dir_all(&packaged).unwrap();
        fs::write(packaged.join("SKILL.md"), "packaged").unwrap();
        assert_eq!(resolve_source(root.path(), "amap", Some(&dev)).unwrap(), packaged);
    }

    #[test]
    fn direct_resource_layout_is_supported_without_exposing_a_path_on_failure() {
        let root = tempfile::tempdir().unwrap();
        let direct = root.path().join("bundled/skills/cs-docs");
        fs::create_dir_all(&direct).unwrap();
        fs::write(direct.join("SKILL.md"), "direct resource").unwrap();
        assert_eq!(resolve_source(root.path(), "cs-docs", None).unwrap(), direct);
        let error = resolve_source(root.path(), "missing", None).unwrap_err();
        assert_eq!(error, "找不到内置 Skill：missing，请重新构建或安装应用");
        assert!(!error.contains(root.path().to_string_lossy().as_ref()));
    }
}
