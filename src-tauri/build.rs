fn main() {
    // tauri-build 只把 tauri.conf.json 标成重编条件。改 icon.ico 时 Cargo 会认为 exe 仍是最新的。
    println!("cargo:rerun-if-changed=icons/icon.ico");
    tauri_build::build()
}
