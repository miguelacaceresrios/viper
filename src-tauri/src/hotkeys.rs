//! Atajos globales: resolución de combinaciones, modo mantener y captura.

use crate::error::LockExt;
use crate::input::hook::{RawEvent, TimedEvent};
use crate::models::{Hotkey, InputCode, Macro, MouseButton, Settings};
use crate::state::AppState;
use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{Receiver, Sender};
use std::sync::{Mutex, RwLock};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const VK_ESCAPE: u16 = 0x1B;
const CTRL_KEYS: [u16; 3] = [0x11, 0xA2, 0xA3];
const SHIFT_KEYS: [u16; 3] = [0x10, 0xA0, 0xA1];
const ALT_KEYS: [u16; 3] = [0x12, 0xA4, 0xA5];
const STATUS_THROTTLE: Duration = Duration::from_millis(150);

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HotkeyAction {
    Clicker,
    Panic,
    Record,
    Macro(String),
}

fn is_modifier(vk: u16) -> bool {
    CTRL_KEYS.contains(&vk) || SHIFT_KEYS.contains(&vk) || ALT_KEYS.contains(&vk)
}

#[derive(Default)]
pub struct HotkeyManager {
    bindings: RwLock<Vec<(Hotkey, HotkeyAction)>>,
    capture: Mutex<Option<Sender<Option<Hotkey>>>>,
}

impl HotkeyManager {
    pub fn rebuild(&self, settings: &Settings, macros: &[Macro]) {
        let mut bindings = vec![
            (settings.clicker.hotkey, HotkeyAction::Clicker),
            (settings.panic_hotkey, HotkeyAction::Panic),
            (settings.record_hotkey, HotkeyAction::Record),
        ];
        bindings.extend(macros.iter().filter_map(|m| m.hotkey.map(|hk| (hk, HotkeyAction::Macro(m.id.clone())))));
        *self.bindings.write().unwrap_or_else(|e| e.into_inner()) = bindings;
    }

    fn bindings(&self) -> Vec<(Hotkey, HotkeyAction)> {
        self.bindings.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// La siguiente tecla o botón pulsado se enviará por el canal devuelto.
    pub fn begin_capture(&self) -> Receiver<Option<Hotkey>> {
        let (tx, rx) = std::sync::mpsc::channel();
        if let Some(previous) = self.capture.guard().replace(tx) {
            let _ = previous.send(None);
        }
        rx
    }

    pub fn cancel_capture(&self) {
        if let Some(tx) = self.capture.guard().take() {
            let _ = tx.send(None);
        }
    }

    fn is_capturing(&self) -> bool {
        self.capture.guard().is_some()
    }

    fn finish_capture(&self, hotkey: Option<Hotkey>) {
        if let Some(tx) = self.capture.guard().take() {
            let _ = tx.send(hotkey);
        }
    }
}

/// Resultado de observar un evento de tecla/botón.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Observed {
    pub code: InputCode,
    pub down: bool,
    pub repeat: bool,
    /// Modificadores pulsados *antes* de este evento.
    pub ctrl: bool,
    pub shift: bool,
    pub alt: bool,
}

#[derive(Default)]
pub struct InputTracker {
    held: HashSet<InputCode>,
}

impl InputTracker {
    fn any_held(&self, vks: &[u16]) -> bool {
        vks.iter().any(|vk| self.held.contains(&InputCode::Key { vk: *vk }))
    }

    pub fn observe(&mut self, event: &RawEvent) -> Option<Observed> {
        let (code, down) = match *event {
            RawEvent::Key { vk, down, .. } => (InputCode::Key { vk }, down),
            RawEvent::Button { button, down, .. } => (InputCode::Mouse { button }, down),
            RawEvent::Move { .. } | RawEvent::Wheel { .. } => return None,
        };
        let (ctrl, shift, alt) = (self.any_held(&CTRL_KEYS), self.any_held(&SHIFT_KEYS), self.any_held(&ALT_KEYS));
        let repeat = if down {
            !self.held.insert(code)
        } else {
            self.held.remove(&code);
            false
        };
        Some(Observed { code, down, repeat, ctrl, shift, alt })
    }
}

/// Acciones que dispara una pulsación. Un atajo sin modificadores también se
/// activa con Shift/Ctrl pulsados (habitual al correr o agacharse en juegos),
/// pero si existe una combinación más específica, gana esa.
pub fn resolve(bindings: &[(Hotkey, HotkeyAction)], observed: &Observed) -> Vec<HotkeyAction> {
    let candidates: Vec<(usize, &HotkeyAction)> = bindings
        .iter()
        .filter(|(hk, _)| {
            hk.code == observed.code
                && (!hk.ctrl || observed.ctrl)
                && (!hk.shift || observed.shift)
                && (!hk.alt || observed.alt)
        })
        .map(|(hk, action)| (hk.ctrl as usize + hk.shift as usize + hk.alt as usize, action))
        .collect();
    let best = candidates.iter().map(|(specificity, _)| *specificity).max();
    candidates
        .into_iter()
        .filter(|(specificity, _)| Some(*specificity) == best)
        .map(|(_, action)| action.clone())
        .collect()
}

