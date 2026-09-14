//! Reproductor de macros.

use super::wait_until;
use crate::error::LockExt;
use crate::input::{self, send, timer::PrecisionTimer};
use crate::models::{Macro, MacroAction, MouseButton, StopReason};
use serde::Serialize;
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const PROGRESS_PERIOD: Duration = Duration::from_millis(60);
/// Si la reproducción se retrasa más que esto, se resincroniza.
const MAX_LAG: Duration = Duration::from_millis(250);
/// Pausa mínima entre repeticiones de macros sin esperas, para no saturar la CPU.
const MIN_LOOP_PAUSE: Duration = Duration::from_millis(10);

pub const MIN_SPEED: f64 = 0.1;
pub const MAX_SPEED: f64 = 10.0;

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackProgress {
    pub macro_id: String,
    pub repetition: u32,
    pub index: usize,
    pub total: usize,
}

#[derive(Clone, Debug)]
pub struct PlaybackSummary {
    pub macro_id: String,
    pub repetitions: u32,
    pub reason: StopReason,
}

pub type ProgressFn = Box<dyn Fn(PlaybackProgress) + Send>;
pub type FinishFn = Box<dyn FnOnce(PlaybackSummary) + Send>;

struct Playback {
    macro_id: String,
    active: AtomicBool,
    reason: Mutex<StopReason>,
}

#[derive(Default)]
pub struct MacroPlayer {
    current: Mutex<Option<Arc<Playback>>>,
}

impl MacroPlayer {
    pub fn playing_id(&self) -> Option<String> {
        self.current
            .guard()
            .as_ref()
            .filter(|p| p.active.load(Ordering::Relaxed))
            .map(|p| p.macro_id.clone())
    }

    pub fn start(&self, macro_def: Macro, failsafe: bool, on_progress: ProgressFn, on_finish: FinishFn) -> bool {
        let mut current = self.current.guard();
        if current.as_ref().is_some_and(|p| p.active.load(Ordering::Relaxed)) {
            return false;
        }
        let playback = Arc::new(Playback {
            macro_id: macro_def.id.clone(),
            active: AtomicBool::new(true),
            reason: Mutex::new(StopReason::Manual),
        });
        *current = Some(playback.clone());

        thread::Builder::new()
            .name("viper-macro-player".into())
            .spawn(move || {
                let (repetitions, finished) = play(&macro_def, failsafe, &playback.active, &on_progress);
                playback.active.store(false, Ordering::Relaxed);
                let reason = finished.unwrap_or_else(|| *playback.reason.guard());
                on_finish(PlaybackSummary { macro_id: macro_def.id, repetitions, reason });
            })
            .expect("no se pudo crear el hilo del reproductor");
        true
    }

    pub fn stop(&self, reason: StopReason) -> bool {
        let current = self.current.guard();
        match current.as_ref() {
            Some(p) if p.active.load(Ordering::Relaxed) => {
                *p.reason.guard() = reason;
                p.active.store(false, Ordering::Relaxed);
                true
            }
            _ => false,
        }
    }
}

/// Registra lo que está pulsado para soltarlo siempre al terminar.
#[derive(Default)]
struct Pressed {
    keys: HashSet<u16>,
    buttons: HashSet<MouseButton>,
}

impl Pressed {
    fn release_all(&mut self) {
        for vk in self.keys.drain() {
            send::key_up(vk);
        }
        for button in self.buttons.drain() {
            send::mouse_up(button);
        }
    }
}

fn execute(action: MacroAction, pressed: &mut Pressed) {
    match action {
        MacroAction::KeyDown { vk } => {
            pressed.keys.insert(vk);
            send::key_down(vk);
        }
        MacroAction::KeyUp { vk } => {
            pressed.keys.remove(&vk);
            send::key_up(vk);
        }
        MacroAction::MouseDown { button } => {
            pressed.buttons.insert(button);
            send::mouse_down(button);
        }
        MacroAction::MouseUp { button } => {
            pressed.buttons.remove(&button);
            send::mouse_up(button);
        }
        MacroAction::MouseMove { x, y } => send::move_to(x, y),
        MacroAction::Wheel { delta } => send::wheel(delta),
        MacroAction::Wait => {}
    }
}

fn play(
    macro_def: &Macro,
    failsafe: bool,
    active: &AtomicBool,
    on_progress: &ProgressFn,
) -> (u32, Option<StopReason>) {
    let timer = PrecisionTimer::new();
    let speed = macro_def.speed.clamp(MIN_SPEED, MAX_SPEED);
    let total = macro_def.events.len();
    let cycle_has_delay = macro_def.events.iter().any(|e| e.delay_ms > 0);
    let mut pressed = Pressed::default();
    let mut repetitions = 0u32;
    let mut cursor = Instant::now();
    let mut last_progress = Instant::now() - PROGRESS_PERIOD;

    let outcome = 'outer: loop {
        if total == 0 || (macro_def.repeat != 0 && repetitions >= macro_def.repeat) {
            break None;
        }
        for (index, event) in macro_def.events.iter().enumerate() {
            cursor += Duration::from_secs_f64(event.delay_ms as f64 / 1000.0 / speed);
            if !wait_until(&timer, cursor, active) {
                break 'outer Some(None);
            }
            let now = Instant::now();
            if now > cursor + MAX_LAG {
                cursor = now;
            }
            if failsafe && input::failsafe_triggered() {
                break 'outer Some(Some(StopReason::Failsafe));
            }
            execute(event.action, &mut pressed);

            if now.duration_since(last_progress) >= PROGRESS_PERIOD {
                last_progress = now;
                on_progress(PlaybackProgress {
                    macro_id: macro_def.id.clone(),
                    repetition: repetitions + 1,
                    index: index + 1,
                    total,
                });
            }
        }
        repetitions += 1;
        // Suelta teclas "colgadas" entre repeticiones.
        pressed.release_all();
        if !cycle_has_delay {
            cursor = Instant::now() + MIN_LOOP_PAUSE;
        }
    };

    pressed.release_all();
    match outcome {
        // Completó todas las repeticiones.
        None => (repetitions, Some(StopReason::Completed)),
        // Interrumpida: `None` interno = cancelada externamente (motivo en `Playback`).
        Some(reason) => (repetitions, reason),
    }
}
