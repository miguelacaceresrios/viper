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
