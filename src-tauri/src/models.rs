//! Modelos de dominio compartidos con el frontend (serializados en camelCase).

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

// Mínimo muy bajo para permitir intervalos largos (hasta ~1 clic cada 80 min),
// útil para farmeo AFK expresado como intervalo en vez de CPS.
pub const MIN_CPS: f64 = 0.0002;
pub const MAX_CPS: f64 = 1000.0;
pub const MAX_HOLD_MS: u32 = 1000;
// Hasta ±95%: permite rangos aleatorios amplios (p. ej. mín = 5% del máximo).
pub const MAX_JITTER: f64 = 0.95;

// Códigos de tecla virtual de Windows usados como valores por defecto.
pub const VK_F6: u16 = 0x75;
pub const VK_F8: u16 = 0x77;
pub const VK_F9: u16 = 0x78;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Hash, Debug)]
#[serde(rename_all = "camelCase")]
pub enum MouseButton {
    Left,
    Right,
    Middle,
    X1,
    X2,
}

/// Una entrada física: tecla virtual o botón del ratón.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Hash, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum InputCode {
    Key { vk: u16 },
    Mouse { button: MouseButton },
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Hotkey {
    pub code: InputCode,
    #[serde(default)]
    pub ctrl: bool,
    #[serde(default)]
    pub shift: bool,
    #[serde(default)]
    pub alt: bool,
}