/// Busca atajos repetidos para avisar al usuario.
pub fn find_duplicate(bindings: &[Hotkey]) -> Option<Hotkey> {
    bindings.iter().enumerate().find_map(|(i, hk)| bindings[i + 1..].contains(hk).then_some(*hk))
}

/// Hilo que consume los eventos del hook.
pub fn spawn_dispatcher(app: AppHandle, events: Receiver<TimedEvent>) {
    thread::Builder::new()
        .name("viper-hotkeys".into())
        .spawn(move || {
            let mut tracker = InputTracker::default();
            let mut consumed: HashMap<InputCode, Vec<HotkeyAction>> = HashMap::new();
            let mut modifier_candidate: Option<u16> = None;
            let mut last_status = Instant::now();

            for (at, event) in events {
                let state = app.state::<AppState>();
                let observed = tracker.observe(&event);

                if let Some(obs) = observed {
                    if state.hotkeys.is_capturing() {
                        handle_capture(&state, &obs, &mut modifier_candidate);
                        continue;
                    }
                    modifier_candidate = None;

                    if obs.down {
                        if obs.repeat && consumed.contains_key(&obs.code) {
                            continue;
                        }
                        if !obs.repeat {
                            let actions = resolve(&state.hotkeys.bindings(), &obs);
                            if !actions.is_empty() {
                                for action in &actions {
                                    state.on_hotkey(action, true);
                                }
                                consumed.insert(obs.code, actions);
                                continue;
                            }
                        }
                    } else if let Some(actions) = consumed.remove(&obs.code) {
                        for action in &actions {
                            state.on_hotkey(action, false);
                        }
                        continue;
                    }
                }

                if state.recorder.feed(at, event) && last_status.elapsed() >= STATUS_THROTTLE {
                    last_status = Instant::now();
                    state.emit_status();
                }
            }
        })
        .expect("no se pudo crear el hilo de atajos");
}

fn handle_capture(state: &AppState, obs: &Observed, modifier_candidate: &mut Option<u16>) {
    match (obs.code, obs.down) {
        (_, true) if obs.repeat => {}
        (InputCode::Key { vk: VK_ESCAPE }, true) => state.hotkeys.finish_capture(None),
        (InputCode::Key { vk }, true) if is_modifier(vk) => *modifier_candidate = Some(vk),
        // El clic izquierdo queda libre para poder pulsar "Cancelar" en la interfaz.
        (InputCode::Mouse { button: MouseButton::Left }, _) => {}
        (code, true) => {
            *modifier_candidate = None;
            state.hotkeys.finish_capture(Some(Hotkey { code, ctrl: obs.ctrl, shift: obs.shift, alt: obs.alt }));
        }
        // Soltar un modificador sin pulsar otra tecla lo asigna en solitario (p. ej. Alt izquierdo).
        (InputCode::Key { vk }, false) if *modifier_candidate == Some(vk) => {
            *modifier_candidate = None;
            state.hotkeys.finish_capture(Some(Hotkey::key(vk)));
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const VK_F6: u16 = 0x75;
    const VK_LSHIFT: u16 = 0xA0;
    const VK_LCTRL: u16 = 0xA2;

    fn key(vk: u16, down: bool) -> RawEvent {
        RawEvent::Key { vk, down, own_window: false }
    }

    #[test]
    fn tracker_detects_repeat_and_modifiers() {
        let mut tracker = InputTracker::default();
        tracker.observe(&key(VK_LCTRL, true));
        let first = tracker.observe(&key(VK_F6, true)).unwrap();
        assert!(first.ctrl && !first.repeat);
        assert!(tracker.observe(&key(VK_F6, true)).unwrap().repeat);
        let modifier_itself = tracker.observe(&key(VK_LSHIFT, true)).unwrap();
        assert!(!modifier_itself.shift, "los modificadores se miden antes del evento");
    }

    #[test]
    fn plain_hotkey_fires_while_sprinting_but_specific_combo_wins() {
        let plain = Hotkey::key(VK_F6);
        let combo = Hotkey { ctrl: true, ..Hotkey::key(VK_F6) };
        let bindings = vec![(plain, HotkeyAction::Clicker), (combo, HotkeyAction::Panic)];
        let obs = |ctrl, shift| Observed { code: InputCode::Key { vk: VK_F6 }, down: true, repeat: false, ctrl, shift, alt: false };

        assert_eq!(resolve(&bindings, &obs(false, false)), vec![HotkeyAction::Clicker]);
        assert_eq!(resolve(&bindings, &obs(false, true)), vec![HotkeyAction::Clicker]);
        assert_eq!(resolve(&bindings, &obs(true, false)), vec![HotkeyAction::Panic]);
    }

    #[test]
    fn detects_duplicates() {
        let a = Hotkey::key(1);
        let b = Hotkey::key(2);
        assert_eq!(find_duplicate(&[a, b]), None);
        assert_eq!(find_duplicate(&[a, b, a]), Some(a));
    }
}
