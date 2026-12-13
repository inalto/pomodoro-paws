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
        "export_sound_pack_to_file",
        // The user's own meows (see `src/sounds.rs`); granted by `capabilities/main.json`.
        "sound_list",
        "sound_read",
        "sound_add",
        "sound_update",
        "sound_remove",
        "sound_pack_read_file",
        // Phones only; granted by `capabilities/sounds-mobile.json`.
        "sound_pick_read",
        // Desktop only (see `src/updates.rs`); granted by `capabilities/updates.json`.
        "update_check",
        "update_download",
        "update_cancel",
        "update_install",
        "update_notify",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("failed to run the Tauri build script");
}
