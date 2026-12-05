import { useEffect } from "react";
import { BarChart3, Download, Keyboard, RefreshCw, ShieldAlert, SlidersHorizontal } from "lucide-react";
import { getVersion } from "@tauri-apps/api/app";
import { api } from "../lib/api";
import { formatNumber } from "../lib/format";
import { useApp } from "../store/useApp";
import { useUpdater } from "../store/useUpdater";
import { HotkeyInput } from "../components/HotkeyInput";
import { Card, ConfirmButton, Field, Kbd, Slider, Toggle } from "../components/ui";

export function SettingsPage() {
  const settings = useApp((s) => s.settings)!;
  const stats = useApp((s) => s.stats);
  const dataDir = useApp((s) => s.dataDir);
  const saveSettings = useApp((s) => s.saveSettings);
  const setStats = useApp((s) => s.setStats);
  const run = useApp((s) => s.run);

  const resetStats = async () => {
    const next = await run(api.resetStats, "Estadísticas reiniciadas");
    if (next) setStats(next);
  };

  return (
    <div className="settings-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))" }}>
      <Card
        title="Atajos globales"
        icon={<Keyboard size={17} />}
        hint="Funcionan aunque el juego esté en primer plano."
      >
        <Field label="Autoclicker">
          <div className="row">
            <Kbd hotkey={settings.clicker.hotkey} />
            <span className="muted" style={{ fontSize: 12.5 }}>
              se configura en la pestaña Autoclicker
            </span>
          </div>
        </Field>
        <Field label="Parada de emergencia">
          <HotkeyInput
            value={settings.panicHotkey}
            onChange={(panicHotkey) => panicHotkey && void saveSettings({ ...settings, panicHotkey })}
          />
        </Field>
        <Field label="Grabar macro">
          <HotkeyInput
            value={settings.recordHotkey}
            onChange={(recordHotkey) => recordHotkey && void saveSettings({ ...settings, recordHotkey })}
          />
        </Field>
      </Card>

      <Card title="Seguridad" icon={<ShieldAlert size={17} />}>
        <Toggle
          checked={settings.cornerFailsafe}
          onChange={(cornerFailsafe) => void saveSettings({ ...settings, cornerFailsafe })}
          title="Failsafe de esquina"
          description="Llevar el cursor a la esquina superior izquierda detiene todo al instante."
        />
        <div className="field" style={{ paddingTop: 10, borderTop: "1px solid var(--border)" }}>
          <div className="label-row">
            <span className="label">Cuenta atrás al iniciar</span>
            <span className="label-value">
              {settings.startDelaySecs === 0 ? "Sin espera" : `${settings.startDelaySecs} s`}
            </span>
          </div>
          <Slider
            label="Cuenta atrás al iniciar"
            value={settings.startDelaySecs}
            min={0}
            max={10}
            onChange={(startDelaySecs) => void saveSettings({ ...settings, startDelaySecs }, { debounce: true })}
          />
          <span className="muted" style={{ fontSize: 12.5 }}>
            Solo al pulsar Iniciar en la ventana; el atajo global arranca al momento.
          </span>
        </div>
      </Card>

      <Card title="Ventana" icon={<SlidersHorizontal size={17} />}>
        <Toggle
          checked={settings.autoSwitch}
          onChange={(autoSwitch) => void saveSettings({ ...settings, autoSwitch })}
          title="Cambio automático de perfil"
          description="Aplica el perfil cuyo .exe coincide con el juego en primer plano (no interrumpe una sesión activa)."
        />
        <Toggle
          checked={settings.alwaysOnTop}
          onChange={(alwaysOnTop) => void saveSettings({ ...settings, alwaysOnTop })}
          title="Siempre visible"
          description="Mantiene Viper por encima de otras ventanas (útil en modo ventana sin bordes)."
        />
        <p className="muted" style={{ fontSize: 12.5, margin: "10px 0 0" }}>
          Al cerrar la ventana, Viper se minimiza a la bandeja del sistema y sigue activo: el atajo F6 funciona y puedes
          volver a abrirlo desde el icono. Para salir del todo, usa «Salir» en el menú de la bandeja.
        </p>
        <Field label="Datos locales">
          <div className="path">{dataDir}</div>
        </Field>
      </Card>

      <Card
        title="Estadísticas"
        icon={<BarChart3 size={17} />}
        actions={
          <ConfirmButton className="btn ghost sm danger-text" onConfirm={resetStats} confirmLabel="¿Reiniciar?">
            Reiniciar
          </ConfirmButton>
        }
      >
        <div className="stat-grid">
          <div className="metric">
            <div className="metric-value">{formatNumber(stats.lifetimeClicks)}</div>
            <div className="metric-label">Clics totales</div>
          </div>
          <div className="metric">
            <div className="metric-value">{formatNumber(stats.sessions)}</div>
            <div className="metric-label">Sesiones</div>
          </div>
          <div className="metric">
            <div className="metric-value">{formatNumber(stats.macroRuns)}</div>
            <div className="metric-label">Macros</div>
          </div>
        </div>
      </Card>

      <UpdatesCard />

      <Card title="Juego limpio">
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Viper simula entrada de teclado y ratón a nivel de sistema. En juegos online competitivos o con anticheat, el
          uso de autoclickers y macros puede infringir los términos de servicio. Úsalo en juegos para un jugador, idle
          games, servidores propios o donde esté permitido.
        </p>
      </Card>
    </div>
  );
}

function UpdatesCard() {
  const { status, currentVersion, update, progress, error, check, install } = useUpdater();

  useEffect(() => {
    if (!currentVersion) void getVersion().then((v) => useUpdater.setState({ currentVersion: v }));
  }, [currentVersion]);

  const message: Record<typeof status, string> = {
    idle: "Viper busca versiones nuevas al abrirse y cada 6 horas.",
    checking: "Buscando…",
    upToDate: "Tienes la última versión.",
    available: `Hay una versión nueva: v${update?.version ?? ""}.`,
    downloading: `Descargando e instalando${progress !== null ? ` · ${Math.round(progress * 100)} %` : "…"}`,
    error: `No se pudo actualizar: ${error ?? "error desconocido"}`,
  };

  return (
    <Card
      title="Actualizaciones"
      icon={<RefreshCw size={17} />}
      actions={
        status === "available" ? (
          <button className="btn primary sm" onClick={() => void install()}>
            <Download size={14} /> Actualizar
          </button>
        ) : (
          <button
            className="btn ghost sm"
            disabled={status === "checking" || status === "downloading"}
            onClick={() => void check()}
          >
            Buscar ahora
          </button>
        )
      }
    >
      <Field label="Versión instalada">
        <div className="path">{currentVersion ? `v${currentVersion}` : "…"}</div>
      </Field>
      <p
        className="muted"
        style={{ fontSize: 12.5, margin: 0, color: status === "error" ? "var(--danger)" : undefined }}
      >
        {message[status]}
      </p>
      {status === "available" && update?.body && (
        <pre className="muted" style={{ fontSize: 12, whiteSpace: "pre-wrap", margin: "10px 0 0" }}>
          {update.body}
        </pre>
      )}
      {status === "available" && (
        <p className="muted" style={{ fontSize: 12, margin: "8px 0 0" }}>
          Al actualizar se detienen el autoclicker y las macros, y Viper se reinicia solo.
        </p>
      )}
    </Card>
  );
}
