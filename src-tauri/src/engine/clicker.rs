//! Motor de clics de alta precisión.

use super::wait_until;
use crate::error::LockExt;
use crate::input::{self, send, timer::PrecisionTimer};
use crate::models::{ClickPosition, ClickerConfig, ClickerTelemetry, FireTarget, StopCondition, StopReason};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const TELEMETRY_PERIOD: Duration = Duration::from_millis(100);
const CPS_WINDOW: Duration = Duration::from_secs(1);
const DOUBLE_CLICK_GAP: Duration = Duration::from_millis(25);

#[derive(Clone, Copy, Debug)]
pub struct ClickSummary {
    pub clicks: u64,
    pub reason: StopReason,
    pub elapsed: Duration,
}

pub type TelemetryFn = Box<dyn Fn(ClickerTelemetry) + Send>;
pub type FinishFn = Box<dyn FnOnce(ClickSummary) + Send>;

struct Run {
    active: AtomicBool,
    reason: Mutex<StopReason>,
}

#[derive(Default)]
pub struct Clicker {
    current: Mutex<Option<Arc<Run>>>,
}

impl Clicker {
    pub fn is_running(&self) -> bool {
        self.current.guard().as_ref().is_some_and(|run| run.active.load(Ordering::Relaxed))
    }

    /// Inicia el motor. Devuelve `false` si ya estaba en marcha.
    pub fn start(&self, config: ClickerConfig, failsafe: bool, on_telemetry: TelemetryFn, on_finish: FinishFn) -> bool {
        let mut current = self.current.guard();
        if current.as_ref().is_some_and(|run| run.active.load(Ordering::Relaxed)) {
            return false;
        }
        let run = Arc::new(Run { active: AtomicBool::new(true), reason: Mutex::new(StopReason::Manual) });
        *current = Some(run.clone());

        let clicks = Arc::new(AtomicU64::new(0));
        let started = Instant::now();

        {
            let run = run.clone();
            let clicks = clicks.clone();
            thread::Builder::new()
                .name("viper-clicker-telemetry".into())
                .spawn(move || telemetry_loop(&run.active, &clicks, started, on_telemetry))
                .expect("no se pudo crear el hilo de telemetría");
        }

        thread::Builder::new()
            .name("viper-clicker".into())
            .spawn(move || {
                let finished = click_loop(&config, failsafe, &run.active, &clicks);
                run.active.store(false, Ordering::Relaxed);
                let reason = finished.unwrap_or_else(|| *run.reason.guard());
                on_finish(ClickSummary { clicks: clicks.load(Ordering::Relaxed), reason, elapsed: started.elapsed() });
            })
            .expect("no se pudo crear el hilo del clicker");
        true
    }

    /// Detiene el motor. Devuelve `true` si estaba activo.
    pub fn stop(&self, reason: StopReason) -> bool {
        let current = self.current.guard();
        match current.as_ref() {
            Some(run) if run.active.load(Ordering::Relaxed) => {
                *run.reason.guard() = reason;
                run.active.store(false, Ordering::Relaxed);
                true
            }
            _ => false,
        }
    }
}

/// Bucle principal. Devuelve `Some(motivo)` si terminó por sí mismo.
fn click_loop(config: &ClickerConfig, failsafe: bool, active: &AtomicBool, clicks: &AtomicU64) -> Option<StopReason> {
    let timer = PrecisionTimer::new();
    let mut rng = fastrand::Rng::new();
    let started = Instant::now();
    let mut schedule = Schedule::new(Duration::from_secs_f64(1.0 / config.cps), config.jitter, started);
    let mut next = started;

    loop {
        if !wait_until(&timer, next, active) {
            return None;
        }
        if failsafe && input::failsafe_triggered() {
            return Some(StopReason::Failsafe);
        }
        if let ClickPosition::Fixed { x, y } = config.position {
            send::move_to(x, y);
        }
        fire(config, &timer);

        let count = clicks.fetch_add(1, Ordering::Relaxed) + 1;
        match config.stop {
            StopCondition::AfterClicks { count: limit } if count >= limit => return Some(StopReason::ClickLimit),
            StopCondition::AfterSeconds { seconds } if started.elapsed().as_secs_f64() >= seconds => {
                return Some(StopReason::TimeLimit)
            }
            _ => {}
        }
        next = schedule.next(Instant::now(), &mut rng);
    }
}

