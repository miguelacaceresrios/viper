import { useMemo, useState, type CSSProperties } from "react";
import { Check, ClipboardPaste, Copy, Gamepad2, Pencil, Plus, Trash } from "lucide-react";
import { api } from "../lib/api";
import { configSummary, formatCps, gameHue } from "../lib/format";
import type { Profile } from "../lib/types";
import { useApp } from "../store/useApp";
import { Card, ConfirmButton, EmptyState, Field, Kbd, Modal } from "../components/ui";

export function ProfilesPage() {
  const profiles = useApp((s) => s.profiles);
  const settings = useApp((s) => s.settings)!;
  const [editing, setEditing] = useState<Profile | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? profiles.filter((p) => `${p.name} ${p.game}`.toLowerCase().includes(q)) : profiles;
  }, [profiles, query]);

  const newFromCurrent = () =>
    setEditing({ id: "", name: "", game: "", matchProcess: "", notes: "", config: settings.clicker, updatedAt: 0 });

  return (
    <div className="stack">
      <div className="row">
        <input
          className="input"
          style={{ maxWidth: 320 }}
          placeholder="Buscar por nombre o juego…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="row" style={{ marginLeft: "auto" }}>
          <button className="btn ghost" onClick={() => setImportOpen(true)}>
            <ClipboardPaste size={15} /> Importar
          </button>
          <button className="btn primary" onClick={newFromCurrent}>
            <Plus size={15} /> Nuevo desde configuración actual
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={<Gamepad2 size={30} />} title={profiles.length ? "Sin resultados" : "No hay perfiles"}>
          {profiles.length ? "Prueba con otro término." : "Guarda tu configuración actual como perfil para cada juego."}
        </EmptyState>
      ) : (
        <div className="profile-grid">
          {filtered.map((profile) => (
            <ProfileCard
              key={profile.id}
              profile={profile}
              active={profile.id === settings.activeProfileId}
              onEdit={() => setEditing(profile)}
            />
          ))}
        </div>
      )}

      {editing && <ProfileModal profile={editing} onClose={() => setEditing(null)} />}
      {importOpen && <ImportModal onClose={() => setImportOpen(false)} />}
    </div>
  );
}

function ProfileCard({ profile, active, onEdit }: { profile: Profile; active: boolean; onEdit: () => void }) {
  const run = useApp((s) => s.run);
  const notify = useApp((s) => s.notify);
  const setProfiles = useApp((s) => s.setProfiles);
  const setPage = useApp((s) => s.setPage);
  const clickerRunning = useApp((s) => s.status.clickerRunning);

  const apply = async () => {
    const settings = await run(() => api.applyProfile(profile.id), `Perfil «${profile.name}» aplicado`);
    if (settings) {
      useApp.setState({ settings });
      setPage("clicker");
    }
  };

  const remove = async () => {
    const list = await run(() => api.deleteProfile(profile.id), "Perfil eliminado");
    if (list) setProfiles(list);
  };

  const exportJson = async () => {
    const { id: _id, updatedAt: _updatedAt, ...portable } = profile;
    await navigator.clipboard.writeText(JSON.stringify(portable, null, 2));
    notify("success", "JSON copiado al portapapeles");
  };

  return (
    <Card
      className={`profile-card ${active ? "active" : ""}`}
      style={{ "--game-hue": gameHue(profile.game) } as CSSProperties}
    >
      <div className="profile-head">
        <div>
          <div className="profile-game">{profile.game || "General"}</div>
          <div className="profile-name">{profile.name}</div>
        </div>
        {profile.config.cps >= 1 && (
          <div className="profile-cps" title="Clics por segundo">
            <strong>{formatCps(profile.config.cps)}</strong>
            <span>CPS</span>
          </div>
        )}
      </div>
      <div className="chips">
        {configSummary(profile.config)
          .filter((_, i) => i > 0 || profile.config.cps < 1)
          .map((item) => (
            <span key={item} className="chip static">
              {item}
            </span>
          ))}
        {profile.config.jitter > 0 && <span className="chip static">±{Math.round(profile.config.jitter * 100)}%</span>}
        {profile.matchProcess && (
          <span className="chip static" style={{ color: "var(--accent)" }} title="Se aplica solo con este juego">
            <Gamepad2 size={12} /> {profile.matchProcess}
          </span>
        )}
      </div>
      <div className="profile-notes">{profile.notes || "Sin notas."}</div>
      <div className="row" style={{ fontSize: 12.5 }}>
        <span className="muted">Atajo</span>
        <Kbd hotkey={profile.config.hotkey} />
      </div>
      <div className="profile-actions">
        <button
          className="btn primary sm"
          onClick={apply}
          disabled={clickerRunning}
          title={clickerRunning ? "Detén el autoclicker para cambiar de perfil" : undefined}
        >
          {active ? <Check size={14} /> : null}
          {active ? "Aplicado" : "Aplicar"}
        </button>
        <button className="btn ghost icon sm" onClick={onEdit} aria-label="Editar perfil" title="Editar">
          <Pencil size={14} />
        </button>
        <button className="btn ghost icon sm" onClick={exportJson} aria-label="Exportar perfil" title="Copiar JSON">
          <Copy size={14} />
        </button>
        <ConfirmButton
          className="btn ghost icon sm danger-text"
          onConfirm={remove}
          title="Eliminar perfil"
          confirmLabel="Eliminar"
        >
          <Trash size={14} />
        </ConfirmButton>
      </div>
    </Card>
  );
}