impl Hotkey {
    pub const fn key(vk: u16) -> Self {
        Self { code: InputCode::Key { vk }, ctrl: false, shift: false, alt: false }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub enum ActivationMode {
    /// Pulsar una vez inicia, pulsar de nuevo detiene.
    #[default]
    Toggle,
    /// Activo solo mientras se mantiene pulsado el atajo.
    Hold,
}

/// Qué dispara el motor en cada ciclo.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum FireTarget {
    Mouse { button: MouseButton },
    Key { vk: u16 },
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug, Default)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum StopCondition {
    #[default]
    Never,
    AfterClicks { count: u64 },
    AfterSeconds { seconds: f64 },
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ClickPosition {
    #[default]
    Cursor,
    Fixed { x: i32, y: i32 },
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct ClickerConfig {
    /// Clics (o pulsaciones) por segundo.
    pub cps: f64,
    pub target: FireTarget,
    pub double_click: bool,
    /// Tiempo entre bajar y soltar. Algunos juegos ignoran clics de 0 ms.
    pub hold_ms: u32,
    /// Variación aleatoria del intervalo (0.0 – 0.5) para un ritmo más humano.
    pub jitter: f64,
    pub position: ClickPosition,
    pub stop: StopCondition,
    pub mode: ActivationMode,
    pub hotkey: Hotkey,
}

impl Default for ClickerConfig {
    fn default() -> Self {
        Self {
            cps: 20.0,
            target: FireTarget::Mouse { button: MouseButton::Left },
            double_click: false,
            hold_ms: 0,
            jitter: 0.0,
            position: ClickPosition::Cursor,
            stop: StopCondition::Never,
            mode: ActivationMode::Toggle,
            hotkey: Hotkey::key(VK_F6),
        }
    }
}

impl ClickerConfig {
    /// Ajusta los valores a rangos seguros.
    pub fn sanitized(mut self) -> Self {
        if !self.cps.is_finite() {
            self.cps = ClickerConfig::default().cps;
        }
        self.cps = self.cps.clamp(MIN_CPS, MAX_CPS);
        self.hold_ms = self.hold_ms.min(MAX_HOLD_MS);
        self.jitter = if self.jitter.is_finite() { self.jitter.clamp(0.0, MAX_JITTER) } else { 0.0 };
        if let StopCondition::AfterSeconds { seconds } = self.stop {
            if !seconds.is_finite() || seconds <= 0.0 {
                self.stop = StopCondition::Never;
            }
        }
        if let StopCondition::AfterClicks { count: 0 } = self.stop {
            self.stop = StopCondition::Never;
        }
        self
    }
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    #[serde(default)]
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub game: String,
    #[serde(default)]
    pub notes: String,
    /// Fragmento del ejecutable (p. ej. "minecraft") para aplicar el perfil
    /// automáticamente cuando ese juego pasa a primer plano. Vacío = manual.
    #[serde(default)]
    pub match_process: String,
    pub config: ClickerConfig,
    #[serde(default)]
    pub updated_at: u64,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum MacroAction {
    KeyDown { vk: u16 },
    KeyUp { vk: u16 },
    MouseDown { button: MouseButton },
    MouseUp { button: MouseButton },
    MouseMove { x: i32, y: i32 },
    Wheel { delta: i32 },
    /// Sin acción: solo aporta su espera (útil como pausa al final de un ciclo).
    Wait,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MacroEvent {
    /// Espera en milisegundos antes de ejecutar la acción.
    pub delay_ms: u32,
    pub action: MacroAction,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Macro {
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub events: Vec<MacroEvent>,
    /// Número de repeticiones. 0 = infinito.
    #[serde(default = "default_repeat")]
    pub repeat: u32,
    /// Multiplicador de velocidad de reproducción.
    #[serde(default = "default_speed")]
    pub speed: f64,
    #[serde(default)]
    pub hotkey: Option<Hotkey>,
    #[serde(default)]
    pub created_at: u64,
}

fn default_repeat() -> u32 {
    1
}

fn default_speed() -> f64 {
    1.0
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub clicker: ClickerConfig,
    pub panic_hotkey: Hotkey,
    pub record_hotkey: Hotkey,
    pub always_on_top: bool,
    /// Cambiar de perfil automáticamente según el juego en primer plano.
    pub auto_switch: bool,
    /// Llevar el cursor a la esquina superior izquierda detiene todo.
    pub corner_failsafe: bool,
    pub record_mouse_moves: bool,
    /// Cuenta atrás (segundos) al iniciar desde la interfaz.
    pub start_delay_secs: u32,
    pub active_profile_id: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            clicker: ClickerConfig::default(),
            panic_hotkey: Hotkey::key(VK_F8),
            record_hotkey: Hotkey::key(VK_F9),
            always_on_top: false,
            auto_switch: false,
            corner_failsafe: true,
            record_mouse_moves: false,
            start_delay_secs: 3,
            active_profile_id: None,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Stats {
    pub lifetime_clicks: u64,
    pub sessions: u64,
    pub macro_runs: u64,
    /// Mejor marca del test de CPS indexada por duración en segundos.
    pub cps_test_best: BTreeMap<String, f64>,
}

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum StopReason {
    Manual,
    Completed,
    ClickLimit,
    TimeLimit,
    Failsafe,
    Panic,
}

#[derive(Serialize, Clone, PartialEq, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    pub clicker_running: bool,
    pub recording: bool,
    pub recorded_events: usize,
    pub playing_macro_id: Option<String>,
}

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClickerTelemetry {
    pub running: bool,
    pub clicks: u64,
    pub cps: f64,
    pub elapsed_ms: u64,
}

#[derive(Serialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub settings: Settings,
    pub profiles: Vec<Profile>,
    pub macros: Vec<Macro>,
    pub stats: Stats,
    pub status: EngineStatus,
    pub data_dir: String,
    /// Nombres de teclas OEM según la distribución de teclado activa.
    pub key_names: BTreeMap<u16, String>,
}

pub fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or_default()
}

/// Identificador corto, único y ordenable por fecha.
pub fn new_id(prefix: &str) -> String {
    format!("{prefix}_{:x}{:06x}", now_millis(), fastrand::u32(..0x0100_0000))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_clamps_out_of_range_values() {
        let cfg = ClickerConfig {
            cps: 50_000.0,
            hold_ms: 99_999,
            jitter: 3.0,
            stop: StopCondition::AfterClicks { count: 0 },
            ..ClickerConfig::default()
        }
        .sanitized();
        assert_eq!(cfg.cps, MAX_CPS);
        assert_eq!(cfg.hold_ms, MAX_HOLD_MS);
        assert_eq!(cfg.jitter, MAX_JITTER);
        assert_eq!(cfg.stop, StopCondition::Never);

        let nan = ClickerConfig { cps: f64::NAN, ..ClickerConfig::default() }.sanitized();
        assert_eq!(nan.cps, ClickerConfig::default().cps);
    }

    #[test]
    fn serde_shape_matches_frontend_contract() {
        let json = serde_json::to_value(Hotkey::key(VK_F6)).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "code": { "type": "key", "vk": 0x75 }, "ctrl": false, "shift": false, "alt": false })
        );
        let target: FireTarget = serde_json::from_str(r#"{"type":"mouse","button":"x1"}"#).unwrap();
        assert_eq!(target, FireTarget::Mouse { button: MouseButton::X1 });
    }

    #[test]
    fn settings_tolerate_missing_fields() {
        let s: Settings = serde_json::from_str(r#"{"alwaysOnTop": true}"#).unwrap();
        assert!(s.always_on_top);
        assert_eq!(s.panic_hotkey, Hotkey::key(VK_F8));
    }
}
