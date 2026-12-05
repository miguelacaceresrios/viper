import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { create } from "zustand";
import { api, errorMessage } from "../lib/api";

export type UpdateStatus = "idle" | "checking" | "upToDate" | "available" | "downloading" | "error";

interface UpdaterState {
  status: UpdateStatus;
  currentVersion: string;
  update: Update | null;
  /** Progreso de la descarga entre 0 y 1, o null si el servidor no indica el tamaño. */
  progress: number | null;
  error: string | null;
  /** Busca una versión nueva. En modo silencioso, un fallo no se muestra como error. */
  check: (silent?: boolean) => Promise<void>;
  install: () => Promise<void>;
}

export const useUpdater = create<UpdaterState>((set, get) => ({
  status: "idle",
  currentVersion: "",
  update: null,
  progress: null,
  error: null,

  check: async (silent = false) => {
    const { status } = get();
    if (status === "checking" || status === "downloading") return;
    set({ status: "checking", error: null });
    try {
      if (!get().currentVersion) set({ currentVersion: await getVersion() });
      const update = await check();
      set({ update, status: update ? "available" : "upToDate" });
    } catch (err) {
      // Sin internet o sin releases publicadas: en segundo plano no molesta al usuario.
      set({ status: silent ? "idle" : "error", error: errorMessage(err) });
    }
  },

  install: async () => {
    const { update } = get();
    if (!update) return;
    set({ status: "downloading", progress: null, error: null });
    try {
      // El instalador cierra Viper: primero se sueltan teclas y se paran los motores.
      await api.stopAll();
      let total = 0;
      let received = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? 0;
        if (event.event === "Progress") {
          received += event.data.chunkLength;
          set({ progress: total ? Math.min(received / total, 1) : null });
        }
      });
      await relaunch();
    } catch (err) {
      set({ status: "error", error: errorMessage(err) });
    }
  },
}));

/** Cada cuánto se vuelve a buscar una versión nueva con la app abierta. */
export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
