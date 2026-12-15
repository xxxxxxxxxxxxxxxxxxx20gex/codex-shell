use super::{prepare_default_path, storage, validate_isolated_path};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

static NEXT_TEST_DIRECTORY: AtomicUsize = AtomicUsize::new(0);

#[test]
#[ignore = "invoked by the isolated Core storage probe"]
fn migrate_probe_fixture() {
    let source = PathBuf::from(std::env::var_os("XIZHOU_PROBE_SOURCE").unwrap())
        .canonicalize()
        .unwrap();
    let parent = PathBuf::from(std::env::var_os("XIZHOU_PROBE_PARENT").unwrap())
        .canonicalize()
        .unwrap();
    assert_eq!(
        source.parent(),
        Some(std::env::temp_dir().canonicalize().unwrap().as_path())
    );
    assert!(
        source
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("cs-runtime-upgrade-")
    );
    assert!(
        parent
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with(".xizhou-storage-probe-")
    );
    storage::migrate(&source, &parent).unwrap();
}

struct TestDirectory(PathBuf);

impl TestDirectory {
    fn new(name: &str) -> Self {
        let sequence = NEXT_TEST_DIRECTORY.fetch_add(1, Ordering::Relaxed);
        Self(std::env::temp_dir().join(format!(
            "codex-shell-{name}-{}-{sequence}",
            std::process::id()
        )))
    }
}

impl Drop for TestDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn rejects_paths_that_overlap_official_codex_home() {
    let user_home = PathBuf::from("C:\\Users\\example");
    let official_home = user_home.join(".codex");

    assert!(validate_isolated_path(&official_home, &official_home).is_err());
    assert!(validate_isolated_path(&official_home.join("nested"), &official_home).is_err());
    assert!(validate_isolated_path(&user_home, &official_home).is_err());
    assert!(validate_isolated_path(&user_home.join(".codex-shell"), &official_home).is_ok());
    assert!(
        validate_isolated_path(
            &PathBuf::from(r"\\?\C:\Users\example\.codex\data"),
            &official_home
        )
        .is_err()
    );
}

