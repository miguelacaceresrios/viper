//! Mide la precisión real del temporizador de alta resolución de Viper.
//!
//! Ejecutar:  cargo run --release --example bench_timer
//!
//! Imprime una tabla en Markdown lista para pegar en el README: para cada
//! cadencia objetivo mide el error entre el instante planificado y el real.

use std::time::{Duration, Instant};
use viper_lib::input::timer::PrecisionTimer;

const TARGETS: [f64; 6] = [10.0, 50.0, 100.0, 250.0, 500.0, 1000.0];

fn main() {
    println!("## Precisión del temporizador ({})\n", std::env::consts::OS);
    println!("| CPS objetivo | Intervalo | Error medio | Error p99 | CPS reales |");
    println!("|---:|---:|---:|---:|---:|");

    // Calentamiento: la primera espera crea el waitable timer y sube la resolución.
    let warmup = PrecisionTimer::new();
    warmup.sleep(Duration::from_millis(50));

    for &cps in &TARGETS {
        let interval = Duration::from_secs_f64(1.0 / cps);
        let iterations = ((cps * 3.0) as usize).clamp(300, 5000);
        let timer = PrecisionTimer::new();

        let mut errors_ms = Vec::with_capacity(iterations);
        let start = Instant::now();
        let mut deadline = start;
        for _ in 0..iterations {
            deadline += interval;
            timer.sleep_until(deadline);
            let now = Instant::now();
            let error = now.saturating_duration_since(deadline).as_secs_f64()
                - deadline.saturating_duration_since(now).as_secs_f64();
            errors_ms.push(error.abs() * 1000.0);
        }
        let effective_cps = iterations as f64 / start.elapsed().as_secs_f64();

        let mean = errors_ms.iter().sum::<f64>() / errors_ms.len() as f64;
        errors_ms.sort_by(|a, b| a.total_cmp(b));
        let p99 = errors_ms[((errors_ms.len() as f64 * 0.99) as usize).min(errors_ms.len() - 1)];

        println!(
            "| {:.0} | {:.3} ms | {:.3} ms | {:.3} ms | {:.1} |",
            cps,
            interval.as_secs_f64() * 1000.0,
            mean,
            p99,
            effective_cps,
        );
    }
}
