use super::{
    LIMIT,
    library::{MAX_CLIPS, linked},
    scan_pack,
};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::LazyLock,
};

pub(super) fn originals(root: &Path) -> Result<HashSet<[u8; 32]>, String> {
    static BUNDLED_HASHES: LazyLock<HashSet<[u8; 32]>> = LazyLock::new(|| {
        super::BUNDLED
            .iter()
            .map(|(_, data)| Sha256::digest(data).into())
            .collect()
    });
    let mut hashes = BUNDLED_HASHES.clone();
    scan_pack(root, |_, header, file| {
        let mut bytes = header.to_vec();
        file.take(LIMIT - header.len() as u64)
            .read_to_end(&mut bytes)?;
        hashes.insert(Sha256::digest(bytes).into());
        Ok(true)
    })?;
    Ok(hashes)
}

// Store a portable collection key, never the absolute source or unrelated folder names.
pub(super) fn tag(path: &Path) -> Option<String> {
    let scene = path.parent()?;
    let role = scene.parent()?.file_name()?.to_str()?;
    let category = scene.file_name()?.to_str()?;
    if !matches!(role, "小白" | "小金毛" | "双狗")
        || !matches!(
            category,
            "待机"
                | "打招呼"
                | "开心"
                | "爱心"
                | "干饭"
                | "睡觉"
                | "跳舞"
                | "才艺"
                | "工作"
                | "跑动"
                | "倾听"
                | "害羞"
                | "打闹"
                | "特写"
                | "场景"
        )
    {
        return None;
    }
    let stem: String = path.file_stem()?.to_str()?.chars().take(64).collect();
    Some(format!("{role}/{category}/{stem}"))
}

pub(super) fn files(path: &Path, selected: Option<Vec<String>>) -> Result<Vec<PathBuf>, String> {
    if !path.is_absolute()
        || selected
            .as_ref()
            .is_some_and(|keys| keys.len() > 256 || keys.iter().any(|k| k.len() > 256))
    {
        return Err("请选择本地素材文件夹".into());
    }
    let mut todo = vec![(path.to_owned(), 0)];
    let mut paths = Vec::new();
    let mut seen = 0;
    while let Some((dir, depth)) = todo.pop() {
        let meta = dir.symlink_metadata().map_err(|e| e.to_string())?;
        if linked(&meta) || !meta.is_dir() {
            return Err("请选择普通文件夹".into());
        }
        for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
            seen += 1;
            if seen > 4096 {
                return Err("目录超过 4096 项，请选择更小的素材文件夹".into());
            }
            let file = entry.map_err(|e| e.to_string())?.path();
            let attr = file.symlink_metadata().map_err(|e| e.to_string())?;
            if linked(&attr) {
                continue;
            }
            if attr.is_dir() && depth < 4 {
                todo.push((file, depth + 1));
            } else if attr.is_file()
                && file
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("gif"))
                && selected
                    .as_ref()
                    .is_none_or(|keys| tag(&file).is_some_and(|key| keys.contains(&key)))
            {
                paths.push(file);
                if paths.len() > MAX_CLIPS {
                    return Err(format!("一次最多导入 {MAX_CLIPS} 个 GIF，请分目录选择"));
                }
            }
        }
    }
    if paths.is_empty() {
        return Err(if selected.is_some() {
            "未匹配精选动作，请保留角色/场景/文件名目录结构，或选择全部 GIF"
        } else {
            "文件夹内未找到 GIF"
        }
        .into());
    }
    paths.sort();
    Ok(paths)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selection_only_matches_qualified_paths() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("小白/开心");
        fs::create_dir_all(&folder).unwrap();
        let picked = folder.join("完成_3弹.GIF");
        fs::write(&picked, []).unwrap();
        fs::write(root.path().join("完成_3弹.gif"), []).unwrap();
        fs::write(folder.join("ignore.txt"), []).unwrap();
        assert_eq!(
            files(root.path(), Some(vec!["小白/开心/完成_3弹".into()])).unwrap(),
            [picked]
        );
        assert_eq!(files(root.path(), None).unwrap().len(), 2);
        assert!(files(root.path(), Some(vec![])).is_err());
    }
}
