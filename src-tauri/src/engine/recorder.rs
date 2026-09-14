//! Grabador de macros a partir de los eventos del hook global.

use crate::error::LockExt;
use crate::input::hook::RawEvent;
use crate::models::{MacroAction, MacroEvent, MouseButton};
use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Intervalo mínimo entre movimientos grabados (≈100 Hz).
const MOVE_THROTTLE: Duration = Duration::from_millis(10);

struct Session {
    events: Vec<MacroEvent>,
    last_at: Option<Instant>,
    last_move_at: Option<Instant>,
    last_position: Option<(i32, i32)>,
    down_keys: HashSet<u16>,
    record_moves: bool,
}

impl Session {
    fn push(&mut self, at: Instant, action: MacroAction) {
        let delay_ms = self
            .last_at
            .map(|last| at.saturating_duration_since(last).as_millis().min(u32::MAX as u128) as u32)
            .unwrap_or(0);
        self.last_at = Some(at);
        self.events.push(MacroEvent { delay_ms, action });
    }

    /// Asegura que el cursor esté donde ocurrió el clic antes de reproducirlo.
    fn move_if_needed(&mut self, at: Instant, x: i32, y: i32) {
        if self.last_position != Some((x, y)) {
            self.push(at, MacroAction::MouseMove { x, y });
            self.last_position = Some((x, y));
        }
    }
}

#[derive(Default)]
pub struct Recorder {
    session: Mutex<Option<Session>>,
}

impl Recorder {
    pub fn start(&self, record_moves: bool) -> bool {
        let mut session = self.session.guard();
        if session.is_some() {
            return false;
        }
        *session = Some(Session {
            events: Vec::new(),
            last_at: None,
            last_move_at: None,
            last_position: None,
            down_keys: HashSet::new(),
            record_moves,
        });
        true
    }

    pub fn is_recording(&self) -> bool {
        self.session.guard().is_some()
    }

    pub fn event_count(&self) -> usize {
        self.session.guard().as_ref().map_or(0, |s| s.events.len())
    }

    /// Procesa un evento. Devuelve `true` si se añadió algo a la grabación.
    pub fn feed(&self, at: Instant, event: RawEvent) -> bool {
        let mut guard = self.session.guard();
        let Some(session) = guard.as_mut() else {
            return false;
        };
        let before = session.events.len();
        match event {
            // Lo que ocurre sobre la propia ventana de Viper no se graba.
            RawEvent::Key { own_window: true, .. }
            | RawEvent::Button { own_window: true, .. }
            | RawEvent::Wheel { own_window: true, .. } => {}
            RawEvent::Key { vk, down: true, .. } => {
                // La autorrepetición del teclado genera muchos "down": solo cuenta el primero.
                if session.down_keys.insert(vk) {
                    session.push(at, MacroAction::KeyDown { vk });
                }
            }
            RawEvent::Key { vk, down: false, .. } => {
                session.down_keys.remove(&vk);
                session.push(at, MacroAction::KeyUp { vk });
            }
            RawEvent::Button { button, down, x, y, .. } => {
                session.move_if_needed(at, x, y);
                let action =
                    if down { MacroAction::MouseDown { button } } else { MacroAction::MouseUp { button } };
                session.push(at, action);
            }
            RawEvent::Move { x, y } => {
                let throttled = session.last_move_at.is_some_and(|t| at.saturating_duration_since(t) < MOVE_THROTTLE);
                if session.record_moves && !throttled {
                    session.last_move_at = Some(at);
                    session.move_if_needed(at, x, y);
                }
            }
            RawEvent::Wheel { delta, .. } => session.push(at, MacroAction::Wheel { delta }),
        }
        session.events.len() > before
    }

