import { useEffect, type ComponentType } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { Download, Gamepad2, Layers, MousePointerClick, OctagonX, Settings, Trophy } from "lucide-react";
import { api } from "./lib/api";
import { formatNumber } from "./lib/format";
import { useApp, type Page } from "./store/useApp";
import { UPDATE_CHECK_INTERVAL_MS, useUpdater } from "./store/useUpdater";
import { Toasts } from "./components/Toasts";
import { Kbd } from "./components/ui";
import { ClickerPage } from "./pages/ClickerPage";
import { MacrosPage } from "./pages/MacrosPage";
import { ProfilesPage } from "./pages/ProfilesPage";
import { CpsTestPage } from "./pages/CpsTestPage";
import { SettingsPage } from "./pages/SettingsPage";

interface PageDef {
  id: Page;
  label: string;
  title: string;
  subtitle: string;
  icon: ComponentType<{ size?: number }>;
  component: ComponentType;
}

const PAGES: PageDef[] = [
  {
    id: "clicker",
    label: "Autoclicker",
    title: "Autoclicker",
    subtitle: "Motor de precisión hasta 1000 CPS con ritmo humanizado",
    icon: MousePointerClick,
    component: ClickerPage,
  },
  {
    id: "macros",
    label: "Macros",
    title: "Macros",
    subtitle: "Graba y reproduce combos de teclado y ratón",
    icon: Layers,
    component: MacrosPage,
  },
  {
    id: "profiles",
    label: "Perfiles",
    title: "Perfiles de juego",
    subtitle: "Configuraciones listas para cada juego",
    icon: Gamepad2,
    component: ProfilesPage,
  },
  {
    id: "cps",
    label: "Test de CPS",
    title: "Test de CPS",
    subtitle: "Mide tu velocidad de clic y compite contra tus marcas",
    icon: Trophy,
    component: CpsTestPage,
  },
  {
    id: "settings",
    label: "Ajustes",
    title: "Ajustes",
    subtitle: "Atajos globales, seguridad y estadísticas",
    icon: Settings,
    component: SettingsPage,
  },
];

export function App() {
  const ready = useApp((s) => s.ready);
  const loadError = useApp((s) => s.loadError);
  const init = useApp((s) => s.init);

  useEffect(() => {
    void init();
  }, [init]);

  if (loadError) {
    return (
      <div className="splash">
        <div>
          <div className="brand-mark" style={{ margin: "0 auto 12px" }}>
            V
          </div>
          <strong style={{ color: "var(--text)" }}>No se pudo conectar con el motor</strong>
          <p>{loadError}</p>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="splash">
        <div className="brand-mark">V</div>
      </div>
    );
  }

  return <Shell />;
}

function Shell() {
  const page = useApp((s) => s.page);
  const current = PAGES.find((p) => p.id === page) ?? PAGES[0];
  const Current = current.component;
  const checkForUpdate = useUpdater((s) => s.check);

  // Busca actualizaciones al abrir y cada pocas horas (no en desarrollo).
  useEffect(() => {
    if (import.meta.env.DEV) return;
    void checkForUpdate(true);
    const timer = setInterval(() => void checkForUpdate(true), UPDATE_CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [checkForUpdate]);

  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        <header className="topbar">
          <div>
            <h1>{current.title}</h1>
            <div className="subtitle">{current.subtitle}</div>
          </div>
          <StatusPills />
        </header>
        <div className="content" key={current.id}>
          <Current />
        </div>
      </main>
      <Toasts />
    </div>
  );
}

function Sidebar() {
  const page = useApp((s) => s.page);
  const setPage = useApp((s) => s.setPage);
  const status = useApp((s) => s.status);
  const lifetime = useApp((s) => s.stats.lifetimeClicks);
  const version = useUpdater((s) => s.currentVersion);

  useEffect(() => {
    if (!version) void getVersion().then((v) => useUpdater.setState({ currentVersion: v }));
  }, [version]);

  const badge = (id: Page) => {
    if (id === "clicker" && status.clickerRunning) return <span className="nav-badge" />;
    if (id === "macros" && status.recording) return <span className="nav-badge rec" />;
    if (id === "macros" && status.playingMacroId) return <span className="nav-badge" />;
    return null;
  };

  return (
    <nav className="sidebar" aria-label="Navegación principal">
      <div className="brand">
        <div className="brand-mark">V</div>
        <div>
          <div className="brand-name">Viper</div>
          <div className="brand-sub">Game automation suite</div>
        </div>
      </div>
      {PAGES.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          className={`nav-item ${page === id ? "active" : ""}`}
          aria-current={page === id ? "page" : undefined}
          onClick={() => setPage(id)}
        >
          <Icon size={18} />
          {label}
          {badge(id)}
        </button>
      ))}
      <UpdateNotice />
      <div className="sidebar-footer">
        <strong>{formatNumber(lifetime)}</strong>
        clics automatizados
        {version && <div className="sidebar-version">Viper v{version}</div>}
      </div>
    </nav>
  );
}

/** Aviso en la barra lateral cuando hay una versión nueva. */
function UpdateNotice() {
  const status = useUpdater((s) => s.status);
  const update = useUpdater((s) => s.update);
  const progress = useUpdater((s) => s.progress);
  const install = useUpdater((s) => s.install);

  if (status === "downloading") {
    return (
      <div className="update-notice">
        <Download size={16} />
        <span>Actualizando{progress !== null ? ` · ${Math.round(progress * 100)} %` : "…"}</span>
      </div>
    );
  }
  if (status !== "available" || !update) return null;
  return (
    <button className="update-notice" onClick={() => void install()} title="Descarga, instala y reinicia Viper">
      <Download size={16} />
      <span>
        Actualizar a <strong>v{update.version}</strong>
      </span>
    </button>
  );
}

function StatusPills() {
  const status = useApp((s) => s.status);
  const macros = useApp((s) => s.macros);
  const panicHotkey = useApp((s) => s.settings?.panicHotkey);
  const run = useApp((s) => s.run);
  const busy = status.clickerRunning || status.recording || !!status.playingMacroId;
  const playing = macros.find((m) => m.id === status.playingMacroId);

  return (
    <div className="topbar-status">
      {status.recording && (
        <span className="pill rec">
          <span className="dot" /> Grabando · {formatNumber(status.recordedEvents)}
        </span>
      )}
      {playing && (
        <span className="pill play">
          <span className="dot" /> {playing.name}
        </span>
      )}
      <span className={`pill ${status.clickerRunning ? "on" : ""}`}>
        <span className="dot" /> {status.clickerRunning ? "Clicker activo" : "Clicker en espera"}
      </span>
      <button
        className="btn sm"
        disabled={!busy}
        onClick={() => run(api.stopAll)}
        title="Detiene autoclicker, macros y grabación"
        style={busy ? { borderColor: "var(--danger)", color: "var(--danger)" } : undefined}
      >
        <OctagonX size={14} /> Parar todo {panicHotkey && <Kbd hotkey={panicHotkey} />}
      </button>
    </div>
  );
}