function ProfileModal({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const run = useApp((s) => s.run);
  const setProfiles = useApp((s) => s.setProfiles);
  const [draft, setDraft] = useState(profile);
  const isNew = !profile.id;

  const save = async () => {
    const list = await run(() => api.saveProfile(draft), isNew ? "Perfil creado" : "Perfil actualizado");
    if (list) {
      setProfiles(list);
      onClose();
    }
  };

  return (
    <Modal
      title={isNew ? "Nuevo perfil" : "Editar perfil"}
      onClose={onClose}
      actions={
        <button className="btn primary" onClick={save} disabled={!draft.name.trim()}>
          Guardar
        </button>
      }
    >
      <Field label="Nombre">
        <input
          className="input"
          autoFocus
          maxLength={60}
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
      </Field>
      <Field label="Juego">
        <input
          className="input"
          maxLength={60}
          value={draft.game}
          placeholder="Minecraft, Roblox, osu!…"
          onChange={(e) => setDraft({ ...draft, game: e.target.value })}
        />
      </Field>
      <Field label="Detectar juego (.exe)">
        <input
          className="input mono"
          maxLength={60}
          value={draft.matchProcess}
          placeholder="javaw.exe, robloxplayerbeta.exe…"
          onChange={(e) => setDraft({ ...draft, matchProcess: e.target.value })}
        />
        <span className="muted" style={{ fontSize: 12 }}>
          Con el cambio automático activado, este perfil se aplica al pasar ese juego a primer plano.
        </span>
      </Field>
      <Field label="Notas">
        <textarea
          className="textarea"
          style={{ minHeight: 90, fontFamily: "var(--font)" }}
          maxLength={400}
          value={draft.notes}
          onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        />
      </Field>
      <div className="chips" style={{ marginTop: 14 }}>
        {configSummary(draft.config).map((item) => (
          <span key={item} className="chip static">
            {item}
          </span>
        ))}
      </div>
    </Modal>
  );
}

function ImportModal({ onClose }: { onClose: () => void }) {
  const run = useApp((s) => s.run);
  const setProfiles = useApp((s) => s.setProfiles);
  const [json, setJson] = useState("");

  const submit = async () => {
    const list = await run(() => api.importProfiles(json), "Perfiles importados");
    if (list) {
      setProfiles(list);
      onClose();
    }
  };

  return (
    <Modal
      title="Importar perfiles"
      onClose={onClose}
      actions={
        <button className="btn primary" disabled={!json.trim()} onClick={submit}>
          Importar
        </button>
      }
    >
      <p className="muted" style={{ marginTop: 0 }}>
        Pega el JSON de un perfil (o una lista) compartido por otro jugador.
      </p>
      <textarea
        className="textarea"
        value={json}
        onChange={(e) => setJson(e.target.value)}
        placeholder='{ "name": "...", "config": {...} }'
      />
    </Modal>
  );
}
