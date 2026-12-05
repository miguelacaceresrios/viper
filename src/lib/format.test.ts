import { describe, expect, it } from "vitest";
import {
  actionName,
  configSummary,
  formatDuration,
  formatHotkey,
  gameHue,
  keyName,
  macroDurationMs,
  sameHotkey,
  stopName,
} from "./format";
import type { ClickerConfig, Hotkey } from "./types";

const key = (vk: number): Hotkey => ({ code: { type: "key", vk }, ctrl: false, shift: false, alt: false });

describe("nombres de teclas", () => {
  it("traduce funciones, letras y números", () => {
    expect(keyName(0x75)).toBe("F6");
    expect(keyName(0x41)).toBe("A");
    expect(keyName(0x31)).toBe("1");
    expect(keyName(0x60)).toBe("Num 0");
  });

  it("cae a un código legible para teclas desconocidas", () => {
    expect(keyName(0xff)).toMatch(/VK 0xFF/);
  });
});

describe("atajos", () => {
  it("compone modificadores en orden", () => {
    expect(formatHotkey({ ...key(0x75), ctrl: true, shift: true })).toBe("Ctrl + Shift + F6");
  });

  it("distingue igualdad estructural", () => {
    expect(sameHotkey(key(0x75), key(0x75))).toBe(true);
    expect(sameHotkey(key(0x75), key(0x76))).toBe(false);
    expect(sameHotkey(null, key(0x75))).toBe(false);
  });
});

describe("acciones de macro y condiciones de parada", () => {
  it("describe pulsaciones y ruedas", () => {
    expect(actionName({ type: "keyDown", vk: 0x41 })).toBe("A ↓");
    expect(actionName({ type: "wait" })).toBe("Pausa");
    expect(actionName({ type: "wheel", delta: 120 })).toBe("Rueda arriba");
  });

  it("resume la condición de parada", () => {
    expect(stopName({ type: "never" })).toBe("Sin límite");
    expect(stopName({ type: "afterClicks", count: 1000 })).toMatch(/1000/);
  });
});

describe("duración de macros", () => {
  it("suma esperas y aplica la velocidad", () => {
    const events = [{ delayMs: 100 }, { delayMs: 300 }];
    expect(macroDurationMs(events, 1)).toBe(400);
    expect(macroDurationMs(events, 2)).toBe(200);
  });

  it("formatea segundos y minutos", () => {
    expect(formatDuration(2500)).toBe("2.5s");
    expect(formatDuration(65000)).toBe("1:05");
  });
});

describe("resumen de configuración", () => {
  it("incluye CPS, objetivo, modo y parada", () => {
    const config = {
      cps: 20,
      target: { type: "mouse", button: "left" },
      mode: "toggle",
      stop: { type: "never" },
    } as ClickerConfig;
    expect(configSummary(config)).toEqual(["20 CPS", "Clic izquierdo", "Alternar", "Sin límite"]);
  });
});

describe("color por juego", () => {
  it("es estable y está en rango", () => {
    expect(gameHue("Minecraft")).toBe(gameHue("  minecraft "));
    for (const game of ["Minecraft", "Roblox", "Cookie Clicker", "Terraria"]) {
      expect(gameHue(game)).toBeGreaterThanOrEqual(0);
      expect(gameHue(game)).toBeLessThan(360);
    }
  });

  it("sin juego usa el verde de la app", () => {
    expect(gameHue("")).toBe(148);
  });
});
