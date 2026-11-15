//! motli as an app: the web surface (ts/web) in a native window. Everything the games need
//! runs in the page, so there are no commands here; online play connects peer to peer over
//! WebRTC, as in a browser.

/// Runs the app. On mobile this is the entry point the iOS and Android projects call
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running motli");
}
