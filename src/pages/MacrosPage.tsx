import { useMemo, useState } from "react";
import { ClipboardPaste, Copy, Play, Plus, Repeat, Square, Trash, X } from "lucide-react";
import { api } from "../lib/api";
import { actionName, formatDuration, formatNumber, macroDurationMs } from "../lib/format";
import type { Macro, MacroEvent } from "../lib/types";
import { useApp } from "../store/useApp";
import { HotkeyInput } from "../components/HotkeyInput";
import { Card, ConfirmButton, Field, Kbd, Modal, NumberInput, Toggle } from "../components/ui";

const PAGE_SIZE = 300;

export function MacrosPage() {
  const macros = useApp((s) => s.macros);
  const [selectedId, setSelectedId] = useState<string | null>(macros[0]?.id ?? null);
  const [importOpen, setImportOpen] = useState(false);
  // Sin selección válida se muestra la última grabada (p. ej. la primera, grabada con el atajo).
  const selected = macros.find((m) => m.id === selectedId) ?? macros[macros.length - 1] ?? null;

  return (
    <div className="macro-layout">
      <div className="stack">
        <RecorderCard onRecorded={setSelectedId} />
        <div className="row">
          <span className="label">Biblioteca ({macros.length})</span>
          <button className="btn ghost sm" style={{ marginLeft: "auto" }} onClick={() => setImportOpen(true)}>
            <ClipboardPaste size={14} /> Importar
          </button>
        </div>
        <MacroList macros={macros} selectedId={selected?.id ?? null} onSelect={setSelectedId} />
      </div>

      {selected ? <MacroEditor key={selected.id} macro={selected} /> : <MacrosWelcome onRecorded={setSelectedId} />}

      {importOpen && <ImportMacrosModal onClose={() => setImportOpen(false)} />}
    </div>
  );
}

function MacrosWelcome({ onRecorded }: { onRecorded: (id: string) => void }) {
  const recording = useApp((s) => s.status.recording);
  const recordHotkey = useApp((s) => s.settings?.recordHotkey);
  const run = useApp((s) => s.run);

  const toggle = async () => {
    if (!recording) return run(api.startRecording);
    const macro = await run(api.stopRecording);
    if (macro) onRecorded(macro.id);
  };

  return (
    <div className="macros-welcome">
      <MacroIllustration />
      <h2>Graba tu primera macro</h2>
      <p className="muted">Viper repite exactamente lo que hagas con el teclado y el ratón, con los mismos tiempos.</p>
      <ol className="welcome-steps">
        <li>
          Pulsa <strong>Grabar</strong> o <Kbd hotkey={recordHotkey} /> desde el juego.
        </li>
        <li>Juega con normalidad: se guardan teclas, clics y esperas.</li>
        <li>Vuelve a pulsarlo para terminar y editar la secuencia.</li>
      </ol>
      <button className={`btn lg ${recording ? "danger" : "primary"}`} onClick={toggle}>
        <span className="rec-dot" />
        {recording ? "Terminar grabación" : "Grabar mi primera macro"}
      </button>
    </div>
  );
}

