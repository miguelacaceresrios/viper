//! Motores de automatización: autoclicker, reproductor y grabador de macros.

pub mod clicker;
pub mod player;
pub mod recorder;

use crate::input::timer::PrecisionTimer;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Tramo máximo de espera entre comprobaciones de cancelación.
const CANCEL_SLICE: Duration = Duration::from_millis(25);

/// Espera hasta `deadline` comprobando periódicamente `active`.
/// Devuelve `false` si la ejecución se canceló durante la espera.
pub(crate) fn wait_until(timer: &PrecisionTimer, deadline: Instant, active: &AtomicBool) -> bool {
    loop {
        if !active.load(Ordering::Relaxed) {
            return false;
        }
        let now = Instant::now();
        if deadline <= now {
            return true;
        }
        let remaining = deadline - now;
        if remaining > CANCEL_SLICE * 2 {
            timer.coarse_sleep(CANCEL_SLICE);
        } else {
            timer.sleep_until(deadline);
            return active.load(Ordering::Relaxed);
        }
    }
}
