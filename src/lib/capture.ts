// Captura de atajos desde la propia ventana (eventos del DOM).
//
// Funciona en paralelo a la captura por hook global del backend: mientras se
// asigna un atajo la ventana de Viper tiene el foco, así que el DOM recibe la
// tecla aunque el hook no lo haga. La lógica replica `CaptureSession` en
// src-tauri/src/hotkeys.rs para que ambos caminos den el mismo resultado.

import type { Hotkey, InputCode, MouseButton } from "./types";

const VK_ESCAPE = 0x1b;
const CTRL = [0x11, 0xa2, 0xa3];
const SHIFT = [0x10, 0xa0, 0xa1];
const ALT = [0x12, 0xa4, 0xa5];
const MODIFIERS = [...CTRL, ...SHIFT, ...ALT];

/** Modificadores con lado: el hook de Windows siempre informa izquierda/derecha. */
const SIDED: Record<string, number> = {
  ShiftLeft: 0xa0,
  ShiftRight: 0xa1,
  ControlLeft: 0xa2,
  ControlRight: 0xa3,
  AltLeft: 0xa4,
  AltRight: 0xa5,
};

/** `MouseEvent.button` → botón de Viper. El izquierdo (0) se reserva para la interfaz. */
const DOM_BUTTONS: Record<number, MouseButton> = { 1: "middle", 2: "right", 3: "x1", 4: "x2" };

export type CaptureOutcome = { type: "pending" } | { type: "cancelled" } | { type: "captured"; hotkey: Hotkey };

const PENDING: CaptureOutcome = { type: "pending" };

const codeKey = (code: InputCode) => (code.type === "key" ? `k${code.vk}` : `m${code.button}`);

/** Estado de una captura: empieza vacío cada vez. */
export function createCaptureSession() {
  const pressed = new Set<string>();
  let modifierCandidate: number | null = null;
  const held = (vks: number[]) => vks.some((vk) => pressed.has(`k${vk}`));

  return (code: InputCode, down: boolean): CaptureOutcome => {
    const ctrl = held(CTRL);
    const shift = held(SHIFT);
    const alt = held(ALT);
    const id = codeKey(code);
    if (down) {
      if (pressed.has(id)) return PENDING; // autorrepetición
      pressed.add(id);
    } else {
      pressed.delete(id);
    }

    if (code.type === "mouse" && code.button === "left") return PENDING;
    if (code.type === "key" && down && code.vk === VK_ESCAPE) return { type: "cancelled" };
    if (code.type === "key" && down && MODIFIERS.includes(code.vk)) {
      modifierCandidate = code.vk;
      return PENDING;
    }
    if (down) return { type: "captured", hotkey: { code, ctrl, shift, alt } };
    // Soltar un modificador sin pulsar otra tecla lo asigna en solitario.
    if (code.type === "key" && code.vk === modifierCandidate) {
      return { type: "captured", hotkey: { code, ctrl: false, shift: false, alt: false } };
    }
    return PENDING;
  };
}

/**
 * Código virtual de Windows de un evento de teclado. En WebView2 (Chromium en
 * Windows) `keyCode` es el VK real, que respeta la distribución del teclado
 * (p. ej. la tecla «º» del teclado español). Devuelve null si no se puede usar.
 */
export function domKeyToVk(event: Pick<KeyboardEvent, "keyCode" | "code">): number | null {
  if (event.code in SIDED) return SIDED[event.code];
  const vk = event.keyCode;
  // 0: desconocida; 229: composición de un IME.
  if (!vk || vk === 229 || vk > 0xfe) return null;
  return vk;
}

export function domMouseButton(button: number): MouseButton | null {
  return DOM_BUTTONS[button] ?? null;
}

/**
 * Escucha teclado y ratón en la ventana hasta capturar un atajo o cancelar.
 * Bloquea las acciones del navegador (F5, Ctrl+R, Alt, atrás/adelante) mientras
 * dura. Devuelve una función que deja de escuchar.
 */
export function listenDomCapture(onDone: (hotkey: Hotkey | null) => void): () => void {
  const feed = createCaptureSession();
  let finished = false;

  const handle = (outcome: CaptureOutcome) => {
    if (finished || outcome.type === "pending") return;
    finished = true;
    stop();
    onDone(outcome.type === "captured" ? outcome.hotkey : null);
  };

  const onKey = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const vk = domKeyToVk(event);
    if (vk !== null) handle(feed({ type: "key", vk }, event.type === "keydown"));
  };
  const onMouse = (event: MouseEvent) => {
    const button = domMouseButton(event.button);
    if (!button) return; // el clic izquierdo sigue funcionando (botón «Cancelar»)
    event.preventDefault();
    if (event.type === "mousedown") handle(feed({ type: "mouse", button }, true));
  };

  const options = { capture: true } as const;
  window.addEventListener("keydown", onKey, options);
  window.addEventListener("keyup", onKey, options);
  window.addEventListener("mousedown", onMouse, options);
  window.addEventListener("mouseup", onMouse, options);
  window.addEventListener("auxclick", onMouse, options);

  function stop() {
    window.removeEventListener("keydown", onKey, options);
    window.removeEventListener("keyup", onKey, options);
    window.removeEventListener("mousedown", onMouse, options);
    window.removeEventListener("mouseup", onMouse, options);
    window.removeEventListener("auxclick", onMouse, options);
  }
  return () => {
    finished = true;
    stop();
  };
}