fn fire(config: &ClickerConfig, timer: &PrecisionTimer) {
    let times = if config.double_click { 2 } else { 1 };
    if config.hold_ms == 0 {
        match config.target {
            FireTarget::Mouse { button } => send::mouse_tap(button, times),
            FireTarget::Key { vk } => send::key_tap(vk, times),
        }
        return;
    }
    let hold = Duration::from_millis(config.hold_ms as u64);
    for i in 0..times {
        if i > 0 {
            timer.sleep(DOUBLE_CLICK_GAP);
        }
        match config.target {
            FireTarget::Mouse { button } => {
                send::mouse_down(button);
                timer.sleep(hold);
                send::mouse_up(button);
            }
            FireTarget::Key { vk } => {
                send::key_down(vk);
                timer.sleep(hold);
                send::key_up(vk);
            }
        }
    }
}

fn telemetry_loop(active: &AtomicBool, clicks: &AtomicU64, started: Instant, emit: TelemetryFn) {
    let mut window: VecDeque<(Instant, u64)> = VecDeque::with_capacity(16);
    loop {
        let running = active.load(Ordering::Relaxed);
        let now = Instant::now();
        let count = clicks.load(Ordering::Relaxed);

        window.push_back((now, count));
        while window.len() > 2 && now.duration_since(window[0].0) > CPS_WINDOW {
            window.pop_front();
        }
        let (t0, c0) = window[0];
        let dt = now.duration_since(t0).as_secs_f64();
        let cps = if running && dt > 0.05 { (count - c0) as f64 / dt } else { 0.0 };

        emit(ClickerTelemetry { running, clicks: count, cps, elapsed_ms: started.elapsed().as_millis() as u64 });
        if !running {
            break;
        }
        thread::sleep(TELEMETRY_PERIOD);
    }
}

/// Planificador de cadencia. Cada hueco entre clics se sortea uniformemente en
/// `[interval*(1-jitter), interval*(1+jitter)]`, relativo al objetivo anterior:
/// la media se conserva y cada intervalo real cae dentro del rango (a diferencia
/// de perturbar cada deadline absoluto, que duplicaba la dispersión).
pub struct Schedule {
    interval: Duration,
    jitter: f64,
    base: Instant,
}

impl Schedule {
    pub fn new(interval: Duration, jitter: f64, start: Instant) -> Self {
        Self { interval, jitter, base: start }
    }

    pub fn next(&mut self, now: Instant, rng: &mut fastrand::Rng) -> Instant {
        // jitter < 1, así que el factor siempre es positivo.
        let factor = if self.jitter > 0.0 { 1.0 + self.jitter * (rng.f64() * 2.0 - 1.0) } else { 1.0 };
        self.base += self.interval.mul_f64(factor);
        // Si el sistema se atrasó mucho, resincroniza en vez de disparar una ráfaga.
        if now > self.base + self.interval * 4 {
            self.base = now;
        }
        self.base
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schedule_without_jitter_has_no_drift() {
        let start = Instant::now();
        let interval = Duration::from_millis(10);
        let mut schedule = Schedule::new(interval, 0.0, start);
        let mut rng = fastrand::Rng::with_seed(1);
        let mut last = start;
        for _ in 0..100 {
            last = schedule.next(start, &mut rng);
        }
        assert_eq!(last, start + interval * 100);
    }

    #[test]
    fn schedule_jitter_gaps_are_uniform_in_range_and_keep_mean() {
        let start = Instant::now();
        let interval = Duration::from_millis(100);
        let jitter = 0.4;
        let mut schedule = Schedule::new(interval, jitter, start);
        let mut rng = fastrand::Rng::with_seed(7);
        let min = interval.as_secs_f64() * (1.0 - jitter);
        let max = interval.as_secs_f64() * (1.0 + jitter);
        let n = 4000;
        let mut prev = start;
        let mut total = 0.0;
        for _ in 0..n {
            // Se pasa el objetivo anterior como "ahora" para no disparar el resync.
            let target = schedule.next(prev, &mut rng);
            let gap = target.duration_since(prev).as_secs_f64();
            assert!(gap >= min - 1e-9 && gap <= max + 1e-9, "hueco fuera del rango: {gap}");
            total += gap;
            prev = target;
        }
        let mean = total / n as f64;
        assert!((mean - interval.as_secs_f64()).abs() < 0.003, "la media se desvía: {mean}");
    }

    #[test]
    fn schedule_resyncs_after_long_stall() {
        let start = Instant::now();
        let interval = Duration::from_millis(10);
        let mut schedule = Schedule::new(interval, 0.0, start);
        let mut rng = fastrand::Rng::with_seed(3);
        let late = start + Duration::from_secs(2);
        assert_eq!(schedule.next(late, &mut rng), late);
    }
}
