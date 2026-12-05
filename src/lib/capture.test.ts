import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCaptureSession, domKeyToVk, listenDomCapture, type CaptureOutcome } from "./capture";
import type { Hotkey, InputCode } from "./types";

const VK_F6 = 0x75;
const VK_E = 0x45;
const VK_LCTRL = 0xa2;
const VK_LALT = 0xa4;
const VK_OEM_5 = 0xdc; // «º» en el teclado español

const k = (vk: number): InputCode => ({ type: "key", vk });
const hk = (code: InputCode, mods: Partial<Hotkey> = {}): CaptureOutcome => ({
  type: "captured",
  hotkey: { code, ctrl: false, shift: false, alt: false, ...mods },
});

/** Alimenta una captura nueva y devuelve el primer resultado que no sea "pending". */
function run(events: [InputCode, boolean][]): CaptureOutcome {
  const feed = createCaptureSession();
  for (const [code, down] of events) {
    const outcome = feed(code, down);
    if (outcome.type !== "pending") return outcome;
  }
  return { type: "pending" };
}

describe("sesión de captura (igual que CaptureSession en Rust)", () => {
  it("captura una tecla sola", () => {
    expect(run([[k(VK_F6), true]])).toEqual(hk(k(VK_F6)));
  });

  it("captura una combinación con modificador", () => {
    expect(
      run([
        [k(VK_LCTRL), true],
        [k(VK_F6), true],
      ]),
    ).toEqual(hk(k(VK_F6), { ctrl: true }));
  });

  it("un modificador solo se asigna al soltarlo", () => {
    expect(
      run([
        [k(VK_LALT), true],
        [k(VK_LALT), true],
        [k(VK_LALT), false],
      ]),
    ).toEqual(hk(k(VK_LALT)));
  });

  it("Esc cancela", () => {
    expect(run([[k(0x1b), true]])).toEqual({ type: "cancelled" });
  });

  it("ignora el clic izquierdo y toma un botón lateral", () => {
    const left: InputCode = { type: "mouse", button: "left" };
    const x1: InputCode = { type: "mouse", button: "x1" };
    expect(
      run([
        [left, true],
        [left, false],
        [x1, true],
      ]),
    ).toEqual(hk(x1));
  });

  it("soltar una tecla pulsada antes de empezar no asigna nada", () => {
    expect(run([[k(VK_F6), false]])).toEqual({ type: "pending" });
  });
});

describe("tecla del DOM → código virtual de Windows", () => {
  it("usa keyCode, que respeta la distribución del teclado", () => {
    expect(domKeyToVk({ keyCode: VK_E, code: "KeyE" })).toBe(VK_E);
    expect(domKeyToVk({ keyCode: VK_OEM_5, code: "Backquote" })).toBe(VK_OEM_5);
  });

  it("distingue modificadores izquierdo y derecho como el hook", () => {
    expect(domKeyToVk({ keyCode: 17, code: "ControlLeft" })).toBe(0xa2);
    expect(domKeyToVk({ keyCode: 18, code: "AltRight" })).toBe(0xa5);
    expect(domKeyToVk({ keyCode: 16, code: "ShiftRight" })).toBe(0xa1);
  });

  it("descarta teclas desconocidas y composición de IME", () => {
    expect(domKeyToVk({ keyCode: 0, code: "" })).toBeNull();
    expect(domKeyToVk({ keyCode: 229, code: "KeyA" })).toBeNull();
  });
});

describe("captura desde la ventana", () => {
  // Node no tiene DOM: una EventTarget basta para simular `window`.
  beforeEach(() => {
    vi.stubGlobal("window", new EventTarget());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const key = (type: "keydown" | "keyup", keyCode: number, code = "") =>
    Object.assign(new Event(type, { cancelable: true }), { keyCode, code });
  const mouse = (type: "mousedown" | "mouseup", button: number) =>
    Object.assign(new Event(type, { cancelable: true }), { button });

  it("captura la tecla pulsada y bloquea la acción del navegador (F5)", () => {
    const done = vi.fn();
    listenDomCapture(done);
    const f5 = key("keydown", 0x74, "F5");
    window.dispatchEvent(f5);
    expect(f5.defaultPrevented).toBe(true);
    expect(done).toHaveBeenCalledWith({ code: k(0x74), ctrl: false, shift: false, alt: false });
  });

  it("captura Ctrl+E", () => {
    const done = vi.fn();
    listenDomCapture(done);
    window.dispatchEvent(key("keydown", 17, "ControlLeft"));
    window.dispatchEvent(key("keydown", VK_E, "KeyE"));
    expect(done).toHaveBeenCalledWith({ code: k(VK_E), ctrl: true, shift: false, alt: false });
  });

  it("deja pasar el clic izquierdo (botón Cancelar) y captura el botón lateral", () => {
    const done = vi.fn();
    listenDomCapture(done);
    const left = mouse("mousedown", 0);
    window.dispatchEvent(left);
    expect(left.defaultPrevented).toBe(false);
    expect(done).not.toHaveBeenCalled();
    window.dispatchEvent(mouse("mousedown", 4));
    expect(done).toHaveBeenCalledWith({ code: { type: "mouse", button: "x2" }, ctrl: false, shift: false, alt: false });
  });

  it("Esc cancela y deja de escuchar", () => {
    const done = vi.fn();
    listenDomCapture(done);
    window.dispatchEvent(key("keydown", 0x1b, "Escape"));
    window.dispatchEvent(key("keydown", VK_E, "KeyE"));
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith(null);
  });

  it("al detenerla no captura nada más", () => {
    const done = vi.fn();
    const stop = listenDomCapture(done);
    stop();
    window.dispatchEvent(key("keydown", VK_E, "KeyE"));
    expect(done).not.toHaveBeenCalled();
  });
});
