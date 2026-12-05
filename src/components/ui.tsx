import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { X } from "lucide-react";
import { hotkeyParts } from "../lib/format";
import type { Hotkey } from "../lib/types";

export function Card({
  title,
  icon,
  actions,
  hint,
  className = "",
  style,
  children,
}: {
  title?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  hint?: ReactNode;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <section className={`card ${className}`} style={style}>
      {title && (
        <header className="card-header">
          {icon && <span className="card-icon">{icon}</span>}
          <h2>{title}</h2>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {hint && <p className="card-hint">{hint}</p>}
      {children}
    </section>
  );
}

export function Field({ label, value, children }: { label: string; value?: ReactNode; children: ReactNode }) {
  return (
    <div className="field">
      <div className="label-row">
        <span className="label">{label}</span>
        {value !== undefined && <span className="label-value">{value}</span>}
      </div>
      {children}
    </div>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  title?: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  accent,
  disabled,
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  accent?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className={`segmented ${accent ? "accent" : ""}`} role="radiogroup">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          title={option.title}
          disabled={disabled}
          className={option.value === value ? "active" : ""}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  disabled,
  label,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  label?: string;
}) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <input
      type="range"
      className="slider"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      style={{ "--fill": `${Math.max(0, Math.min(100, fill))}%` } as React.CSSProperties}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

export function Toggle({
  checked,
  onChange,
  title,
  description,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  description?: string;
}) {
  return (
    <label className="toggle">
      <span className="toggle-text">
        <span className="toggle-title">{title}</span>
        {description && <span className="toggle-desc">{description}</span>}
      </span>
      <input type="checkbox" hidden checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className={`switch ${checked ? "on" : ""}`} role="switch" aria-checked={checked} />
    </label>
  );
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
  className = "",
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  className?: string;
}) {
  const input = (
    <input
      type="number"
      className={`input mono ${className}`}
      value={Number.isFinite(value) ? value : ""}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const next = e.target.valueAsNumber;
        if (Number.isFinite(next)) onChange(next);
      }}
      onBlur={(e) => {
        const next = e.target.valueAsNumber;
        if (!Number.isFinite(next)) return onChange(min ?? 0);
        if (min !== undefined && next < min) onChange(min);
        if (max !== undefined && next > max) onChange(max);
      }}
    />
  );
  if (!suffix) return input;
  return (
    <div className="input-group">
      {input}
      <span className="suffix">{suffix}</span>
    </div>
  );
}

export function Kbd({ hotkey }: { hotkey: Hotkey | null | undefined }) {
  if (!hotkey) return <span className="muted">Sin atajo</span>;
  const parts = hotkeyParts(hotkey);
  return (
    <span className="kbd">
      {parts.map((part, i) => (
        <span key={i}>{part}</span>
      ))}
    </span>
  );
}

export function Modal({
  title,
  onClose,
  children,
  actions,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="row" style={{ marginBottom: 4 }}>
          <h3 style={{ margin: 0 }}>{title}</h3>
          <button className="btn ghost icon sm" style={{ marginLeft: "auto" }} onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>
        <div style={{ marginTop: 14 }}>{children}</div>
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>
  );
}

/** Botón destructivo en dos pasos: el primer clic pide confirmación durante 3 s. */
export function ConfirmButton({
  onConfirm,
  children,
  confirmLabel = "¿Seguro?",
  className = "btn ghost danger-text",
  title,
}: {
  onConfirm: () => void;
  children: ReactNode;
  confirmLabel?: string;
  className?: string;
  title?: string;
}) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);

  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className={`${className} ${armed ? "armed" : ""}`}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
        }
      }}
    >
      {armed ? confirmLabel : children}
    </button>
  );
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <strong>{title}</strong>
      {children && <div>{children}</div>}
    </div>
  );
}
