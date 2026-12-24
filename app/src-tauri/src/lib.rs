/// Schlanke Hülle: Die App selbst läuft als Web-Oberfläche, nativ sind nur
/// Dateidialoge und Dateizugriff.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("SkriptKid konnte nicht starten");
}
