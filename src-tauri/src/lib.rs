//! Viper — suite de automatización para juegos.

#[cfg(not(windows))]
compile_error!("Viper usa APIs nativas de Windows (SendInput y hooks de bajo nivel); solo compila en Windows.");

mod commands;
pub mod engine;
mod error;
mod foreground;
mod hotkeys;
pub mod input;
mod models;
mod presets;
mod state;
mod storage;
mod tray;

use state::AppState;
use std::time::Duration;
use tauri::Manager;

/// Cada cuánto se comprueba la ventana en primer plano.
const FOREGROUND_POLL: Duration = Duration::from_millis(800);

pub fn run() {
    tauri::Builder::default()
        // Debe registrarse el primero: si ya hay una instancia, se muestra y enfoca en vez
        // de abrir otra. Hace falta `show()` además de `unminimize()`, porque al cerrar la
        // ventana se oculta en la bandeja y una ventana oculta no reaparece al enfocarla.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| tray::show_window(app)))
        .plugin(tauri_plugin_log::Builder::new().level(log::LevelFilter::Info).build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            let state = AppState::new(app.handle().clone())?;
            let always_on_top = state.settings().always_on_top;
            app.manage(state);

            if let Some(window) = app.get_webview_window("main") {
                if let Ok(hwnd) = window.hwnd() {
                    input::hook::set_own_window(hwnd.0 as isize);
                }
                let _ = window.set_always_on_top(always_on_top);
            }

            let (sender, receiver) = std::sync::mpsc::channel();
            hotkeys::spawn_dispatcher(app.handle().clone(), receiver);
            input::hook::install(sender)?;
            spawn_foreground_watcher(app.handle().clone());
            tray::build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Cerrar la ventana la esconde en la bandeja en vez de salir, para que
            // el atajo global (F6) siga disponible. Se sale de verdad desde el
            // menú de la bandeja ("Salir").
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_snapshot,
            commands::update_settings,
            commands::start_clicker,
            commands::stop_clicker,
            commands::stop_all,
            commands::capture_hotkey,
            commands::cancel_capture,
            commands::get_cursor_position,
            commands::save_profile,
            commands::delete_profile,
            commands::apply_profile,
            commands::import_profiles,
            commands::start_recording,
            commands::stop_recording,
            commands::save_macro,
            commands::delete_macro,
            commands::import_macros,
            commands::play_macro,
            commands::stop_macro,
            commands::submit_cps_test,
            commands::reset_stats,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Viper");
}

/// Vigila la ventana en primer plano y avisa al estado cuando cambia de juego.
fn spawn_foreground_watcher(app: tauri::AppHandle) {
    std::thread::Builder::new()
        .name("viper-foreground".into())
        .spawn(move || loop {
            std::thread::sleep(FOREGROUND_POLL);
            if let Some(exe) = foreground::foreground_executable() {
                app.state::<AppState>().on_foreground_change(&exe);
            }
        })
        .expect("no se pudo crear el hilo de detección de juego");
}