#[test]
fn migrates_only_the_copy_including_archives_and_attachments() {
    let source = tempfile::tempdir().unwrap();
    let dest = tempfile::tempdir().unwrap();
    let root = source.path().canonicalize().unwrap();
    for folder in [
        "sessions",
        "archived_sessions",
        "attachments",
        "skills",
        ".tmp",
    ] {
        fs::create_dir(root.join(folder)).unwrap();
        fs::write(root.join(folder).join("fixture"), b"test").unwrap();
    }
    let usage = serde_json::to_value(storage::usage(&root, &root).unwrap()).unwrap();
    assert_eq!(usage["conversations"], 8);
    assert_eq!(usage["other"], 8);
    assert_eq!(usage["attachments"], 4);
    let db = rusqlite::Connection::open(root.join("state_5.sqlite")).unwrap();
    db.execute_batch("CREATE TABLE threads(id TEXT PRIMARY KEY, rollout_path TEXT)")
        .unwrap();
    for dir in ["sessions", "archived_sessions"] {
        db.execute(
            "INSERT INTO threads VALUES (?1,?2)",
            (dir, root.join(dir).join("fixture").to_string_lossy()),
        )
        .unwrap();
    }
    drop(db);
    let target = storage::migrate(&root, &dest.path().canonicalize().unwrap()).unwrap();
    assert!(!target.join(".tmp").exists());
    assert_eq!(
        storage::previous_homes(&target).unwrap(),
        vec![storage::display(&root)]
    );
    for path in [&root, &target] {
        assert_eq!(fs::read(path.join("attachments/fixture")).unwrap(), b"test");
        assert_eq!(fs::read(path.join("skills/fixture")).unwrap(), b"test");
        let db = rusqlite::Connection::open(path.join("state_5.sqlite")).unwrap();
        for dir in ["sessions", "archived_sessions"] {
            let value: String = db
                .query_row(
                    "SELECT rollout_path FROM threads WHERE id = ?1",
                    [dir],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(
                PathBuf::from(value).canonicalize().unwrap(),
                path.join(dir).join("fixture")
            );
        }
    }
}

#[test]
fn migration_rejects_overlap_nonempty_and_corrupt_indexes_without_publishing() {
    let source = tempfile::tempdir().unwrap();
    let nested = tempfile::tempdir_in(source.path()).unwrap();
    let dest = tempfile::tempdir().unwrap();
    assert!(storage::migrate(source.path(), nested.path()).is_err());
    assert!(storage::migrate(dest.path(), source.path()).is_err());
    for db in ["state_5.sqlite", "state_6.sqlite"] {
        fs::write(source.path().join(db), b"bad").unwrap();
        assert!(storage::migrate(source.path(), dest.path()).is_err());
        assert!(super::directory_is_empty(dest.path()).unwrap());
        assert_eq!(fs::read(source.path().join(db)).unwrap(), b"bad");
    }
}

#[test]
fn migrates_legacy_home_before_using_new_default() {
    let root = TestDirectory::new("codex-home-migration");
    let legacy_home = root.0.join("legacy");
    let default_home = root.0.join(".codex-shell");
    let official_home = root.0.join(".codex");
    fs::create_dir_all(legacy_home.join("sessions")).expect("create legacy sessions");
    fs::write(legacy_home.join("sessions").join("thread.jsonl"), "thread")
        .expect("write legacy thread");

    let resolved = prepare_default_path(&default_home, &legacy_home, &official_home)
        .expect("migrate legacy home");

    assert_eq!(
        resolved,
        default_home.canonicalize().expect("canonical default home")
    );
    assert!(!legacy_home.exists());
    assert_eq!(
        fs::read_to_string(default_home.join("sessions").join("thread.jsonl"))
            .expect("read migrated thread"),
        "thread"
    );
}

#[test]
fn migrates_legacy_home_when_new_default_is_empty() {
    let root = TestDirectory::new("codex-home-empty-default");
    let legacy_home = root.0.join("legacy");
    let default_home = root.0.join(".codex-shell");
    let official_home = root.0.join(".codex");
    fs::create_dir_all(&default_home).expect("create empty default home");
    fs::create_dir_all(legacy_home.join("sessions")).expect("create legacy sessions");
    fs::write(legacy_home.join("sessions").join("thread.jsonl"), "thread")
        .expect("write legacy thread");

    prepare_default_path(&default_home, &legacy_home, &official_home)
        .expect("migrate into empty default home");

    assert!(!legacy_home.exists());
    assert_eq!(
        fs::read_to_string(default_home.join("sessions").join("thread.jsonl"))
            .expect("read migrated thread"),
        "thread"
    );
}

#[test]
fn rejects_two_non_empty_homes_without_modifying_either() {
    let root = TestDirectory::new("codex-home-conflict");
    let legacy_home = root.0.join("legacy");
    let default_home = root.0.join(".codex-shell");
    let official_home = root.0.join(".codex");
    fs::create_dir_all(&legacy_home).expect("create legacy home");
    fs::create_dir_all(&default_home).expect("create default home");
    fs::write(legacy_home.join("legacy.txt"), "legacy").expect("write legacy data");
    fs::write(default_home.join("default.txt"), "default").expect("write default data");

    let error = prepare_default_path(&default_home, &legacy_home, &official_home)
        .expect_err("conflicting homes must be rejected");

    assert!(error.contains("两个非空"));
    assert_eq!(
        fs::read_to_string(legacy_home.join("legacy.txt")).expect("legacy data remains"),
        "legacy"
    );
    assert_eq!(
        fs::read_to_string(default_home.join("default.txt")).expect("default data remains"),
        "default"
    );
}
