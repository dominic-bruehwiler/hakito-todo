//! Native shell of Hakito. The app logic lives in TypeScript and is shared with
//! the web version. Rust only does what a web view cannot do safely or at all:
//! sign-in with tokens in the system keychain, saving files, printing and
//! window behaviour.

mod auth;
mod files;

use tauri::WebviewWindow;

#[tauri::command]
fn print_page(window: WebviewWindow) -> Result<(), String> {
    window.print().map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        use tauri::Manager;
        // Must be registered first. Two instances would send the same changes twice.
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }))
            .plugin(tauri_plugin_window_state::Builder::default().build());
    }

    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .manage(auth::Session::default())
        .invoke_handler(tauri::generate_handler![
            auth::auth_sign_in,
            auth::auth_access_token,
            auth::auth_sign_out,
            files::save_download,
            print_page,
        ])
        .on_window_event(|_window, _event| {
            // macOS convention: closing hides the window, the app keeps running for reminders.
            #[cfg(target_os = "macos")]
            if let tauri::WindowEvent::CloseRequested { api, .. } = _event {
                api.prevent_close();
                let _ = _window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to start Hakito")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                use tauri::Manager;
                if let Some(window) = _app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
        });
}
