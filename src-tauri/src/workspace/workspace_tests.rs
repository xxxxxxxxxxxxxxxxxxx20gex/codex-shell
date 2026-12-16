use super::{DEFAULT_PROJECT_ROOT_NAME, WorkspaceRoots, display, reveal_path_in_explorer};
use std::fs;

#[test]
fn builds_a_product_isolated_daily_project_directory() {
    let temp = tempfile::tempdir().unwrap();
    let default = temp.path().join(DEFAULT_PROJECT_ROOT_NAME);
    let roots = WorkspaceRoots::default();
    let workspace = roots.directory(&default, "2026-08-10", &[]);
    assert_eq!(
        workspace.root_path,
        display(&temp.path().join("Codex-Shell"))
    );
    let path = workspace.path.unwrap();
    assert_eq!(path, default.join("2026-08-10"));
    assert!(path.is_dir());
    assert!(!workspace.custom);
}

#[test]
fn switches_and_restores_without_moving_files_or_forgetting_daily_roots() {
    let temp = tempfile::tempdir().unwrap();
    let default = temp.path().join("default");
    let mut roots = WorkspaceRoots::default();
    for name in ["one", "two", "one"] {
        let folder = temp.path().join(name);
        fs::create_dir_all(&folder).unwrap();
        roots.select(Some(folder.clone()), &default).unwrap();
        let active = roots.directory(&default, "2026-12-16", &[]);
        assert!(active.custom);
        let path = active.path.unwrap();
        assert_eq!(
            path.canonicalize().unwrap(),
            folder.join("2026-12-16").canonicalize().unwrap()
        );
        fs::write(path.join("file.txt"), name).unwrap();
    }
    assert!(!default.exists());
    let mut saved: WorkspaceRoots =
        serde_json::from_value(serde_json::to_value(roots).unwrap()).unwrap();
    saved.select(None, &default).unwrap();
    let restored = saved.directory(&default, "2026-12-17", &[]);
    assert!(!restored.custom);
    assert_eq!(restored.root_paths.len(), 3);
    let restored_path = restored.path.unwrap();
    assert!(restored_path.is_dir());
    assert!(!restored_path.join("file.txt").exists());
    for name in ["one", "two"] {
        assert_eq!(
            fs::read_to_string(temp.path().join(name).join("2026-12-16/file.txt")).unwrap(),
            name
        );
    }
}

#[test]
fn refuses_invalid_private_and_unavailable_workspaces_without_fallback() {
    let temp = tempfile::tempdir().unwrap();
    let default = temp.path().join("default");
    let private = temp.path().join("private");
    let folder = private.join("work");
    fs::create_dir_all(&folder).unwrap();
    let mut roots = WorkspaceRoots::default();
    assert!(roots.select(Some("relative".into()), &default).is_err());
    roots.select(Some(folder.clone()), &default).unwrap();
    for home in [private, folder.clone(), folder.join("data")] {
        assert!(
            roots
                .directory(&default, "2026-12-16", &[home])
                .error
                .is_some()
        );
    }
    assert!(!folder.join("2026-12-16").exists());
    fs::remove_dir(&folder).unwrap();
    let offline = roots.directory(&default, "2026-12-16", &[]);
    assert!(offline.path.is_none());
    assert!(offline.error.is_some());
    assert_eq!(offline.root_paths.len(), 2);
    assert!(!default.exists());
}

#[test]
fn switching_data_storage_respects_old_and_active_workspaces() {
    let temp = tempfile::tempdir().unwrap();
    let default = temp.path().join("default");
    let mut roots = WorkspaceRoots::default();
    for name in ["one", "two"] {
        let path = temp.path().join(name);
        fs::create_dir(&path).unwrap();
        roots.select(Some(path), &default).unwrap();
    }
    for name in ["default", "one", "two"] {
        assert!(
            roots
                .validate_home(default.clone(), &temp.path().join(name).join("data"))
                .is_err()
        );
    }
    assert!(
        roots
            .validate_home(default, &temp.path().join("separate"))
            .is_ok()
    );
}

#[test]
fn rejects_relative_and_missing_explorer_targets() {
    assert!(reveal_path_in_explorer("relative.txt".into()).is_err());
    let directory = tempfile::tempdir().unwrap();
    assert!(
        reveal_path_in_explorer(
            directory
                .path()
                .join("missing.txt")
                .to_string_lossy()
                .into_owned()
        )
        .is_err()
    );
}

#[test]
#[ignore = "opens Windows Explorer; run explicitly on an interactive desktop"]
fn reveals_file_on_windows_desktop() {
    let path = std::env::var("CS_EXPLORER_TEST_PATH").expect("set a real file path");
    reveal_path_in_explorer(path).unwrap();
}
