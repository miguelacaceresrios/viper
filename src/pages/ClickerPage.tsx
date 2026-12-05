import { useMemo, useState } from "react";
import {
  Crosshair,
  Gauge as GaugeIcon,
  Keyboard,
  LocateFixed,
  MousePointerClick,
  Play,
  Save,
  Shuffle,
  Square,
  Timer,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import { formatCps, formatDuration, formatNumber, keyName, MOUSE_BUTTON_SHORT } from "../lib/format";
import {
  baseJitterToRange,
  bestUnit,
  cpsFromInterval,
  cpsToSlider,
  intervalMsFromCps,
  intervalValue,
  rangeToBaseJitter,
  sliderToCps,
  UNIT_LABEL,
  UNIT_MS,
  type IntervalUnit,
} from "../lib/scale";
import type { ClickerConfig, MouseButton, StopCondition } from "../lib/types";
import { useApp } from "../store/useApp";
import { Countdown } from "../components/Countdown";
import { HotkeyInput } from "../components/HotkeyInput";
import { useCountdown, useInputCapture } from "../components/hooks";
import { Card, Field, Kbd, Modal, NumberInput, Segmented, Slider, Toggle } from "../components/ui";

const CPS_PRESETS = [5, 10, 15, 20, 50, 100, 250, 500, 1000];
const INTERVAL_PRESETS: { label: string; ms: number }[] = [
  { label: "100 ms", ms: 100 },
  { label: "250 ms", ms: 250 },
  { label: "500 ms", ms: 500 },
  { label: "1 s", ms: 1000 },
  { label: "2 s", ms: 2000 },
  { label: "5 s", ms: 5000 },
  { label: "30 s", ms: 30000 },
  { label: "1 min", ms: 60000 },
];
const UNIT_MIN: Record<IntervalUnit, number> = { ms: 1, s: 0.1, min: 0.1 };
const UNIT_MAX: Record<IntervalUnit, number> = { ms: 600000, s: 3600, min: 80 };
const UNIT_STEP: Record<IntervalUnit, number> = { ms: 10, s: 0.5, min: 0.5 };
const MOUSE_BUTTONS: MouseButton[] = ["left", "right", "middle", "x1", "x2"];

export function ClickerPage() {
  const settings = useApp((s) => s.settings)!;
  const status = useApp((s) => s.status);
  const run = useApp((s) => s.run);
  const patch = useApp((s) => s.patchClicker);
  const countdown = useCountdown();
  const positionCountdown = useCountdown();
  const [saveOpen, setSaveOpen] = useState(false);

  const config = settings.clicker;
  const running = status.clickerRunning;

  const start = () => countdown.start(settings.startDelaySecs, () => void run(api.startClicker));
  const stop = () => {
    countdown.cancel();
    void run(api.stopClicker);
  };

  const pickPosition = () =>
    positionCountdown.start(3, async () => {
      const point = await run(api.getCursorPosition);
      if (point) void patch({ position: { type: "fixed", ...point } });
    });

  return (
    <>
      <div className="grid-2">
        <div className="stack">
          <EnginePanel running={running} config={config} onStart={start} onStop={stop} />
          <ActiveProfile onSave={() => setSaveOpen(true)} />
        </div>

        <div className="settings-grid">
          <SpeedCard config={config} />
          <ActionCard config={config} />
          <ActivationCard config={config} />
          <Card
            title="Humanización"
            icon={<Shuffle size={17} />}
            hint="Variación aleatoria del intervalo para un ritmo menos robótico."
          >
            <Field label="Variación" value={`±${Math.round(config.jitter * 100)}%`}>
              <Slider
                label="Variación"
                value={Math.round(config.jitter * 100)}
                min={0}
                max={95}
                onChange={(v) => void patch({ jitter: v / 100 }, { debounce: true })}
              />
              {config.jitter > 0 &&
                (() => {
                  const { minMs, maxMs } = baseJitterToRange(config.cps, config.jitter);
                  return (
                    <span className="muted mono" style={{ fontSize: 12 }}>
                      → cada clic entre {fmtMs(minMs)} y {fmtMs(maxMs)}
                    </span>
                  );
                })()}
            </Field>
            <Field label="Pulsación sostenida" value={`${config.holdMs} ms`}>
              <Slider
                label="Pulsación sostenida"
                value={config.holdMs}
                min={0}
                max={200}
                onChange={(v) => void patch({ holdMs: v }, { debounce: true })}
              />
            </Field>
          </Card>

          <Card title="Posición" icon={<LocateFixed size={17} />}>
            <Segmented
              value={config.position.type}
              options={[
                { value: "cursor", label: "Seguir cursor" },
                { value: "fixed", label: "Punto fijo" },
              ]}
              onChange={(type) => (type === "cursor" ? void patch({ position: { type: "cursor" } }) : pickPosition())}
            />
            {config.position.type === "fixed" && (
              <div className="row" style={{ marginTop: 12 }}>
                <span className="mono">
                  X {config.position.x} · Y {config.position.y}
                </span>
                <button className="btn sm" style={{ marginLeft: "auto" }} onClick={pickPosition}>
                  <Crosshair size={14} /> Elegir de nuevo
                </button>
              </div>
            )}
          </Card>

          <StopCard stop={config.stop} />
        </div>
      </div>

      <Countdown
        remaining={countdown.remaining}
        message="Cambia a la ventana del juego. El autoclicker empezará enseguida."
        onCancel={countdown.cancel}
      />
      <Countdown
        remaining={positionCountdown.remaining}
        message="Coloca el cursor sobre el punto donde quieres hacer clic."
        onCancel={positionCountdown.cancel}
      />
      {saveOpen && <SaveProfileModal config={config} onClose={() => setSaveOpen(false)} />}
    </>
  );
}

function EnginePanel({
  running,
  config,
  onStart,
  onStop,
}: {
  running: boolean;
  config: ClickerConfig;
  onStart: () => void;
  onStop: () => void;
}) {
  const telemetry = useApp((s) => s.telemetry);
  const cps = running ? telemetry.cps : 0;
  const ratio = Math.min(cps / Math.max(config.cps, 0.1), 1.2) / 1.2;

  return (
    <Card className={`engine ${running ? "running" : ""}`}>
      <div className="gauge">
        <GaugeRing ratio={ratio} running={running} />
        <div className="gauge-center">
          <div className={`gauge-value ${running ? "" : "idle"}`}>{formatCps(running ? cps : config.cps)}</div>
          <div className="gauge-unit">{running ? "CPS REAL" : "CPS OBJETIVO"}</div>
          <div className="gauge-target">{running ? `objetivo ${formatCps(config.cps)}` : "listo para iniciar"}</div>
        </div>
      </div>

      <div className="metrics">
        <Metric label="Clics" value={formatNumber(telemetry.clicks)} />
        <Metric label="Tiempo" value={formatDuration(telemetry.elapsedMs)} />
        <Metric
          label="Precisión"
          value={
            running && telemetry.elapsedMs > 1200 ? `${Math.min(100, Math.round((cps / config.cps) * 100))}%` : "—"
          }
        />
      </div>

      {running ? (
        <button className="btn danger lg block" onClick={onStop}>
          <Square size={18} fill="currentColor" /> Detener
        </button>
      ) : (
        <button className="btn primary lg block" onClick={onStart}>
          <Play size={18} fill="currentColor" /> Iniciar
        </button>
      )}
      <div className="engine-hint">
        <Kbd hotkey={config.hotkey} />
        <span>{config.mode === "hold" ? "mantén pulsado para disparar" : "para iniciar o detener"}</span>
      </div>
    </Card>
  );
}

/** Posición del objetivo en el arco: la escala llega a 1.2× el objetivo. */
const TARGET_RATIO = 1 / 1.2;

function GaugeRing({ ratio, running }: { ratio: number; running: boolean }) {
  const radius = 100;
  const circumference = 2 * Math.PI * radius;
  const arc = circumference * 0.75;
  // El SVG está girado 135°: el ángulo 0 es el inicio del arco.
  const angle = 2 * Math.PI * 0.75 * TARGET_RATIO;
  const marker = { x: 115 + radius * Math.cos(angle), y: 115 + radius * Math.sin(angle) };
  return (
    <svg viewBox="0 0 230 230" aria-hidden="true">
      <circle
        cx="115"
        cy="115"
        r={radius}
        fill="none"
        stroke="var(--surface-3)"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${arc} ${circumference}`}
      />
      <circle
        cx="115"
        cy="115"
        r={radius}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${arc * ratio} ${circumference}`}
        opacity={ratio > 0.01 ? 1 : 0}
        style={{
          transition: "stroke-dasharray 0.15s linear, opacity 0.2s",
          filter: running ? "drop-shadow(0 0 6px rgba(43,220,122,0.6))" : undefined,
        }}
      />
      {!running && (
        // En reposo, un trazo tenue muestra hasta dónde llegará la aguja.
        <circle
          cx="115"
          cy="115"
          r={radius}
          fill="none"
          stroke="var(--accent)"
          strokeOpacity="0.18"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${arc * TARGET_RATIO} ${circumference}`}
        />
      )}
      <circle cx={marker.x} cy={marker.y} r="6" fill="var(--bg)" stroke="var(--accent)" strokeWidth="3" />
    </svg>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <div className="metric-value">{value}</div>
      <div className="metric-label">{label}</div>
    </div>
  );
}

function ActiveProfile({ onSave }: { onSave: () => void }) {
  const settings = useApp((s) => s.settings)!;
  const profiles = useApp((s) => s.profiles);
  const setPage = useApp((s) => s.setPage);
  const profile = profiles.find((p) => p.id === settings.activeProfileId);
  const modified = profile && JSON.stringify(profile.config) !== JSON.stringify(settings.clicker);

  return (
    <Card title="Perfil" icon={<GaugeIcon size={17} />}>
      {profile ? (
        <div style={{ marginBottom: 12 }}>
          <div className="profile-game">{profile.game || "General"}</div>
          <div className="profile-name">
            {profile.name}{" "}
            {modified && (
              <span className="muted" style={{ fontSize: 12 }}>
                · modificado
              </span>
            )}
          </div>
        </div>
      ) : (
        <p className="muted" style={{ marginTop: 0 }}>
          Configuración personalizada sin perfil.
        </p>
      )}
      <div className="row">
        <button className="btn sm" onClick={onSave}>
          <Save size={14} /> Guardar como perfil
        </button>
        <button className="btn ghost sm" onClick={() => setPage("profiles")}>
          Ver perfiles
        </button>
      </div>
    </Card>
  );
}

const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)} s` : `${Math.round(ms)} ms`);

function SpeedCard({ config }: { config: ClickerConfig }) {
  const patch = useApp((s) => s.patchClicker);
  const [mode, setMode] = useState<"cps" | "interval">(config.cps < 1 ? "interval" : "cps");
  const [unit, setUnit] = useState<IntervalUnit>(bestUnit(intervalMsFromCps(config.cps)));
  const [randomMode, setRandomMode] = useState(config.jitter > 0);

  const intervalMs = intervalMsFromCps(config.cps);
  const { minMs, maxMs } = baseJitterToRange(config.cps, config.jitter);
  const pressMs = config.holdMs * (config.doubleClick ? 2 : 1) + (config.doubleClick ? 25 : 0);
  const effectiveCap = pressMs > 0 ? 1000 / pressMs : Infinity;

  return (
    <Card title="Velocidad" icon={<Zap size={17} />}>
      <div style={{ marginBottom: 12 }}>
        <Segmented
          accent
          value={mode}
          options={[
            { value: "cps", label: "CPS", title: "Clics por segundo" },
            { value: "interval", label: "Intervalo", title: "Tiempo entre clics" },
          ]}
          onChange={setMode}
        />
      </div>

      {mode === "cps" ? (
        <>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <NumberInput
              value={config.cps}
              min={0.1}
              max={1000}
              step={0.5}
              suffix="CPS"
              onChange={(cps) => void patch({ cps }, { debounce: true })}
            />
            <span className="muted mono" style={{ whiteSpace: "nowrap", fontSize: 12 }}>
              cada {intervalMs >= 10 ? Math.round(intervalMs) : intervalMs.toFixed(1)} ms
            </span>
          </div>
          <div style={{ margin: "12px 0" }}>
            <Slider
              label="Clics por segundo"
              value={cpsToSlider(config.cps)}
              min={0}
              max={1000}
              onChange={(v) => void patch({ cps: sliderToCps(v) }, { debounce: true })}
            />
          </div>
          <div className="chips">
            {CPS_PRESETS.map((cps) => (
              <button
                key={cps}
                className={`chip ${config.cps === cps ? "active" : ""}`}
                onClick={() => void patch({ cps })}
              >
                {cps}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div
            className="row"
            style={{ flexWrap: "nowrap", justifyContent: "space-between", gap: 10, marginBottom: 10 }}
          >
            <div style={{ width: 190, flex: "none" }}>
              <Segmented
                value={randomMode ? "aleatorio" : "fijo"}
                options={[
                  { value: "fijo", label: "Fijo" },
                  { value: "aleatorio", label: "Aleatorio", title: "Intervalo aleatorio entre dos valores" },
                ]}
                onChange={(m) => {
                  const on = m === "aleatorio";
                  setRandomMode(on);
                  void patch({ jitter: on ? (config.jitter > 0 ? config.jitter : 0.2) : 0 });
                }}
              />
            </div>
            <div style={{ width: 168, flex: "none" }}>
              <Segmented
                value={unit}
                options={(["ms", "s", "min"] as IntervalUnit[]).map((u) => ({ value: u, label: UNIT_LABEL[u] }))}
                onChange={setUnit}
              />
            </div>
          </div>

          {randomMode ? (
            <>
              <div className="row" style={{ flexWrap: "nowrap", alignItems: "center", gap: 8 }}>
                <NumberInput
                  value={intervalValue(minMs, unit)}
                  min={UNIT_MIN[unit]}
                  max={UNIT_MAX[unit]}
                  step={UNIT_STEP[unit]}
                  onChange={(v) =>
                    void patch(rangeToBaseJitter(Math.min(v * UNIT_MS[unit], maxMs), maxMs), { debounce: true })
                  }
                />
                <span className="muted" style={{ fontSize: 12 }}>
                  a
                </span>
                <NumberInput
                  value={intervalValue(maxMs, unit)}
                  min={UNIT_MIN[unit]}
                  max={UNIT_MAX[unit]}
                  step={UNIT_STEP[unit]}
                  onChange={(v) =>
                    void patch(rangeToBaseJitter(minMs, Math.max(v * UNIT_MS[unit], minMs)), { debounce: true })
                  }
                />
              </div>
              <p className="muted mono" style={{ margin: "10px 0 0", fontSize: 12 }}>
                cada clic entre {fmtMs(minMs)} y {fmtMs(maxMs)} · media {formatCps(config.cps)} CPS
              </p>
            </>
          ) : (
            <>
              <NumberInput
                value={intervalValue(intervalMs, unit)}
                min={UNIT_MIN[unit]}
                max={UNIT_MAX[unit]}
                step={UNIT_STEP[unit]}
                onChange={(v) => void patch({ cps: cpsFromInterval(v, unit) }, { debounce: true })}
              />
              <p className="muted mono" style={{ margin: "10px 0 0", fontSize: 12 }}>
                un clic cada {fmtMs(intervalMs)} = {formatCps(config.cps)} CPS
              </p>
              <div className="chips" style={{ marginTop: 12 }}>
                {INTERVAL_PRESETS.map((p) => (
                  <button
                    key={p.ms}
                    className={`chip ${Math.abs(intervalMs - p.ms) < 0.5 ? "active" : ""}`}
                    onClick={() => void patch({ cps: cpsFromInterval(p.ms, "ms") })}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {config.cps > effectiveCap && (
        <div className="warning" style={{ marginTop: 12 }}>
          <TriangleAlert size={15} />
          La pulsación sostenida limita la velocidad real a ~{formatCps(effectiveCap)} CPS.
        </div>
      )}
    </Card>
  );
}

function ActionCard({ config }: { config: ClickerConfig }) {
  const patch = useApp((s) => s.patchClicker);
  const { capturing, capture, cancel } = useInputCapture();
  const target = config.target;

  const captureKey = async () => {
    const hotkey = await capture();
    if (!hotkey) return;
    void patch({
      target:
        hotkey.code.type === "key"
          ? { type: "key", vk: hotkey.code.vk }
          : { type: "mouse", button: hotkey.code.button },
    });
  };

  return (
    <Card title="Acción" icon={<MousePointerClick size={17} />}>
      <Segmented
        accent
        value={target.type}
        options={[
          {
            value: "mouse",
            label: (
              <>
                <MousePointerClick size={14} /> Ratón
              </>
            ),
          },
          {
            value: "key",
            label: (
              <>
                <Keyboard size={14} /> Teclado
              </>
            ),
          },
        ]}
        onChange={(type) =>
          void patch({ target: type === "mouse" ? { type: "mouse", button: "left" } : { type: "key", vk: 0x45 } })
        }
      />

      <div className="field" style={{ marginTop: 14 }}>
        {target.type === "mouse" ? (
          <>
            <span className="label">Botón</span>
            <Segmented
              value={target.button}
              options={MOUSE_BUTTONS.map((button) => ({ value: button, label: MOUSE_BUTTON_SHORT[button] }))}
              onChange={(button) => void patch({ target: { type: "mouse", button } })}
            />
          </>
        ) : (
          <>
            <span className="label">Tecla</span>
            <div className={`hotkey-input ${capturing ? "capturing" : ""}`}>
              <div className="hotkey-value">
                {capturing ? (
                  <span className="capture-hint">Pulsa la tecla a repetir…</span>
                ) : (
                  <span className="kbd">
                    <span>{keyName(target.vk)}</span>
                  </span>
                )}
              </div>
              <button className="btn sm" onClick={capturing ? cancel : captureKey}>
                {capturing ? "Cancelar" : "Cambiar"}
              </button>
            </div>
          </>
        )}
      </div>

      <Toggle
        checked={config.doubleClick}
        onChange={(doubleClick) => void patch({ doubleClick })}
        title={target.type === "mouse" ? "Doble clic" : "Doble pulsación"}
        description="Dos pulsaciones por ciclo"
      />
    </Card>
  );
}

function ActivationCard({ config }: { config: ClickerConfig }) {
  const patch = useApp((s) => s.patchClicker);
  return (
    <Card title="Activación" icon={<Keyboard size={17} />}>
      <Field label="Modo">
        <Segmented
          accent
          value={config.mode}
          options={[
            { value: "toggle", label: "Alternar", title: "Pulsa para iniciar y otra vez para detener" },
            { value: "hold", label: "Mantener", title: "Dispara solo mientras mantienes el atajo" },
          ]}
          onChange={(mode) => void patch({ mode })}
        />
      </Field>
      <Field label="Atajo global">
        <HotkeyInput value={config.hotkey} onChange={(hotkey) => hotkey && void patch({ hotkey })} />
      </Field>
      <p className="muted" style={{ margin: "10px 0 0", fontSize: 12.5 }}>
        Admite botones laterales del ratón y combinaciones con Ctrl, Shift o Alt.
      </p>
    </Card>
  );
}

function StopCard({ stop }: { stop: StopCondition }) {
  const patch = useApp((s) => s.patchClicker);
  return (
    <Card title="Detener automáticamente" icon={<Timer size={17} />}>
      <Segmented
        value={stop.type}
        options={[
          { value: "never", label: "Nunca" },
          { value: "afterClicks", label: "Tras clics" },
          { value: "afterSeconds", label: "Tras tiempo" },
        ]}
        onChange={(type) =>
          void patch({
            stop: type === "never" ? { type } : type === "afterClicks" ? { type, count: 100 } : { type, seconds: 60 },
          })
        }
      />
      {stop.type === "afterClicks" && (
        <div style={{ marginTop: 12 }}>
          <NumberInput
            value={stop.count}
            min={1}
            suffix="clics"
            onChange={(count) =>
              void patch({ stop: { type: "afterClicks", count: Math.round(count) } }, { debounce: true })
            }
          />
        </div>
      )}
      {stop.type === "afterSeconds" && (
        <div style={{ marginTop: 12 }}>
          <NumberInput
            value={stop.seconds}
            min={1}
            suffix="seg"
            onChange={(seconds) => void patch({ stop: { type: "afterSeconds", seconds } }, { debounce: true })}
          />
        </div>
      )}
    </Card>
  );
}

function SaveProfileModal({ config, onClose }: { config: ClickerConfig; onClose: () => void }) {
  const settings = useApp((s) => s.settings)!;
  const profiles = useApp((s) => s.profiles);
  const run = useApp((s) => s.run);
  const setProfiles = useApp((s) => s.setProfiles);
  const saveSettings = useApp((s) => s.saveSettings);
  const active = useMemo(() => profiles.find((p) => p.id === settings.activeProfileId), [profiles, settings]);
  const [name, setName] = useState(active?.name ?? "");
  const [game, setGame] = useState(active?.game ?? "");

  const save = async (overwrite: boolean) => {
    const list = await run(
      () =>
        api.saveProfile({
          id: overwrite && active ? active.id : "",
          name,
          game,
          matchProcess: overwrite && active ? active.matchProcess : "",
          notes: overwrite && active ? active.notes : "",
          config,
          updatedAt: 0,
        }),
      "Perfil guardado",
    );
    if (!list) return;
    setProfiles(list);
    const saved = overwrite && active ? active : list[list.length - 1];
    await saveSettings({ ...settings, activeProfileId: saved.id });
    onClose();
  };

  return (
    <Modal
      title="Guardar perfil"
      onClose={onClose}
      actions={
        <>
          {active && (
            <button className="btn" onClick={() => save(true)}>
              Sobrescribir «{active.name}»
            </button>
          )}
          <button className="btn primary" onClick={() => save(false)} disabled={!name.trim()}>
            Crear nuevo
          </button>
        </>
      }
    >
      <Field label="Nombre">
        <input className="input" value={name} autoFocus maxLength={60} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Juego">
        <input
          className="input"
          value={game}
          maxLength={60}
          placeholder="Minecraft, Roblox, osu!…"
          onChange={(e) => setGame(e.target.value)}
        />
      </Field>
    </Modal>
  );
}
