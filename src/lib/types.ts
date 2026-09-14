// Espejo de los modelos de Rust (src-tauri/src/models.rs).

export type MouseButton = "left" | "right" | "middle" | "x1" | "x2";

export type InputCode = { type: "key"; vk: number } | { type: "mouse"; button: MouseButton };

export interface Hotkey {
  code: InputCode;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
}

export type ActivationMode = "toggle" | "hold";

export type FireTarget = { type: "mouse"; button: MouseButton } | { type: "key"; vk: number };

export type StopCondition =
  { type: "never" } | { type: "afterClicks"; count: number } | { type: "afterSeconds"; seconds: number };

export type ClickPosition = { type: "cursor" } | { type: "fixed"; x: number; y: number };

export interface ClickerConfig {
  cps: number;
  target: FireTarget;
  doubleClick: boolean;
  holdMs: number;
  jitter: number;
  position: ClickPosition;
  stop: StopCondition;
  mode: ActivationMode;
  hotkey: Hotkey;
}

export interface Profile {
  id: string;
  name: string;
  game: string;
  /** Fragmento del .exe que activa este perfil automáticamente. Vacío = manual. */
  matchProcess: string;
  notes: string;
  config: ClickerConfig;
  updatedAt: number;
}

export type MacroAction =
  | { type: "keyDown"; vk: number }
  | { type: "keyUp"; vk: number }
  | { type: "mouseDown"; button: MouseButton }
  | { type: "mouseUp"; button: MouseButton }
  | { type: "mouseMove"; x: number; y: number }
  | { type: "wheel"; delta: number }
  | { type: "wait" };

export interface MacroEvent {
  delayMs: number;
  action: MacroAction;
}

export interface Macro {
  id: string;
  name: string;
  events: MacroEvent[];
  repeat: number;
  speed: number;
  hotkey: Hotkey | null;
  createdAt: number;
}

export interface Settings {
  clicker: ClickerConfig;
  panicHotkey: Hotkey;
  recordHotkey: Hotkey;
  alwaysOnTop: boolean;
  autoSwitch: boolean;
  cornerFailsafe: boolean;
  recordMouseMoves: boolean;
  startDelaySecs: number;
  activeProfileId: string | null;
}

export interface Stats {
  lifetimeClicks: number;
  sessions: number;
  macroRuns: number;
  cpsTestBest: Record<string, number>;
}

export type StopReason = "manual" | "completed" | "clickLimit" | "timeLimit" | "failsafe" | "panic";

export interface EngineStatus {
  clickerRunning: boolean;
  recording: boolean;
  recordedEvents: number;
  playingMacroId: string | null;
}

export interface ClickerTelemetry {
  running: boolean;
  clicks: number;
  cps: number;
  elapsedMs: number;
}

export interface ClickerFinished {
  clicks: number;
  reason: StopReason;
  elapsedMs: number;
}

export interface PlaybackProgress {
  macroId: string;
  repetition: number;
  index: number;
  total: number;
}

export interface MacroFinished {
  macroId: string;
  repetitions: number;
  reason: StopReason;
}

export interface AutoSwitched {
  profileName: string;
  game: string;
  settings: Settings;
}

export interface Snapshot {
  settings: Settings;
  profiles: Profile[];
  macros: Macro[];
  stats: Stats;
  status: EngineStatus;
  dataDir: string;
  keyNames: Record<string, string>;
}
