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

/// Resultado de pasar un evento a una captura en curso.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CaptureOutcome {
    Pending,
    Cancelled,
    Captured(Hotkey),
}

/// Estado de una captura de atajo. Empieza vacío en cada captura y no depende
/// del `InputTracker` global: si a este se le perdió un key-up (p. ej. al
/// soltar la tecla sobre una ventana elevada, a la que el hook no llega), la
/// primera pulsación real se tomaría por autorrepetición y se ignoraría.
#[derive(Default)]
pub struct CaptureSession {
    pressed: HashSet<InputCode>,
    modifier_candidate: Option<u16>,
}

impl CaptureSession {
    fn held(&self, vks: &[u16]) -> bool {
        vks.iter().any(|vk| self.pressed.contains(&InputCode::Key { vk: *vk }))
    }

    pub fn feed(&mut self, code: InputCode, down: bool) -> CaptureOutcome {
        // Modificadores pulsados *durante* la captura, medidos antes de este evento.
        let (ctrl, shift, alt) = (self.held(&CTRL_KEYS), self.held(&SHIFT_KEYS), self.held(&ALT_KEYS));
        if down {
            if !self.pressed.insert(code) {
                return CaptureOutcome::Pending; // autorrepetición
            }
        } else {
            self.pressed.remove(&code);
        }

        match (code, down) {
            (InputCode::Key { vk: VK_ESCAPE }, true) => CaptureOutcome::Cancelled,
            (InputCode::Key { vk }, true) if is_modifier(vk) => {
                self.modifier_candidate = Some(vk);
                CaptureOutcome::Pending
            }
            // El clic izquierdo queda libre para poder pulsar "Cancelar" en la interfaz.
            (InputCode::Mouse { button: MouseButton::Left }, _) => CaptureOutcome::Pending,
            (code, true) => CaptureOutcome::Captured(Hotkey { code, ctrl, shift, alt }),
            // Soltar un modificador sin pulsar otra tecla lo asigna en solitario (p. ej. Alt izquierdo).
            (InputCode::Key { vk }, false) if self.modifier_candidate == Some(vk) => {
                CaptureOutcome::Captured(Hotkey::key(vk))
            }
            _ => CaptureOutcome::Pending,
        }
    }
}

type PendingCapture = (Sender<Option<Hotkey>>, CaptureSession);

#[derive(Default)]
pub struct HotkeyManager {
    bindings: RwLock<Vec<(Hotkey, HotkeyAction)>>,
    capture: Mutex<Option<PendingCapture>>,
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
        log::info!("captura de atajo iniciada");
        if let Some((previous, _)) = self.capture.guard().replace((tx, CaptureSession::default())) {
            let _ = previous.send(None);
        }
        rx
    }

    pub fn cancel_capture(&self) {
        if let Some((tx, _)) = self.capture.guard().take() {
            let _ = tx.send(None);
        }
    }

    /// Si hay una captura en curso, le pasa el evento y devuelve `true`.
    fn feed_capture(&self, code: InputCode, down: bool) -> bool {
        let mut guard = self.capture.guard();
        let Some((_, session)) = guard.as_mut() else {
            return false;
        };
        let result = match session.feed(code, down) {
            CaptureOutcome::Pending => return true,
            CaptureOutcome::Cancelled => None,
            CaptureOutcome::Captured(hotkey) => Some(hotkey),
        };
        log::info!("captura de atajo terminada: {result:?}");
        if let Some((tx, _)) = guard.take() {
            let _ = tx.send(result);
        }
        true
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
            let mut last_status = Instant::now();

            for (at, event) in events {
                let state = app.state::<AppState>();
                let observed = tracker.observe(&event);

                if let Some(obs) = observed {
                    if state.hotkeys.feed_capture(obs.code, obs.down) {
                        continue;
                    }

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

#[cfg(test)]
mod tests {
    use super::*;

    const VK_F6: u16 = 0x75;
    const VK_LSHIFT: u16 = 0xA0;
    const VK_LCTRL: u16 = 0xA2;
    const VK_LALT: u16 = 0xA4;

    fn k(vk: u16) -> InputCode {
        InputCode::Key { vk }
    }

    fn mouse(button: MouseButton) -> InputCode {
        InputCode::Mouse { button }
    }

    /// Alimenta una captura nueva y devuelve el primer resultado que no sea `Pending`.
    fn capture(events: &[(InputCode, bool)]) -> CaptureOutcome {
        let mut session = CaptureSession::default();
        events
            .iter()
            .map(|&(code, down)| session.feed(code, down))
            .find(|outcome| *outcome != CaptureOutcome::Pending)
            .unwrap_or(CaptureOutcome::Pending)
    }

    #[test]
    fn capture_plain_key() {
        assert_eq!(capture(&[(k(VK_F6), true)]), CaptureOutcome::Captured(Hotkey::key(VK_F6)));
    }

    #[test]
    fn capture_combo_with_modifier() {
        let expected = Hotkey { ctrl: true, ..Hotkey::key(VK_F6) };
        assert_eq!(capture(&[(k(VK_LCTRL), true), (k(VK_F6), true)]), CaptureOutcome::Captured(expected));
    }

    #[test]
    fn capture_lone_modifier_on_release() {
        let events = [(k(VK_LALT), true), (k(VK_LALT), true), (k(VK_LALT), false)];
        assert_eq!(capture(&events), CaptureOutcome::Captured(Hotkey::key(VK_LALT)));
    }

    #[test]
    fn capture_escape_cancels() {
        assert_eq!(capture(&[(k(VK_ESCAPE), true)]), CaptureOutcome::Cancelled);
    }

    #[test]
    fn capture_ignores_left_click_but_takes_side_button() {
        let events = [
            (mouse(MouseButton::Left), true),
            (mouse(MouseButton::Left), false),
            (mouse(MouseButton::X1), true),
        ];
        assert_eq!(capture(&events), CaptureOutcome::Captured(Hotkey { code: mouse(MouseButton::X1), ..Hotkey::key(0) }));
    }

    #[test]
    fn capture_ignores_release_of_key_held_before_capture() {
        // Soltar una tecla que ya estaba pulsada al empezar no asigna nada.
        assert_eq!(capture(&[(k(VK_F6), false)]), CaptureOutcome::Pending);
    }

    /// Regresión: si al tracker global se le perdió el key-up de F6 (o de Alt),
    /// la captura tomaba la siguiente pulsación por autorrepetición y no la
    /// asignaba, o guardaba un Alt+F6 fantasma.
    #[test]
    fn capture_ignores_stale_global_state() {
        let mut tracker = InputTracker::default();
        tracker.observe(&key(VK_LALT, true)); // key-up perdido
        tracker.observe(&key(VK_F6, true)); // key-up perdido
        let obs = tracker.observe(&key(VK_F6, true)).unwrap();
        assert!(obs.repeat && obs.alt, "el tracker global sigue creyendo que están pulsadas");

        let mut session = CaptureSession::default();
        assert_eq!(session.feed(obs.code, obs.down), CaptureOutcome::Captured(Hotkey::key(VK_F6)));
    }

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