/** Ilustración: una línea de tiempo con teclas y un clic. */
function MacroIllustration() {
  const keys = [
    { x: 8, label: "W" },
    { x: 58, label: "A" },
    { x: 108, label: "1" },
  ];
  return (
    <svg className="welcome-art" viewBox="0 0 220 96" aria-hidden="true">
      <line x1="4" y1="78" x2="216" y2="78" stroke="var(--border-strong)" strokeWidth="2" strokeDasharray="4 5" />
      {keys.map(({ x, label }, i) => (
        <g key={label} style={{ animationDelay: `${i * 0.25}s` }} className="welcome-key">
          <rect x={x} y="22" width="40" height="40" rx="7" fill="var(--surface-2)" stroke="var(--border-strong)" />
          <rect x={x} y="22" width="40" height="34" rx="7" fill="var(--surface-3)" />
          <text x={x + 20} y="45" textAnchor="middle" fill="var(--text)" fontSize="15" fontWeight="700">
            {label}
          </text>
          <circle cx={x + 20} cy="78" r="4" fill="var(--accent)" />
        </g>
      ))}
      <g className="welcome-key" style={{ animationDelay: "0.75s" }}>
        <rect x="164" y="16" width="34" height="48" rx="14" fill="var(--surface-2)" stroke="var(--border-strong)" />
        <line x1="181" y1="16" x2="181" y2="36" stroke="var(--border-strong)" />
        <path d="M164 36 V30 A14 14 0 0 1 181 16 V36 Z" fill="var(--accent)" opacity="0.85" />
        <circle cx="181" cy="78" r="4" fill="var(--accent)" />
      </g>
    </svg>
  );
}

function RecorderCard({ onRecorded }: { onRecorded: (id: string) => void }) {
  const status = useApp((s) => s.status);
  const settings = useApp((s) => s.settings)!;
  const saveSettings = useApp((s) => s.saveSettings);
  const run = useApp((s) => s.run);
  const recording = status.recording;

  const toggle = async () => {
    if (!recording) return run(api.startRecording);
    // Al terminar de grabar, salta a la macro recién creada.
    const macro = await run(api.stopRecording);
    if (macro) onRecorded(macro.id);
  };

  return (
    <Card className={`record-card ${recording ? "recording" : ""}`}>
      <button className={`btn lg record-button ${recording ? "recording" : ""}`} onClick={toggle}>
        <span className="rec-dot" />
        {recording ? `Detener · ${formatNumber(status.recordedEvents)} eventos` : "Grabar macro"}
      </button>
      <div className="engine-hint">
        <Kbd hotkey={settings.recordHotkey} /> <span>{recording ? "para terminar" : "desde cualquier juego"}</span>
      </div>
      <Toggle
        checked={settings.recordMouseMoves}
        onChange={(recordMouseMoves) => void saveSettings({ ...settings, recordMouseMoves })}
        title="Grabar movimientos"
        description="Trayectoria completa del ratón, no solo los clics"
      />
    </Card>
  );
}

