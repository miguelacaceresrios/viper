//! Estado de la aplicación y orquestación de los motores.

use crate::engine::clicker::{ClickSummary, Clicker};
use crate::engine::player::{MacroPlayer, PlaybackSummary, MAX_SPEED, MIN_SPEED};
use crate::engine::recorder::Recorder;
use crate::error::{AppError, AppResult, LockExt};
use crate::hotkeys::{find_duplicate, HotkeyAction, HotkeyManager};
use crate::input::{hook, send};
use crate::models::*;
use crate::presets;
use crate::storage::Storage;
use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

pub mod events {
    pub const STATUS: &str = "engine://status";
    pub const CLICKER_TELEMETRY: &str = "clicker://telemetry";
    pub const CLICKER_FINISHED: &str = "clicker://finished";
    pub const MACRO_PROGRESS: &str = "macro://progress";
    pub const MACRO_FINISHED: &str = "macro://finished";
    pub const MACROS_CHANGED: &str = "data://macros";
    pub const STATS_CHANGED: &str = "data://stats";
    pub const PROFILE_AUTOSWITCHED: &str = "profile://autoswitched";
}

const SETTINGS_FILE: &str = "settings";
const PROFILES_FILE: &str = "profiles";
const MACROS_FILE: &str = "macros";
const STATS_FILE: &str = "stats";

