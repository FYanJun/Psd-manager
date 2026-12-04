//! 桌面程序入口，启动由库模块装配的 Tauri 应用。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    psd_manager_lib::run();
}
