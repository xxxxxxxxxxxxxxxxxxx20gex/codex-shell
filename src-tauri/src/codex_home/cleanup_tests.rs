use super::*;
use crate::codex_home::storage::migrate;

const SESSION: &str = "sessions/2026/rollout-first.jsonl";
const ARCHIVE: &str = "archived_sessions/rollout-second.jsonl";
const IMAGE: &str = "attachments/pasted-123.png";

fn fixture() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path().canonicalize().unwrap();
    let old = home.join(DEFAULT_DIRECTORY_NAME);
    for file in [
        SESSION,
        ARCHIVE,
        IMAGE,
        "attachments/project.png",
        "sessions/user.txt",
        "skills/local/SKILL.md",
        "config.toml",
    ] {
        let path = old.join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, b"fixture").unwrap();
    }
    let parent = home.join("target");
    fs::create_dir(&parent).unwrap();
    let new = migrate(&old, &parent).unwrap();
    (temp, old, new)
}

#[test]
fn only_removes_verified_managed_duplicates_after_confirmation() {
    let (_tmp, old, new) = fixture();
    let preview = run(&old, &new, None).unwrap();
    assert_eq!((preview.files, preview.bytes), (3, 21));
    assert!(old.join(SESSION).exists());
    let result = run(&old, &new, preview.confirmation.as_deref()).unwrap();
    assert_eq!((result.files, result.bytes, result.skipped), (3, 21, 0));
    for file in [SESSION, ARCHIVE, IMAGE] {
        assert!(!old.join(file).exists());
        assert_eq!(fs::read(new.join(file)).unwrap(), b"fixture");
    }
    for file in [
        "attachments/project.png",
        "sessions/user.txt",
        "skills/local/SKILL.md",
        "config.toml",
    ] {
        assert_eq!(fs::read(old.join(file)).unwrap(), b"fixture");
    }
    assert!(run(&old, &new, None).unwrap().confirmation.is_none());
}

#[test]
fn changes_after_preview_abort_the_whole_batch() {
    let (_tmp, old, new) = fixture();
    let preview = run(&old, &new, None).unwrap();
    fs::write(new.join(SESSION), b"changed").unwrap();
    fs::write(old.join(ARCHIVE), b"new history").unwrap();
    assert!(run(&old, &new, preview.confirmation.as_deref()).is_err());
    assert!(old.join(IMAGE).exists());
    let next = run(&old, &new, None).unwrap();
    assert_eq!((next.files, next.skipped), (1, 2));
    fs::remove_file(new.join(IMAGE)).unwrap();
    assert!(run(&old, &new, next.confirmation.as_deref()).is_err());
    assert!(old.join(IMAGE).exists());
}

#[test]
fn busy_files_and_hard_links_are_not_candidates() {
    let (_tmp, old, new) = fixture();
    let _held = File::options().write(true).open(old.join(SESSION)).unwrap();
    fs::hard_link(old.join(IMAGE), old.join("copy.png")).unwrap();
    fs::hard_link(new.join(ARCHIVE), new.join("linked.jsonl")).unwrap();
    let preview = run(&old, &new, None).unwrap();
    assert_eq!((preview.files, preview.skipped), (0, 3));
    assert!(preview.confirmation.is_none());
}

#[test]
fn requires_an_isolated_migration_not_just_an_origin_or_switch() {
    let (_tmp, old, new) = fixture();
    let home = old.parent().unwrap();
    let mut settings: RuntimeSettings =
        serde_json::from_value(serde_json::json!({"codexHome":new})).unwrap();
    assert_eq!(source(&settings, home, &new).unwrap(), Some(old.clone()));
    settings.cleanup_source = Source::Disabled;
    assert!(source(&settings, home, &new).unwrap().is_none());
    settings.cleanup_source = Source::Migrated(old.clone());
    assert_eq!(source(&settings, home, &new).unwrap(), Some(old.clone()));
    assert!(source(&settings, home, &old).unwrap().is_none());
    let official = home.join(OFFICIAL_DIRECTORY_NAME);
    fs::create_dir(&official).unwrap();
    fs::write(
        new.join(ORIGINS),
        serde_json::to_vec(&[display(&official)]).unwrap(),
    )
    .unwrap();
    assert!(source(&settings, home, &new).unwrap().is_none());
    settings.cleanup_source = Source::Migrated(official);
    assert!(source(&settings, home, &new).unwrap().is_none());
}