const MAX_MACRO_EVENTS: usize = 200_000;
const MAX_NAME_LEN: usize = 60;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ClickerFinished {
    clicks: u64,
    reason: StopReason,
    elapsed_ms: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct MacroFinished {
    macro_id: String,
    repetitions: u32,
    reason: StopReason,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct AutoSwitched {
    profile_name: String,
    game: String,
    settings: Settings,
}

pub struct AppState {
    app: AppHandle,
    storage: Storage,
    settings: Mutex<Settings>,
    profiles: Mutex<Vec<Profile>>,
    macros: Mutex<Vec<Macro>>,
    stats: Mutex<Stats>,
    /// Último ejecutable visto en primer plano, para el cambio automático.
    last_foreground: Mutex<String>,
    pub clicker: Clicker,
    pub player: MacroPlayer,
    pub recorder: Recorder,
    pub hotkeys: HotkeyManager,
}

fn clean_name(name: &str, fallback: &str) -> String {
    let trimmed: String = name.trim().chars().take(MAX_NAME_LEN).collect();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed
    }
}

impl AppState {
    pub fn new(app: AppHandle) -> AppResult<Self> {
        let storage = Storage::new(app.path().app_data_dir()?)?;

        let mut settings: Settings = storage.load(SETTINGS_FILE).unwrap_or_default();
        settings.clicker = settings.clicker.sanitized();
        let profiles = storage.load(PROFILES_FILE).unwrap_or_else(|| {
            let seeded = presets::default_profiles();
            let _ = storage.save(PROFILES_FILE, &seeded);
            seeded
        });
        let macros: Vec<Macro> = storage.load(MACROS_FILE).unwrap_or_default();
        let stats: Stats = storage.load(STATS_FILE).unwrap_or_default();

        let hotkeys = HotkeyManager::default();
        hotkeys.rebuild(&settings, &macros);

        Ok(Self {
            app,
            storage,
            settings: Mutex::new(settings),
            profiles: Mutex::new(profiles),
            macros: Mutex::new(macros),
            stats: Mutex::new(stats),
            last_foreground: Mutex::new(String::new()),
            clicker: Clicker::default(),
            player: MacroPlayer::default(),
            recorder: Recorder::default(),
            hotkeys,
        })
    }

    fn emit<S: Serialize + Clone>(&self, event: &str, payload: S) {
        if let Err(err) = self.app.emit(event, payload) {
            log::error!("no se pudo emitir {event}: {err}");
        }
    }

    // ── Lectura ──────────────────────────────────────────────────────────────

    pub fn settings(&self) -> Settings {
        self.settings.guard().clone()
    }

    pub fn status(&self) -> EngineStatus {
        EngineStatus {
            clicker_running: self.clicker.is_running(),
            recording: self.recorder.is_recording(),
            recorded_events: self.recorder.event_count(),
            playing_macro_id: self.player.playing_id(),
        }
    }

    pub fn emit_status(&self) {
        self.emit(events::STATUS, self.status());
    }

    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            settings: self.settings(),
            profiles: self.profiles.guard().clone(),
            macros: self.macros.guard().clone(),
            stats: self.stats.guard().clone(),
            status: self.status(),
            data_dir: self.storage.dir().display().to_string(),
            key_names: (0xBAu16..=0xE2).filter_map(|vk| send::key_label(vk).map(|name| (vk, name))).collect(),
        }
    }

    // ── Ajustes ──────────────────────────────────────────────────────────────

    fn validate_global_hotkeys(settings: &Settings) -> AppResult<()> {
        let globals = [settings.clicker.hotkey, settings.panic_hotkey, settings.record_hotkey];
        if find_duplicate(&globals).is_some() {
            return Err(AppError::Invalid(
                "Los atajos del autoclicker, pánico y grabación deben ser distintos.".into(),
            ));
        }
        Ok(())
    }

    pub fn update_settings(&self, mut next: Settings) -> AppResult<Settings> {
        next.clicker = next.clicker.sanitized();
        next.start_delay_secs = next.start_delay_secs.min(10);
        Self::validate_global_hotkeys(&next)?;
        {
            let macros = self.macros.guard();
            let globals = [next.clicker.hotkey, next.panic_hotkey, next.record_hotkey];
            if let Some(m) = macros.iter().find(|m| m.hotkey.is_some_and(|hk| globals.contains(&hk))) {
                return Err(AppError::Invalid(format!("Ese atajo ya lo usa la macro «{}».", m.name)));
            }
            self.hotkeys.rebuild(&next, &macros);
        }
        self.storage.save(SETTINGS_FILE, &next)?;

        if let Some(window) = self.app.get_webview_window("main") {
            let _ = window.set_always_on_top(next.always_on_top);
        }
        *self.settings.guard() = next.clone();
        Ok(next)
    }

    // ── Autoclicker ──────────────────────────────────────────────────────────

    pub fn start_clicker(&self) -> bool {
        let settings = self.settings();
        let telemetry_app = self.app.clone();
        let finish_app = self.app.clone();
        let started = self.clicker.start(
            settings.clicker,
            settings.corner_failsafe,
            Box::new(move |telemetry| {
                let _ = telemetry_app.emit(events::CLICKER_TELEMETRY, telemetry);
            }),
            Box::new(move |summary| finish_app.state::<AppState>().on_clicker_finished(summary)),
        );
        if started {
            self.emit_status();
        }
        started
    }

    pub fn stop_clicker(&self, reason: StopReason) -> bool {
        self.clicker.stop(reason)
    }

    pub fn toggle_clicker(&self) {
        if !self.stop_clicker(StopReason::Manual) {
            self.start_clicker();
        }
    }

    fn on_clicker_finished(&self, summary: ClickSummary) {
        let stats = {
            let mut stats = self.stats.guard();
            stats.lifetime_clicks += summary.clicks;
            stats.sessions += 1;
            stats.clone()
        };
        let _ = self.storage.save(STATS_FILE, &stats);
        self.emit(
            events::CLICKER_FINISHED,
            ClickerFinished {
                clicks: summary.clicks,
                reason: summary.reason,
                elapsed_ms: summary.elapsed.as_millis() as u64,
            },
        );
        self.emit(events::STATS_CHANGED, stats);
        self.emit_status();
    }

    // ── Perfiles ─────────────────────────────────────────────────────────────

    pub fn profiles(&self) -> Vec<Profile> {
        self.profiles.guard().clone()
    }

    fn persist_profiles(&self, profiles: &[Profile]) -> AppResult<()> {
        self.storage.save(PROFILES_FILE, &profiles)
    }

    pub fn save_profile(&self, mut profile: Profile) -> AppResult<Vec<Profile>> {
        if profile.id.trim().is_empty() {
            profile.id = new_id("profile");
        }
        profile.name = clean_name(&profile.name, "Perfil sin nombre");
        profile.game = profile.game.trim().chars().take(MAX_NAME_LEN).collect();
        profile.match_process = profile.match_process.trim().to_ascii_lowercase().chars().take(MAX_NAME_LEN).collect();
        profile.config = profile.config.sanitized();
        profile.updated_at = now_millis();

        let mut profiles = self.profiles.guard();
        match profiles.iter_mut().find(|p| p.id == profile.id) {
            Some(existing) => *existing = profile,
            None => profiles.push(profile),
        }
        self.persist_profiles(&profiles)?;
        Ok(profiles.clone())
    }

    pub fn delete_profile(&self, id: &str) -> AppResult<Vec<Profile>> {
        let mut profiles = self.profiles.guard();
        profiles.retain(|p| p.id != id);
        self.persist_profiles(&profiles)?;
        Ok(profiles.clone())
    }

    pub fn apply_profile(&self, id: &str) -> AppResult<Settings> {
        let profile = self
            .profiles
            .guard()
            .iter()
            .find(|p| p.id == id)
            .cloned()
            .ok_or_else(|| AppError::NotFound("El perfil ya no existe.".into()))?;
        let mut next = self.settings();
        next.clicker = profile.config;
        next.active_profile_id = Some(profile.id);
        self.update_settings(next)
    }

    pub fn import_profiles(&self, json: &str) -> AppResult<Vec<Profile>> {
        let incoming: Vec<Profile> = serde_json::from_str::<Vec<Profile>>(json)
            .or_else(|_| serde_json::from_str::<Profile>(json).map(|p| vec![p]))?;
        if incoming.is_empty() {
            return Err(AppError::Invalid("El JSON no contiene perfiles.".into()));
        }
        let mut result = self.profiles();
        for mut profile in incoming {
            profile.id = String::new();
            result = self.save_profile(profile)?;
        }
        Ok(result)
    }

    // ── Macros ───────────────────────────────────────────────────────────────

    fn persist_macros(&self, macros: &[Macro]) -> AppResult<()> {
        self.storage.save(MACROS_FILE, &macros)?;
        self.hotkeys.rebuild(&self.settings(), macros);
        self.emit(events::MACROS_CHANGED, macros.to_vec());
        Ok(())
    }

    fn sanitize_macro(&self, mut m: Macro, macros: &[Macro]) -> AppResult<Macro> {
        if m.id.trim().is_empty() {
            m.id = new_id("macro");
        }
        if m.created_at == 0 {
            m.created_at = now_millis();
        }
        m.name = clean_name(&m.name, "Macro sin nombre");
        m.speed = if m.speed.is_finite() { m.speed.clamp(MIN_SPEED, MAX_SPEED) } else { 1.0 };
        m.events.truncate(MAX_MACRO_EVENTS);

        if let Some(hotkey) = m.hotkey {
            let s = self.settings();
            if [s.clicker.hotkey, s.panic_hotkey, s.record_hotkey].contains(&hotkey) {
                return Err(AppError::Invalid("Ese atajo ya está asignado a una función global.".into()));
            }
            if let Some(other) = macros.iter().find(|o| o.id != m.id && o.hotkey == Some(hotkey)) {
                return Err(AppError::Invalid(format!("Ese atajo ya lo usa la macro «{}».", other.name)));
            }
        }
        Ok(m)
    }

    pub fn save_macro(&self, incoming: Macro) -> AppResult<Vec<Macro>> {
        let mut macros = self.macros.guard();
        let m = self.sanitize_macro(incoming, &macros)?;
        match macros.iter_mut().find(|existing| existing.id == m.id) {
            Some(existing) => *existing = m,
            None => macros.push(m),
        }
        self.persist_macros(&macros)?;
        Ok(macros.clone())
    }

    pub fn delete_macro(&self, id: &str) -> AppResult<Vec<Macro>> {
        if self.player.playing_id().as_deref() == Some(id) {
            self.player.stop(StopReason::Manual);
        }
        let mut macros = self.macros.guard();
        macros.retain(|m| m.id != id);
        self.persist_macros(&macros)?;
        Ok(macros.clone())
    }

    pub fn import_macros(&self, json: &str) -> AppResult<Vec<Macro>> {
        let incoming: Vec<Macro> = serde_json::from_str::<Vec<Macro>>(json)
            .or_else(|_| serde_json::from_str::<Macro>(json).map(|m| vec![m]))?;
        if incoming.is_empty() {
            return Err(AppError::Invalid("El JSON no contiene macros.".into()));
        }
        let mut macros = self.macros.guard();
        for mut m in incoming {
            m.id = String::new();
            m.hotkey = None;
            let m = self.sanitize_macro(m, &macros)?;
            macros.push(m);
        }
        self.persist_macros(&macros)?;
        Ok(macros.clone())
    }

    pub fn start_recording(&self) -> bool {
        let record_moves = self.settings.guard().record_mouse_moves;
        let started = self.recorder.start(record_moves);
        if started {
            hook::set_capture_moves(record_moves);
            self.emit_status();
        }
        started
    }

    pub fn stop_recording(&self) -> AppResult<Option<Macro>> {
        let Some(events) = self.recorder.stop() else {
            return Ok(None);
        };
        hook::set_capture_moves(false);
        self.emit_status();
        if events.is_empty() {
            return Ok(None);
        }
        let mut macros = self.macros.guard();
        let recorded = self.sanitize_macro(
            Macro {
                id: String::new(),
                name: format!("Grabación {}", macros.len() + 1),
                events,
                repeat: 1,
                speed: 1.0,
                hotkey: None,
                created_at: 0,
            },
            &macros,
        )?;
        macros.push(recorded.clone());
        self.persist_macros(&macros)?;
        Ok(Some(recorded))
    }

    pub fn toggle_recording(&self) {
        if self.recorder.is_recording() {
            if let Err(err) = self.stop_recording() {
                log::warn!("error al guardar la grabación: {err}");
            }
        } else {
            self.start_recording();
        }
    }

    pub fn play_macro(&self, id: &str) -> AppResult<bool> {
        let macro_def = self
            .macros
            .guard()
            .iter()
            .find(|m| m.id == id)
            .cloned()
            .ok_or_else(|| AppError::NotFound("La macro ya no existe.".into()))?;
        if macro_def.events.is_empty() {
            return Err(AppError::Invalid("La macro no tiene eventos.".into()));
        }
        let failsafe = self.settings.guard().corner_failsafe;
        let progress_app = self.app.clone();
        let finish_app = self.app.clone();
        let started = self.player.start(
            macro_def,
            failsafe,
            Box::new(move |progress| {
                let _ = progress_app.emit(events::MACRO_PROGRESS, progress);
            }),
            Box::new(move |summary| finish_app.state::<AppState>().on_macro_finished(summary)),
        );
        if started {
            self.emit_status();
        }
        Ok(started)
    }

    pub fn stop_macro(&self, reason: StopReason) -> bool {
        self.player.stop(reason)
    }

    fn toggle_macro(&self, id: &str) {
        match self.player.playing_id() {
            Some(playing) => {
                self.player.stop(StopReason::Manual);
                // Pulsar el atajo de otra macro cambia a esa.
                if playing != id {
                    let _ = self.play_macro(id);
                }
            }
            None => {
                if let Err(err) = self.play_macro(id) {
                    log::warn!("no se pudo reproducir la macro: {err}");
                }
            }
        }
    }

    fn on_macro_finished(&self, summary: PlaybackSummary) {
        let stats = {
            let mut stats = self.stats.guard();
            stats.macro_runs += 1;
            stats.clone()
        };
        let _ = self.storage.save(STATS_FILE, &stats);
        self.emit(
            events::MACRO_FINISHED,
            MacroFinished { macro_id: summary.macro_id, repetitions: summary.repetitions, reason: summary.reason },
        );
        self.emit(events::STATS_CHANGED, stats);
        self.emit_status();
    }

    // ── Cambio automático de perfil ──────────────────────────────────────────

    /// Reacciona a un cambio de ventana en primer plano. Si `auto_switch` está
    /// activo y hay un perfil que coincide con el ejecutable, lo aplica. Nunca
    /// interrumpe una sesión en curso.
    pub fn on_foreground_change(&self, exe: &str) {
        {
            let mut last = self.last_foreground.guard();
            if *last == exe {
                return;
            }
            *last = exe.to_string();
        }
        let settings = self.settings();
        if !settings.auto_switch {
            return;
        }
        if self.clicker.is_running() || self.recorder.is_recording() || self.player.playing_id().is_some() {
            return;
        }
        let target = {
            let profiles = self.profiles.guard();
            profiles
                .iter()
                .find(|p| {
                    let needle = p.match_process.trim().to_ascii_lowercase();
                    !needle.is_empty() && exe.contains(&needle)
                })
                .cloned()
        };
        let Some(profile) = target else { return };
        if settings.active_profile_id.as_deref() == Some(profile.id.as_str()) {
            return;
        }
        match self.apply_profile(&profile.id) {
            Ok(settings) => self.emit(
                events::PROFILE_AUTOSWITCHED,
                AutoSwitched { profile_name: profile.name, game: profile.game, settings },
            ),
            Err(err) => log::warn!("cambio automático de perfil fallido: {err}"),
        }
    }

    // ── Global ───────────────────────────────────────────────────────────────

    pub fn stop_all(&self, reason: StopReason) {
        self.stop_clicker(reason);
        self.stop_macro(reason);
        if self.recorder.is_recording() {
            let _ = self.stop_recording();
        }
        self.hotkeys.cancel_capture();
        self.emit_status();
    }

    pub fn on_hotkey(&self, action: &HotkeyAction, pressed: bool) {
        match (action, pressed) {
            (HotkeyAction::Clicker, _) => {
                let mode = self.settings.guard().clicker.mode;
                match (mode, pressed) {
                    (ActivationMode::Toggle, true) => self.toggle_clicker(),
                    (ActivationMode::Hold, true) => {
                        self.start_clicker();
                    }
                    (ActivationMode::Hold, false) => {
                        self.stop_clicker(StopReason::Manual);
                    }
                    (ActivationMode::Toggle, false) => {}
                }
            }
            (HotkeyAction::Panic, true) => self.stop_all(StopReason::Panic),
            (HotkeyAction::Record, true) => self.toggle_recording(),
            (HotkeyAction::Macro(id), true) => self.toggle_macro(id),
            _ => {}
        }
    }

    // ── Estadísticas ─────────────────────────────────────────────────────────

    pub fn submit_cps_test(&self, seconds: u32, cps: f64) -> AppResult<Stats> {
        if !cps.is_finite() || cps < 0.0 || !(1..=120).contains(&seconds) {
            return Err(AppError::Invalid("Resultado de test inválido.".into()));
        }
        let stats = {
            let mut stats = self.stats.guard();
            let best = stats.cps_test_best.entry(seconds.to_string()).or_insert(0.0);
            if cps > *best {
                *best = (cps * 100.0).round() / 100.0;
            }
            stats.clone()
        };
        self.storage.save(STATS_FILE, &stats)?;
        Ok(stats)
    }

    pub fn reset_stats(&self) -> AppResult<Stats> {
        let stats = Stats::default();
        *self.stats.guard() = stats.clone();
        self.storage.save(STATS_FILE, &stats)?;
        self.emit(events::STATS_CHANGED, stats.clone());
        Ok(stats)
    }
}