function MacroList({
  macros,
  selectedId,
  onSelect,
}: {
  macros: Macro[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const playingId = useApp((s) => s.status.playingMacroId);
  if (macros.length === 0)
    return (
      <p className="muted" style={{ margin: 0 }}>
        Tus grabaciones aparecerán aquí.
      </p>
    );

  return (
    <div className="macro-list">
      {[...macros].reverse().map((m) => (
        <button
          key={m.id}
          className={`macro-item ${m.id === selectedId ? "active" : ""}`}
          onClick={() => onSelect(m.id)}
        >
          <div style={{ minWidth: 0 }}>
            <div className="macro-item-name">{m.name}</div>
            <div className="macro-item-meta">
              {formatNumber(m.events.length)} eventos · {formatDuration(macroDurationMs(m.events, m.speed))}
              {m.hotkey && " · con atajo"}
            </div>
          </div>
          {m.id === playingId && <Play size={15} className="playing" fill="currentColor" />}
        </button>
      ))}
    </div>
  );
}

function MacroEditor({ macro }: { macro: Macro }) {
  const run = useApp((s) => s.run);
  const setMacros = useApp((s) => s.setMacros);
  const notify = useApp((s) => s.notify);
  const status = useApp((s) => s.status);
  const progress = useApp((s) => s.progress);
  // `key={selected.id}` en el padre remonta este editor al cambiar de macro,
  // así que el estado inicial basta y no hace falta sincronizar con efectos.
  const [draft, setDraft] = useState<Macro>(macro);
  const [visible, setVisible] = useState(PAGE_SIZE);

  const playing = status.playingMacroId === macro.id;
  const dirty = JSON.stringify(draft) !== JSON.stringify(macro);
  const duration = macroDurationMs(draft.events, draft.speed);
  const currentIndex = playing && progress?.macroId === macro.id ? progress.index - 1 : -1;

  const save = async (next: Macro = draft) => {
    const list = await run(() => api.saveMacro(next), "Macro guardada");
    if (list) setMacros(list);
    return !!list;
  };

  const play = async () => {
    if (dirty && !(await save())) return;
    await run(() => api.playMacro(macro.id));
  };

  const remove = async () => {
    const list = await run(() => api.deleteMacro(macro.id), "Macro eliminada");
    if (list) setMacros(list);
  };

  const exportJson = async () => {
    const { id: _id, hotkey: _hotkey, ...portable } = macro;
    await navigator.clipboard.writeText(JSON.stringify(portable, null, 2));
    notify("success", "JSON copiado al portapapeles");
  };

  const updateEvent = (index: number, patch: Partial<MacroEvent>) =>
    setDraft((d) => ({ ...d, events: d.events.map((e, i) => (i === index ? { ...e, ...patch } : e)) }));

  const removeEvent = (index: number) => setDraft((d) => ({ ...d, events: d.events.filter((_, i) => i !== index) }));

  const addPause = () => setDraft((d) => ({ ...d, events: [...d.events, { delayMs: 500, action: { type: "wait" } }] }));

  return (
    <div className="stack">
      <Card>
        <div className="row" style={{ flexWrap: "nowrap", marginBottom: 16 }}>
          <input
            className="input"
            style={{ fontSize: 16, fontWeight: 600 }}
            value={draft.name}
            maxLength={60}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            aria-label="Nombre de la macro"
          />
          {playing ? (
            <button className="btn danger" onClick={() => run(api.stopMacro)}>
              <Square size={15} fill="currentColor" /> Detener
            </button>
          ) : (
            <button className="btn primary" onClick={play} disabled={draft.events.length === 0}>
              <Play size={15} fill="currentColor" /> Reproducir
            </button>
          )}
        </div>

        {playing && progress && progress.macroId === macro.id && (
          <div style={{ marginBottom: 16 }}>
            <div className="label-row" style={{ marginBottom: 6 }}>
              <span className="muted" style={{ fontSize: 12 }}>
                Repetición {progress.repetition}
                {draft.repeat > 0 && ` de ${draft.repeat}`}
              </span>
              <span className="label-value">
                {progress.index}/{progress.total}
              </span>
            </div>
            <div className="progress">
              <div style={{ width: `${(progress.index / progress.total) * 100}%` }} />
            </div>
          </div>
        )}

        <div className="form-grid">
          <Field label="Repeticiones" value={draft.repeat === 0 ? "∞" : undefined}>
            <NumberInput
              value={draft.repeat}
              min={0}
              max={100000}
              suffix={draft.repeat === 0 ? "bucle" : "veces"}
              onChange={(repeat) => setDraft({ ...draft, repeat: Math.round(repeat) })}
            />
          </Field>
          <Field label="Velocidad">
            <NumberInput
              value={draft.speed}
              min={0.1}
              max={10}
              step={0.25}
              suffix="×"
              onChange={(speed) => setDraft({ ...draft, speed })}
            />
          </Field>
          <Field label="Duración por ciclo">
            <div className="input mono" style={{ display: "flex", alignItems: "center" }}>
              {formatDuration(duration)}
            </div>
          </Field>
        </div>

        <div className="field" style={{ marginTop: 14 }}>
          <span className="label">Atajo de reproducción</span>
          <HotkeyInput allowClear value={draft.hotkey} onChange={(hotkey) => setDraft({ ...draft, hotkey })} />
        </div>

        <div className="row" style={{ marginTop: 18 }}>
          <button className="btn primary" onClick={() => save()} disabled={!dirty}>
            Guardar cambios
          </button>
          {dirty && (
            <button className="btn ghost" onClick={() => setDraft(macro)}>
              Descartar
            </button>
          )}
          <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={exportJson}>
            <Copy size={14} /> Exportar
          </button>
          <ConfirmButton onConfirm={remove} confirmLabel="¿Eliminar macro?">
            <Trash size={14} /> Eliminar
          </ConfirmButton>
        </div>
      </Card>

      <Card
        title={`Eventos (${formatNumber(draft.events.length)})`}
        icon={<Repeat size={17} />}
        actions={
          <button
            className="btn sm"
            onClick={addPause}
            disabled={draft.events.length === 0}
            title="Añade una pausa al final del ciclo"
          >
            <Plus size={14} /> Pausa final
          </button>
        }
      >
        {draft.events.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Esta macro no tiene eventos.
          </p>
        ) : (
          <>
            <div className="event-table-wrap">
              <table className="event-table">
                <thead>
                  <tr>
                    <th style={{ width: 56 }}>#</th>
                    <th style={{ width: 120 }}>Espera</th>
                    <th>Acción</th>
                    <th style={{ width: 44 }} />
                  </tr>
                </thead>
                <tbody>
                  {draft.events.slice(0, visible).map((event, index) => (
                    <EventRow
                      key={index}
                      index={index}
                      event={event}
                      current={index === currentIndex}
                      onDelay={(delayMs) => updateEvent(index, { delayMs })}
                      onRemove={() => removeEvent(index)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            {visible < draft.events.length && (
              <button
                className="btn ghost sm"
                style={{ marginTop: 8 }}
                onClick={() => setVisible((v) => v + PAGE_SIZE)}
              >
                Mostrar {Math.min(PAGE_SIZE, draft.events.length - visible)} más
              </button>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

function EventRow({
  index,
  event,
  current,
  onDelay,
  onRemove,
}: {
  index: number;
  event: MacroEvent;
  current: boolean;
  onDelay: (delay: number) => void;
  onRemove: () => void;
}) {
  const type = event.action.type;
  const kind = type.startsWith("key") ? "key" : type === "mouseMove" || type === "wait" ? "move" : "mouse";
  return (
    <tr className={current ? "current" : ""}>
      <td className="mono muted">{index + 1}</td>
      <td>
        <input
          type="number"
          className="input mono delay-input"
          min={0}
          value={event.delayMs}
          onChange={(e) =>
            Number.isFinite(e.target.valueAsNumber) && onDelay(Math.max(0, Math.round(e.target.valueAsNumber)))
          }
          aria-label={`Espera del evento ${index + 1} en milisegundos`}
        />
      </td>
      <td>
        <span className={`event-kind ${kind}`} />
        {actionName(event.action)}
      </td>
      <td>
        <button className="btn ghost icon sm" onClick={onRemove} aria-label="Eliminar evento">
          <X size={14} />
        </button>
      </td>
    </tr>
  );
}

function ImportMacrosModal({ onClose }: { onClose: () => void }) {
  const run = useApp((s) => s.run);
  const setMacros = useApp((s) => s.setMacros);
  const [json, setJson] = useState("");
  const valid = useMemo(() => {
    try {
      JSON.parse(json);
      return true;
    } catch {
      return false;
    }
  }, [json]);

  const submit = async () => {
    const list = await run(() => api.importMacros(json), "Macros importadas");
    if (list) {
      setMacros(list);
      onClose();
    }
  };

  return (
    <Modal
      title="Importar macros"
      onClose={onClose}
      actions={
        <button className="btn primary" disabled={!valid} onClick={submit}>
          Importar
        </button>
      }
    >
      <p className="muted" style={{ marginTop: 0 }}>
        Pega el JSON de una macro o de una lista de macros exportadas desde Viper.
      </p>
      <textarea
        className="textarea"
        value={json}
        onChange={(e) => setJson(e.target.value)}
        placeholder='{ "name": "...", "events": [...] }'
      />
    </Modal>
  );
}
