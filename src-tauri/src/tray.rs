//! Icono en la bandeja del sistema: acceso rápido con la ventana oculta.

use crate::models::StopReason;
use crate::state::AppState;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Manager};

pub const TOOLTIP: &str = "Viper — F6 inicia/detiene";

/// Muestra y enfoca la ventana principal (aunque estuviera oculta o minimizada).
pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Cierra la app de verdad: suelta cualquier tecla y termina el proceso.
pub fn quit(app: &AppHandle) {
    app.state::<AppState>().stop_all(StopReason::Manual);
    app.exit(0);
}

pub fn build(app: &App) -> tauri::Result<()> {
    let show = MenuItemBuilder::with_id("show", "Mostrar Viper").build(app)?;
    let toggle = MenuItemBuilder::with_id("toggle", "Iniciar / detener  (F6)").build(app)?;
    let quit_item = MenuItemBuilder::with_id("quit", "Salir").build(app)?;
    let menu = MenuBuilder::new(app).items(&[&show, &toggle]).separator().item(&quit_item).build()?;

    TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().cloned().expect("falta el icono de la app"))
        .tooltip(TOOLTIP)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_window(app),
            "toggle" => app.state::<AppState>().toggle_clicker(),
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            // Clic izquierdo sobre el icono abre la ventana.
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}
