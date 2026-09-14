//! Espera de alta precisión.
//!
//! `thread::sleep` en Windows tiene una resolución de ~15.6 ms, insuficiente
//! para cadencias altas. Se combina un *waitable timer* de alta resolución
//! (Windows 10 1803+) para la mayor parte de la espera con un *spin* corto
//! al final, que aporta precisión sub-milisegundo sin quemar un núcleo entero.

use std::time::{Duration, Instant};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Media::{timeBeginPeriod, timeEndPeriod};
use windows::Win32::System::Threading::{
    CreateWaitableTimerExW, SetWaitableTimer, WaitForSingleObject, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, INFINITE,
    TIMER_ALL_ACCESS,
};

/// Margen final que se resuelve con spin-wait.
const SPIN_MARGIN: Duration = Duration::from_micros(1_200);

pub struct PrecisionTimer {
    handle: Option<HANDLE>,
}

impl Default for PrecisionTimer {
    fn default() -> Self {
        Self::new()
    }
}

impl PrecisionTimer {
    pub fn new() -> Self {
        let handle = unsafe {
            CreateWaitableTimerExW(
                None,
                PCWSTR::null(),
                CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
                TIMER_ALL_ACCESS.0,
            )
        }
        .ok();
        if handle.is_none() {
            // Sistemas antiguos: al menos subimos la resolución del planificador.
            unsafe {
                timeBeginPeriod(1);
            }
        }
        Self { handle }
    }

    /// Duerme hasta `deadline`. Si ya pasó, vuelve inmediatamente.
    pub fn sleep_until(&self, deadline: Instant) {
        let now = Instant::now();
        if deadline <= now {
            return;
        }
        let remaining = deadline - now;
        if remaining > SPIN_MARGIN {
            self.coarse_sleep(remaining - SPIN_MARGIN);
        }
        while Instant::now() < deadline {
            std::hint::spin_loop();
        }
    }

    pub fn sleep(&self, duration: Duration) {
        self.sleep_until(Instant::now() + duration);
    }

    /// Espera sin spin final: precisión ~0.5 ms, coste de CPU nulo.
    pub fn coarse_sleep(&self, duration: Duration) {
        match self.handle {
            Some(handle) => {
                // Tiempo relativo negativo en unidades de 100 ns.
                let due = -((duration.as_nanos() / 100).max(1) as i64);
                unsafe {
                    if SetWaitableTimer(handle, &due, 0, None, None, false).is_ok() {
                        WaitForSingleObject(handle, INFINITE);
                    } else {
                        std::thread::sleep(duration);
                    }
                }
            }
            None => std::thread::sleep(duration),
        }
    }
}

impl Drop for PrecisionTimer {
    fn drop(&mut self) {
        unsafe {
            match self.handle {
                Some(handle) => {
                    let _ = CloseHandle(handle);
                }
                None => {
                    timeEndPeriod(1);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sleeps_close_to_requested_duration() {
        let timer = PrecisionTimer::new();
        for _ in 0..5 {
            let start = Instant::now();
            timer.sleep(Duration::from_millis(5));
            let elapsed = start.elapsed();
            assert!(elapsed >= Duration::from_millis(5), "durmió de menos: {elapsed:?}");
            assert!(elapsed < Duration::from_millis(30), "durmió demasiado: {elapsed:?}");
        }
    }
}
