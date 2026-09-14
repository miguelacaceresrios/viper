//! Comandos IPC expuestos al frontend. Son envoltorios finos sobre `AppState`.

use crate::error::{AppError, AppResult};
use crate::input::send;
use crate::models::*;
use crate::state::AppState;
use serde::Serialize;
use std::time::Duration;
use tauri::State;

const CAPTURE_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Serialize)]
pub struct Point {
    x: i32,
    y: i32,
}

#[tauri::command]
pub fn get_snapshot(state: State<'_, AppState>) -> Snapshot {
    state.snapshot()
}

#[tauri::command]
pub fn update_settings(state: State<'_, AppState>, settings: Settings) -> AppResult<Settings> {
    state.update_settings(settings)
}

#[tauri::command]
pub fn start_clicker(state: State<'_, AppState>) -> EngineStatus {
    state.start_clicker();
    state.status()
}

#[tauri::command]
pub fn stop_clicker(state: State<'_, AppState>) -> EngineStatus {
    state.stop_clicker(StopReason::Manual);
    state.status()
}

#[tauri::command]
pub fn stop_all(state: State<'_, AppState>) -> EngineStatus {
    state.stop_all(StopReason::Manual);
    state.status()
}

/// Espera a que el usuario pulse una tecla o botón (Esc cancela).
#[tauri::command]
pub async fn capture_hotkey(state: State<'_, AppState>) -> AppResult<Option<Hotkey>> {
    let receiver = state.hotkeys.begin_capture();
    let result = tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(CAPTURE_TIMEOUT).ok().flatten())
        .await
        .map_err(|e| AppError::Invalid(e.to_string()))?;
    state.hotkeys.cancel_capture();
    Ok(result)
}

#[tauri::command]
pub fn cancel_capture(state: State<'_, AppState>) {
    state.hotkeys.cancel_capture();
}

#[tauri::command]
pub fn get_cursor_position() -> Point {
    let (x, y) = send::cursor_position();
    Point { x, y }
}

#[tauri::command]
pub fn save_profile(state: State<'_, AppState>, profile: Profile) -> AppResult<Vec<Profile>> {
    state.save_profile(profile)
}

#[tauri::command]
pub fn delete_profile(state: State<'_, AppState>, id: String) -> AppResult<Vec<Profile>> {
    state.delete_profile(&id)
}

#[tauri::command]
pub fn apply_profile(state: State<'_, AppState>, id: String) -> AppResult<Settings> {
    state.apply_profile(&id)
}

#[tauri::command]
pub fn import_profiles(state: State<'_, AppState>, json: String) -> AppResult<Vec<Profile>> {
    state.import_profiles(&json)
}

#[tauri::command]
pub fn start_recording(state: State<'_, AppState>) -> EngineStatus {
    state.start_recording();
    state.status()
}

#[tauri::command]
pub fn stop_recording(state: State<'_, AppState>) -> AppResult<Option<Macro>> {
    state.stop_recording()
}

#[tauri::command]
pub fn save_macro(state: State<'_, AppState>, macro_def: Macro) -> AppResult<Vec<Macro>> {
    state.save_macro(macro_def)
}

#[tauri::command]
pub fn delete_macro(state: State<'_, AppState>, id: String) -> AppResult<Vec<Macro>> {
    state.delete_macro(&id)
}

#[tauri::command]
pub fn import_macros(state: State<'_, AppState>, json: String) -> AppResult<Vec<Macro>> {
    state.import_macros(&json)
}

#[tauri::command]
pub fn play_macro(state: State<'_, AppState>, id: String) -> AppResult<EngineStatus> {
    state.play_macro(&id)?;
    Ok(state.status())
}

#[tauri::command]
pub fn stop_macro(state: State<'_, AppState>) -> EngineStatus {
    state.stop_macro(StopReason::Manual);
    state.status()
}

#[tauri::command]
pub fn submit_cps_test(state: State<'_, AppState>, seconds: u32, cps: f64) -> AppResult<Stats> {
    state.submit_cps_test(seconds, cps)
}

#[tauri::command]
pub fn reset_stats(state: State<'_, AppState>) -> AppResult<Stats> {
    state.reset_stats()
}
