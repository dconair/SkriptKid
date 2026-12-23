/// Schlanke Hülle: Die App selbst läuft als Web-Oberfläche, nativ sind nur
/// Dateidialoge, Dateizugriff und auf Android die Stimmen.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());

    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_tts::init());

    builder
        .run(tauri::generate_context!())
        .expect("SkriptKid konnte nicht starten");
}
