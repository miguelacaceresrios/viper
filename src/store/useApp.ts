import { create } from "zustand";
import { api, backendEvents, errorMessage } from "../lib/api";
import { setLayoutKeyNames, STOP_REASON_TEXT } from "../lib/format";
import type {
  ClickerConfig,
  ClickerTelemetry,
  EngineStatus,
  Macro,
  PlaybackProgress,
  Profile,
  Settings,
  Stats,
} from "../lib/types";

export type Page = "clicker" | "macros" | "profiles" | "cps" | "settings";

export type ToastKind = "info" | "success" | "warn" | "error";

export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

interface AppState {
  ready: boolean;
  loadError: string | null;
  page: Page;
  settings: Settings | null;
  profiles: Profile[];
  macros: Macro[];
  stats: Stats;
  status: EngineStatus;
  telemetry: ClickerTelemetry;
  progress: PlaybackProgress | null;
  dataDir: string;
  toasts: Toast[];

  init: () => Promise<void>;
  setPage: (page: Page) => void;
  notify: (kind: ToastKind, text: string) => void;
  dismiss: (id: number) => void;

  saveSettings: (next: Settings, options?: { debounce?: boolean }) => Promise<boolean>;
  patchClicker: (patch: Partial<ClickerConfig>, options?: { debounce?: boolean }) => Promise<boolean>;

  setProfiles: (profiles: Profile[]) => void;
  setMacros: (macros: Macro[]) => void;
  setStats: (stats: Stats) => void;
  setStatus: (status: EngineStatus) => void;

  /** Ejecuta una acción del backend mostrando el error como aviso. */
  run: <T>(action: () => Promise<T>, success?: string) => Promise<T | undefined>;
}

const IDLE_STATUS: EngineStatus = { clickerRunning: false, recording: false, recordedEvents: 0, playingMacroId: null };
const IDLE_TELEMETRY: ClickerTelemetry = { running: false, clicks: 0, cps: 0, elapsedMs: 0 };
const EMPTY_STATS: Stats = { lifetimeClicks: 0, sessions: 0, macroRuns: 0, cpsTestBest: {} };
const SAVE_DEBOUNCE_MS = 250;

let initialized = false;
let toastSeq = 0;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saveVersion = 0;

export const useApp = create<AppState>()((set, get) => ({
  ready: false,
  loadError: null,
  page: "clicker",
  settings: null,
  profiles: [],
  macros: [],
  stats: EMPTY_STATS,
  status: IDLE_STATUS,
  telemetry: IDLE_TELEMETRY,
  progress: null,
  dataDir: "",
  toasts: [],

  init: async () => {
    if (initialized) return;
    initialized = true;
    try {
      const snapshot = await api.getSnapshot();
      setLayoutKeyNames(snapshot.keyNames);
      set({
        ready: true,
        settings: snapshot.settings,
        profiles: snapshot.profiles,
        macros: snapshot.macros,
        stats: snapshot.stats,
        status: snapshot.status,
        dataDir: snapshot.dataDir,
      });
    } catch (err) {
      initialized = false;
      set({ loadError: errorMessage(err) });
      return;
    }

    const { notify } = get();
    await Promise.all([
      backendEvents.status((status) => {
        const previous = get().status;
        if (previous.recording && !status.recording) notify("success", "Grabación finalizada");
        if (!status.playingMacroId) set({ progress: null });
        set({ status });
      }),
      backendEvents.telemetry((telemetry) => set({ telemetry })),
      backendEvents.clickerFinished(({ reason, clicks }) => {
        if (reason !== "manual") {
          notify(
            reason === "failsafe" || reason === "panic" ? "warn" : "info",
            `${STOP_REASON_TEXT[reason]} · ${clicks} clics`,
          );
        }
      }),
      backendEvents.macroProgress((progress) => set({ progress })),
      backendEvents.macroFinished(({ reason, macroId }) => {
        const name = get().macros.find((m) => m.id === macroId)?.name ?? "Macro";
        if (reason !== "manual") {
          notify(reason === "completed" ? "success" : "warn", `${name}: ${STOP_REASON_TEXT[reason]}`);
        }
        set({ progress: null });
      }),
      backendEvents.macrosChanged((macros) => set({ macros })),
      backendEvents.statsChanged((stats) => set({ stats })),
      backendEvents.profileAutoSwitched(({ profileName, game, settings }) => {
        set({ settings });
        notify("info", `Perfil «${profileName}» aplicado${game ? ` para ${game}` : ""}`);
      }),
    ]);
  },

  setPage: (page) => set({ page }),

  notify: (kind, text) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }));
    setTimeout(() => get().dismiss(id), kind === "error" ? 6000 : 3500);
  },

  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  saveSettings: (next, options) => {
    const version = ++saveVersion;
    const previous = get().settings;
    set({ settings: next });
    clearTimeout(saveTimer);

    const persist = async () => {
      try {
        const saved = await api.updateSettings(next);
        if (version === saveVersion) set({ settings: saved });
        return true;
      } catch (err) {
        get().notify("error", errorMessage(err));
        if (version === saveVersion) set({ settings: previous });
        return false;
      }
    };

    if (!options?.debounce) return persist();
    return new Promise((resolve) => {
      saveTimer = setTimeout(() => void persist().then(resolve), SAVE_DEBOUNCE_MS);
    });
  },

  patchClicker: (patch, options) => {
    const settings = get().settings;
    if (!settings) return Promise.resolve(false);
    return get().saveSettings({ ...settings, clicker: { ...settings.clicker, ...patch } }, options);
  },

  setProfiles: (profiles) => set({ profiles }),
  setMacros: (macros) => set({ macros }),
  setStats: (stats) => set({ stats }),
  setStatus: (status) => set({ status }),

  run: async (action, success) => {
    try {
      const result = await action();
      if (success) get().notify("success", success);
      return result;
    } catch (err) {
      get().notify("error", errorMessage(err));
      return undefined;
    }
  },
}));
