// Mapa logarítmico del slider de CPS: 0–1000 del control ↔ 1–1000 CPS reales.
// Da más recorrido a las velocidades bajas, que es donde se afina de verdad.

const LOG_MAX = 3; // 10^3 = 1000 CPS

export function cpsToSlider(cps: number): number {
  return (Math.log10(Math.max(cps, 1)) / LOG_MAX) * 1000;
}

export function sliderToCps(value: number): number {
  const cps = 10 ** ((value / 1000) * LOG_MAX);
  // Medios pasos por debajo de 20 CPS; enteros por encima.
  return cps < 20 ? Math.round(cps * 2) / 2 : Math.round(cps);
}

// ── Intervalo (el inverso de los CPS) ──────────────────────────────────────

export type IntervalUnit = "ms" | "s" | "min";

/** Milisegundos que ocupa una unidad. */
export const UNIT_MS: Record<IntervalUnit, number> = { ms: 1, s: 1000, min: 60_000 };

export const UNIT_LABEL: Record<IntervalUnit, string> = { ms: "ms", s: "seg", min: "min" };

export function cpsFromInterval(value: number, unit: IntervalUnit): number {
  const ms = value * UNIT_MS[unit];
  return ms > 0 ? 1000 / ms : 0;
}

export function intervalMsFromCps(cps: number): number {
  return cps > 0 ? 1000 / cps : 0;
}

/** Valor de un intervalo (en ms) expresado en la unidad indicada, redondeado. */
export function intervalValue(ms: number, unit: IntervalUnit): number {
  const raw = ms / UNIT_MS[unit];
  const decimals = unit === "ms" ? 0 : raw < 10 ? 2 : 1;
  return Math.round(raw * 10 ** decimals) / 10 ** decimals;
}

/** Elige la unidad más legible para un intervalo dado en ms. */
export function bestUnit(ms: number): IntervalUnit {
  if (ms < 1000) return "ms";
  if (ms < 60_000) return "s";
  return "min";
}

// ── Rango aleatorio ↔ base + variación ─────────────────────────────────────
// El motor guarda una cadencia base (cps) y una variación (jitter, 0–0.95).
// Un rango [min, max] equivale a base = punto medio y jitter = mitad del ancho
// relativo, de modo que cada clic cae uniformemente entre min y max.

export const MAX_JITTER = 0.95;

export function baseJitterToRange(cps: number, jitter: number): { minMs: number; maxMs: number } {
  const base = intervalMsFromCps(cps);
  const j = Math.max(0, Math.min(jitter, MAX_JITTER));
  return { minMs: base * (1 - j), maxMs: base * (1 + j) };
}

export function rangeToBaseJitter(aMs: number, bMs: number): { cps: number; jitter: number } {
  const min = Math.max(1, Math.min(aMs, bMs));
  const max = Math.max(min, aMs, bMs);
  const base = (min + max) / 2;
  const jitter = max + min > 0 ? Math.min((max - min) / (max + min), MAX_JITTER) : 0;
  return { cps: base > 0 ? 1000 / base : 0, jitter };
}
