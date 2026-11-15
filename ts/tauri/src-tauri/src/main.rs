// no console window alongside the app on Windows, in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    motli_lib::run()
}
