mod fs;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init())
        .invoke_handler(tauri::generate_handler![
            fs::read_file_chunk,
            fs::read_file,
            fs::write_file,
            fs::file_len,
            fs::exists_file,
            fs::rename_path,
            fs::remove_file,
            fs::mkdir,
            fs::remove_dir,
            fs::list_files,
            fs::list_directories,
            fs::file_count,
            fs::check_contain_files,
            fs::dir_size,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
