fn main() {
    // Tauri copies sidecars only when this build script runs. Track staged
    // binaries so an incremental build cannot retain the previous Runtime.
    println!("cargo:rerun-if-changed=binaries");
    // Native resources must be rebuilt when the application icon changes.
    println!("cargo:rerun-if-changed=icons");
    let pet = tauri_build::InlinedPlugin::new().commands(&[
        "clips",
        "count",
        "edit_library",
        "set_visible",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().plugin("desktop-pet", pet))
        .expect("Tauri build failed");
}