    /// Termina la grabación y devuelve los eventos normalizados.
    pub fn stop(&self) -> Option<Vec<MacroEvent>> {
        self.session.guard().take().map(|s| normalize(s.events))
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Pressable {
    Key(u16),
    Button(MouseButton),
}

/// Elimina pulsaciones sin pareja (p. ej. la tecla que ya estaba pulsada al
/// empezar o el modificador del atajo de parada) para que la macro nunca
/// deje teclas o botones bloqueados. Las esperas de los eventos eliminados se
/// acumulan en el siguiente evento para conservar el ritmo.
pub fn normalize(events: Vec<MacroEvent>) -> Vec<MacroEvent> {
    let mut keep = vec![true; events.len()];
    let mut open: HashMap<Pressable, usize> = HashMap::new();

    for (index, event) in events.iter().enumerate() {
        let (item, down) = match event.action {
            MacroAction::KeyDown { vk } => (Pressable::Key(vk), true),
            MacroAction::KeyUp { vk } => (Pressable::Key(vk), false),
            MacroAction::MouseDown { button } => (Pressable::Button(button), true),
            MacroAction::MouseUp { button } => (Pressable::Button(button), false),
            _ => continue,
        };
        if down {
            match open.entry(item) {
                Entry::Occupied(_) => keep[index] = false,
                Entry::Vacant(slot) => {
                    slot.insert(index);
                }
            }
        } else if open.remove(&item).is_none() {
            keep[index] = false;
        }
    }
    for index in open.into_values() {
        keep[index] = false;
    }

    let mut carried = 0u32;
    let mut result = Vec::with_capacity(events.len());
    for (event, keep) in events.into_iter().zip(keep) {
        if keep {
            result.push(MacroEvent { delay_ms: event.delay_ms.saturating_add(carried), action: event.action });
            carried = 0;
        } else {
            carried = carried.saturating_add(event.delay_ms);
        }
    }
    if let Some(first) = result.first_mut() {
        first.delay_ms = 0;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ev(delay_ms: u32, action: MacroAction) -> MacroEvent {
        MacroEvent { delay_ms, action }
    }

    #[test]
    fn normalize_drops_orphans_and_carries_delay() {
        let events = vec![
            ev(0, MacroAction::KeyUp { vk: 0x41 }),   // suelta sin pulsar
            ev(100, MacroAction::KeyDown { vk: 0x42 }),
            ev(50, MacroAction::KeyUp { vk: 0x42 }),
            ev(20, MacroAction::KeyDown { vk: 0x11 }), // Ctrl del atajo, nunca se suelta
            ev(30, MacroAction::Wheel { delta: 120 }),
        ];
        let result = normalize(events);
        assert_eq!(
            result,
            vec![
                ev(0, MacroAction::KeyDown { vk: 0x42 }),
                ev(50, MacroAction::KeyUp { vk: 0x42 }),
                ev(50, MacroAction::Wheel { delta: 120 }),
            ]
        );
    }

    #[test]
    fn recorder_collapses_autorepeat_and_ignores_own_window() {
        let recorder = Recorder::default();
        assert!(recorder.start(false));
        let t0 = Instant::now();
        let key = |down, own_window| RawEvent::Key { vk: 0x57, down, own_window };

        assert!(recorder.feed(t0, key(true, false)));
        assert!(!recorder.feed(t0 + Duration::from_millis(30), key(true, false)));
        assert!(!recorder.feed(t0 + Duration::from_millis(40), key(true, true)));
        assert!(recorder.feed(t0 + Duration::from_millis(200), key(false, false)));

        let click = RawEvent::Button { button: MouseButton::Left, down: true, x: 10, y: 20, own_window: false };
        assert!(recorder.feed(t0 + Duration::from_millis(300), click));
        assert!(!recorder.feed(t0, RawEvent::Move { x: 1, y: 1 }), "movimientos desactivados");

        let events = recorder.stop().unwrap();
        // El MouseDown sin MouseUp se descarta en la normalización.
        assert_eq!(
            events,
            vec![
                ev(0, MacroAction::KeyDown { vk: 0x57 }),
                ev(200, MacroAction::KeyUp { vk: 0x57 }),
                ev(100, MacroAction::MouseMove { x: 10, y: 20 }),
            ]
        );
        assert!(!recorder.is_recording());
    }
}
