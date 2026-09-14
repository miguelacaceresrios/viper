import { Keyboard, X } from "lucide-react";
import type { Hotkey } from "../lib/types";
import { useInputCapture } from "./hooks";
import { Kbd } from "./ui";

export function HotkeyInput({
  value,
  onChange,
  allowClear = false,
}: {
  value: Hotkey | null;
  onChange: (hotkey: Hotkey | null) => void;
  allowClear?: boolean;
}) {
  const { capturing, capture, cancel } = useInputCapture();

  const begin = async () => {
    const hotkey = await capture();
    if (hotkey) onChange(hotkey);
  };

  return (
    <div className={`hotkey-input ${capturing ? "capturing" : ""}`}>
      <div className="hotkey-value">
        {capturing ? (
          <span className="capture-hint">Pulsa una tecla o botón… (Esc cancela)</span>
        ) : (
          <Kbd hotkey={value} />
        )}
      </div>
      {capturing ? (
        <button type="button" className="btn sm" onClick={cancel}>
          Cancelar
        </button>
      ) : (
        <>
          {allowClear && value && (
            <button
              type="button"
              className="btn ghost icon sm"
              onClick={() => onChange(null)}
              aria-label="Quitar atajo"
            >
              <X size={15} />
            </button>
          )}
          <button type="button" className="btn sm" onClick={begin}>
            <Keyboard size={14} /> Cambiar
          </button>
        </>
      )}
    </div>
  );
}
