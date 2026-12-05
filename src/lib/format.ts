import type {
  ClickerConfig,
  FireTarget,
  Hotkey,
  InputCode,
  MacroAction,
  MouseButton,
  StopCondition,
  StopReason,
} from "./types";

const VK_NAMES: Record<number, string> = {
  0x08: "Retroceso",
  0x09: "Tab",
  0x0d: "Enter",
  0x10: "Shift",
  0x11: "Ctrl",
  0x12: "Alt",
  0x13: "Pausa",
  0x14: "Bloq Mayús",
  0x1b: "Esc",
  0x20: "Espacio",
  0x21: "Re Pág",
  0x22: "Av Pág",
  0x23: "Fin",
  0x24: "Inicio",
  0x25: "←",
  0x26: "↑",
  0x27: "→",
  0x28: "↓",
  0x2c: "Impr Pant",
  0x2d: "Insert",
  0x2e: "Supr",
  0x5b: "Win",
  0x5c: "Win Der",
  0x5d: "Menú",
  0x6a: "Num *",
  0x6b: "Num +",
  0x6d: "Num -",
  0x6e: "Num .",
  0x6f: "Num /",
  0x90: "Bloq Num",
  0x91: "Bloq Despl",
  0xa0: "Shift Izq",
  0xa1: "Shift Der",
  0xa2: "Ctrl Izq",
  0xa3: "Ctrl Der",
  0xa4: "Alt Izq",
  0xa5: "Alt Gr",
};

/** Nombres de teclas OEM (Ñ, ´, ç...) según la distribución de teclado, provistos por el backend. */
let layoutKeyNames: Record<string, string> = {};

export function setLayoutKeyNames(names: Record<string, string>) {
  layoutKeyNames = names;
}

export const MOUSE_BUTTON_LABELS: Record<MouseButton, string> = {
  left: "Clic izquierdo",
  right: "Clic derecho",
  middle: "Clic central",
  x1: "Botón lateral 1",
  x2: "Botón lateral 2",
};

export const MOUSE_BUTTON_SHORT: Record<MouseButton, string> = {
  left: "Izq",
  right: "Der",
  middle: "Medio",
  x1: "Mouse 4",
  x2: "Mouse 5",
};

export function keyName(vk: number): string {
  if (VK_NAMES[vk]) return VK_NAMES[vk];
  if (layoutKeyNames[vk]) return layoutKeyNames[vk];
  if (vk >= 0x30 && vk <= 0x39) return String.fromCharCode(vk);
  if (vk >= 0x41 && vk <= 0x5a) return String.fromCharCode(vk);
  if (vk >= 0x60 && vk <= 0x69) return `Num ${vk - 0x60}`;
  if (vk >= 0x70 && vk <= 0x87) return `F${vk - 0x6f}`;
  return `VK 0x${vk.toString(16).toUpperCase().padStart(2, "0")}`;
}

export function inputCodeName(code: InputCode): string {
  return code.type === "key" ? keyName(code.vk) : MOUSE_BUTTON_SHORT[code.button];
}

export function hotkeyParts(hotkey: Hotkey): string[] {
  const parts: string[] = [];
  if (hotkey.ctrl) parts.push("Ctrl");
  if (hotkey.shift) parts.push("Shift");
  if (hotkey.alt) parts.push("Alt");
  parts.push(inputCodeName(hotkey.code));
  return parts;
}

export function formatHotkey(hotkey: Hotkey | null | undefined): string {
  return hotkey ? hotkeyParts(hotkey).join(" + ") : "Sin atajo";
}

export function sameHotkey(a: Hotkey | null | undefined, b: Hotkey | null | undefined): boolean {
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function targetName(target: FireTarget): string {
  return target.type === "mouse" ? MOUSE_BUTTON_LABELS[target.button] : `Tecla ${keyName(target.vk)}`;
}

export function stopName(stop: StopCondition): string {
  switch (stop.type) {
    case "never":
      return "Sin límite";
    case "afterClicks":
      return `${formatNumber(stop.count)} clics`;
    case "afterSeconds":
      return `${stop.seconds} s`;
  }
}

/** Cadencia legible: "20 CPS" para clics rápidos, "cada 2 s" para intervalos largos. */
export function formatRate(cps: number): string {
  if (cps >= 1) return `${formatCps(cps)} CPS`;
  const ms = 1000 / cps;
  if (ms >= 60000) return `cada ${Math.round(ms / 60000)} min`;
  if (ms >= 1000) return `cada ${Math.round(ms / 1000)} s`;
  return `cada ${Math.round(ms)} ms`;
}

export function configSummary(config: ClickerConfig): string[] {
  return [
    formatRate(config.cps),
    targetName(config.target),
    config.mode === "hold" ? "Mantener" : "Alternar",
    stopName(config.stop),
  ];
}

export function actionName(action: MacroAction): string {
  switch (action.type) {
    case "keyDown":
      return `${keyName(action.vk)} ↓`;
    case "keyUp":
      return `${keyName(action.vk)} ↑`;
    case "mouseDown":
      return `${MOUSE_BUTTON_SHORT[action.button]} ↓`;
    case "mouseUp":
      return `${MOUSE_BUTTON_SHORT[action.button]} ↑`;
    case "mouseMove":
      return `Mover a ${action.x}, ${action.y}`;
    case "wheel":
      return `Rueda ${action.delta > 0 ? "arriba" : "abajo"}`;
    case "wait":
      return "Pausa";
  }
}

export const STOP_REASON_TEXT: Record<StopReason, string> = {
  manual: "Detenido",
  completed: "Completado",
  clickLimit: "Límite de clics alcanzado",
  timeLimit: "Tiempo cumplido",
  failsafe: "Failsafe: cursor en la esquina",
  panic: "Parada de emergencia",
};

const numberFmt = new Intl.NumberFormat("es-ES");

export function formatNumber(value: number): string {
  return numberFmt.format(Math.round(value));
}

export function formatCps(cps: number): string {
  // CPS fraccionarios (intervalos largos): decimales sin ceros sobrantes.
  if (cps > 0 && cps < 1) return cps.toFixed(3).replace(/\.?0+$/, "");
  return cps < 10 && !Number.isInteger(cps) ? cps.toFixed(1) : formatNumber(cps);
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const tenths = Math.floor((ms % 1000) / 100);
  return minutes > 0 ? `${minutes}:${seconds.toString().padStart(2, "0")}` : `${seconds}.${tenths}s`;
}

export function macroDurationMs(events: { delayMs: number }[], speed = 1): number {
  return events.reduce((sum, e) => sum + e.delayMs, 0) / Math.max(speed, 0.1);
}

/** Tono de color estable para un juego (0–359), derivado de su nombre. Sin juego: el verde de la app. */
export function gameHue(game: string): number {
  const name = game.trim().toLowerCase();
  if (!name) return 148;
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return hash % 360;
}
