use std::{
    collections::{BTreeMap, BTreeSet},
    env, fs,
    io::Read,
    path::PathBuf,
};

#[path = "src/desktop_pet/gif_data.rs"]
mod gif_data;

// Only an explicit local Debug build can embed a pack. Never scan unrelated files.
fn pet_preview() {
    println!("cargo:rerun-if-env-changed=XIZHOU_DEBUG_PET_PACK");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let mut table = String::from("&[\n");
    if env::var("PROFILE").as_deref() == Ok("debug")
        && let Some(source) = env::var_os("XIZHOU_DEBUG_PET_PACK").filter(|s| !s.is_empty())
    {
        let root = fs::canonicalize(source).expect("Invalid pet pack directory");
        let groups: BTreeMap<String, Vec<String>> =
            serde_json::from_str(include_str!("../src/features/desktopPet/petPicks.json"))
                .expect("Invalid pet picks");
        let tags: BTreeSet<_> = groups.into_values().flatten().collect();
        let mut total = 0;
        for (index, tag) in tags.iter().enumerate() {
            let path = root.join(format!("{tag}.gif"));
            let file = fs::canonicalize(&path).unwrap_or_else(|e| panic!("{tag}.gif: {e}"));
            assert!(
                file.starts_with(&root) && file.is_file(),
                "Invalid asset: {tag}"
            );
            println!("cargo:rerun-if-changed={}", path.display());
            let mut data = Vec::new();
            fs::File::open(file)
                .unwrap()
                .take(2 * 1024 * 1024 + 1)
                .read_to_end(&mut data)
                .unwrap();
            total += data.len();
            assert!(
                data.len() <= 2 * 1024 * 1024 && total <= 96 * 1024 * 1024,
                "Pet pack too large: {tag}"
            );
            let (duration, _) =
                gif_data::inspect(&data, false).unwrap_or_else(|e| panic!("{tag}: {e}"));
            assert!(duration > 0, "Not an animated GIF: {tag}");
            // Embed precisely the validated bytes, not the caller's path.
            fs::write(out.join(format!("pet-{index}.gif")), data).unwrap();
            table.push_str(&format!(
                "({tag:?}, include_bytes!(\"pet-{index}.gif\")),\n"
            ));
        }
        println!(
            "cargo:warning=Local Debug preview: {} pet clips",
            tags.len()
        );
    }
    table.push(']');
    fs::write(out.join("pet_preview.rs"), table).unwrap();
}

fn main() {
    pet_preview();
    // Tauri copies sidecars only when this build script runs. Track staged
    // binaries so an incremental build cannot retain the previous Runtime.
    println!("cargo:rerun-if-changed=binaries");
    // Track new skill directories as well as files already known to Tauri.
    println!("cargo:rerun-if-changed=../bundled/skills");
    // Native resources must be rebuilt when the application icon changes.
    println!("cargo:rerun-if-changed=icons");
    let pet = tauri_build::InlinedPlugin::new().commands(&[
        "clips",
        "clip_media",
        "count",
        "edit_library",
        "set_visible",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().plugin("desktop-pet", pet))
        .expect("Tauri build failed");
}
