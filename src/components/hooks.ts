import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../lib/api";
import type { Hotkey } from "../lib/types";
import { useApp } from "../store/useApp";

/** Captura la siguiente tecla o botón del ratón desde el hook global del backend. */
export function useInputCapture() {
  const [capturing, setCapturing] = useState(false);
  const active = useRef(false);

  useEffect(
    () => () => {
      if (active.current) void api.cancelCapture();
    },
    [],
  );

  const capture = useCallback(async (): Promise<Hotkey | null> => {
    // Evita que Espacio/Enter vuelvan a pulsar el botón enfocado tras la captura.
    (document.activeElement as HTMLElement | null)?.blur();
    active.current = true;
    setCapturing(true);
    try {
      return await api.captureHotkey();
    } catch (err) {
      useApp.getState().notify("error", errorMessage(err));
      return null;
    } finally {
      active.current = false;
      setCapturing(false);
    }
  }, []);

  const cancel = useCallback(() => void api.cancelCapture(), []);

  return { capturing, capture, cancel };
}

/** Cuenta atrás cancelable en segundos. */
export function useCountdown() {
  const [remaining, setRemaining] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const cancel = useCallback(() => {
    clearInterval(timer.current);
    setRemaining(null);
  }, []);

  const start = useCallback(
    (seconds: number, onDone: () => void) => {
      cancel();
      if (seconds <= 0) return onDone();
      let left = seconds;
      setRemaining(left);
      timer.current = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(timer.current);
          setRemaining(null);
          onDone();
        } else {
          setRemaining(left);
        }
      }, 1000);
    },
    [cancel],
  );

  useEffect(() => () => clearInterval(timer.current), []);

  return { remaining, start, cancel };
}
