import { describe, expect, it } from "vitest";
import { cpsToSlider, sliderToCps } from "./scale";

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
