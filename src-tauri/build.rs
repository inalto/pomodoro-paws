fn main() {
    // Listing the app's own commands here turns each of them into a permission
    // (`allow-pk-call`, …) that a window gets only if its capability file grants it.
    // Without this list every window could call every command.
    let commands = tauri_build::AppManifest::new().commands(&[
        "pk_call",
        "mini_show",
        "mini_hide",
        "export_to_file",
        "import_read_file",
        "export_character_to_file",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("failed to run the Tauri build script");
}
