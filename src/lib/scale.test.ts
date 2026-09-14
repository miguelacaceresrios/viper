import { describe, expect, it } from "vitest";
import {
  baseJitterToRange,
  bestUnit,
  cpsFromInterval,
  cpsToSlider,
  intervalMsFromCps,
  intervalValue,
  rangeToBaseJitter,
  sliderToCps,
} from "./scale";

describe("escala logarítmica de CPS", () => {
  it("mapea los extremos al inicio y al final del slider", () => {
    expect(cpsToSlider(1)).toBe(0);
    expect(cpsToSlider(1000)).toBe(1000);
  });

  it("coloca 10 CPS a un tercio y 100 a dos tercios del recorrido", () => {
    expect(cpsToSlider(10)).toBeCloseTo(333.33, 1);
    expect(cpsToSlider(100)).toBeCloseTo(666.66, 1);
  });

  it("redondea a medios pasos por debajo de 20 CPS y a enteros por encima", () => {
    expect(Number.isInteger(sliderToCps(1000))).toBe(true);
    const low = sliderToCps(cpsToSlider(7.5));
    expect(low % 0.5).toBe(0);
  });

  it("es reversible en los presets habituales", () => {
    for (const cps of [5, 10, 50, 100, 500, 1000]) {
      expect(sliderToCps(cpsToSlider(cps))).toBeCloseTo(cps, 0);
    }
  });
});

describe("intervalo entre clics", () => {
  it("convierte intervalo ↔ CPS en ambos sentidos", () => {
    expect(cpsFromInterval(500, "ms")).toBe(2);
    expect(cpsFromInterval(2, "s")).toBe(0.5);
    expect(cpsFromInterval(1, "min")).toBeCloseTo(1 / 60, 6);
    expect(intervalMsFromCps(0.5)).toBe(2000);
  });

  it("expresa el intervalo en la unidad pedida con redondeo legible", () => {
    expect(intervalValue(2000, "s")).toBe(2);
    expect(intervalValue(2500, "s")).toBe(2.5);
    expect(intervalValue(90_000, "min")).toBe(1.5);
    expect(intervalValue(50, "ms")).toBe(50);
  });

  it("elige la unidad más legible", () => {
    expect(bestUnit(50)).toBe("ms");
    expect(bestUnit(2000)).toBe("s");
    expect(bestUnit(120_000)).toBe("min");
  });
});

describe("rango aleatorio ↔ base + variación", () => {
  it("convierte base+jitter en un rango simétrico", () => {
    expect(baseJitterToRange(5, 0.3)).toEqual({ minMs: 140, maxMs: 260 }); // 200 ms ±30%
    expect(baseJitterToRange(5, 0)).toEqual({ minMs: 200, maxMs: 200 });
  });

  it("convierte un rango en base (punto medio) + jitter", () => {
    expect(rangeToBaseJitter(140, 260)).toEqual({ cps: 5, jitter: 0.3 });
    const wide = rangeToBaseJitter(100, 500);
    expect(intervalMsFromCps(wide.cps)).toBeCloseTo(300, 6);
    expect(wide.jitter).toBeCloseTo(0.6666, 3);
  });

  it("es reversible e ignora el orden de los extremos", () => {
    const { cps, jitter } = rangeToBaseJitter(260, 140);
    const range = baseJitterToRange(cps, jitter);
    expect(range.minMs).toBeCloseTo(140, 6);
    expect(range.maxMs).toBeCloseTo(260, 6);
  });
});
