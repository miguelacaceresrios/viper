import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AutoSwitched,
  ClickerFinished,
  ClickerTelemetry,
  EngineStatus,
  Hotkey,
  Macro,
  MacroFinished,
  PlaybackProgress,
  Profile,
  Settings,
  Snapshot,
  Stats,
} from "./types";

/** Comandos IPC del backend (src-tauri/src/commands.rs). */
export const api = {
  getSnapshot: () => invoke<Snapshot>("get_snapshot"),
  updateSettings: (settings: Settings) => invoke<Settings>("update_settings", { settings }),

  startClicker: () => invoke<EngineStatus>("start_clicker"),
  stopClicker: () => invoke<EngineStatus>("stop_clicker"),
  stopAll: () => invoke<EngineStatus>("stop_all"),

  captureHotkey: () => invoke<Hotkey | null>("capture_hotkey"),
  cancelCapture: () => invoke<void>("cancel_capture"),
  getCursorPosition: () => invoke<{ x: number; y: number }>("get_cursor_position"),

  saveProfile: (profile: Profile) => invoke<Profile[]>("save_profile", { profile }),
  deleteProfile: (id: string) => invoke<Profile[]>("delete_profile", { id }),
  applyProfile: (id: string) => invoke<Settings>("apply_profile", { id }),
  importProfiles: (json: string) => invoke<Profile[]>("import_profiles", { json }),

  startRecording: () => invoke<EngineStatus>("start_recording"),
  stopRecording: () => invoke<Macro | null>("stop_recording"),
  saveMacro: (macroDef: Macro) => invoke<Macro[]>("save_macro", { macroDef }),
  deleteMacro: (id: string) => invoke<Macro[]>("delete_macro", { id }),
  importMacros: (json: string) => invoke<Macro[]>("import_macros", { json }),
  playMacro: (id: string) => invoke<EngineStatus>("play_macro", { id }),
  stopMacro: () => invoke<EngineStatus>("stop_macro"),

  submitCpsTest: (seconds: number, cps: number) => invoke<Stats>("submit_cps_test", { seconds, cps }),
  resetStats: () => invoke<Stats>("reset_stats"),
};

type Handler<T> = (payload: T) => void;

function on<T>(event: string, handler: Handler<T>): Promise<UnlistenFn> {
  return listen<T>(event, (e) => handler(e.payload));
}

/** Eventos emitidos por el backend (src-tauri/src/state.rs → `events`). */
export const backendEvents = {
  status: (h: Handler<EngineStatus>) => on("engine://status", h),
  telemetry: (h: Handler<ClickerTelemetry>) => on("clicker://telemetry", h),
  clickerFinished: (h: Handler<ClickerFinished>) => on("clicker://finished", h),
  macroProgress: (h: Handler<PlaybackProgress>) => on("macro://progress", h),
  macroFinished: (h: Handler<MacroFinished>) => on("macro://finished", h),
  macrosChanged: (h: Handler<Macro[]>) => on("data://macros", h),
  statsChanged: (h: Handler<Stats>) => on("data://stats", h),
  profileAutoSwitched: (h: Handler<AutoSwitched>) => on("profile://autoswitched", h),
};

export function errorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return "Error inesperado";
}
