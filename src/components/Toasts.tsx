import { CircleCheck, CircleX, Info, TriangleAlert, X } from "lucide-react";
import { useApp, type ToastKind } from "../store/useApp";

const ICONS: Record<ToastKind, typeof Info> = {
  info: Info,
  success: CircleCheck,
  warn: TriangleAlert,
  error: CircleX,
};

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismiss);

  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => {
        const Icon = ICONS[toast.kind];
        return (
          <div key={toast.id} className={`toast ${toast.kind}`}>
            <Icon size={17} />
            <span className="toast-text">{toast.text}</span>
            <button className="btn ghost icon sm" onClick={() => dismiss(toast.id)} aria-label="Cerrar aviso">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
