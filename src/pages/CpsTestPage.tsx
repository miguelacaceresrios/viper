import { useCallback, useEffect, useRef, useState } from "react";
import { MousePointerClick, RotateCcw, Trophy } from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../store/useApp";
import { Card, Segmented } from "../components/ui";

const DURATIONS = ["1", "5", "10", "30", "60"] as const;
type DurationKey = (typeof DURATIONS)[number];
type Phase = "idle" | "running" | "done";

const MAX_RIPPLES = 10;
const RIPPLE_MIN_GAP_MS = 45;

const RANKS: [number, string][] = [
  [5, "Casual"],
  [7, "Constante"],
  [9, "Rápido"],
  [12, "Jitter clicker"],
  [16, "Butterfly clicker"],
  [25, "Drag clicker"],
  [Infinity, "Nivel máquina"],
];

const rankFor = (cps: number) => RANKS.find(([limit]) => cps < limit)![1];

interface Ripple {
  id: number;
  x: number;
  y: number;
}

export function CpsTestPage() {
  const stats = useApp((s) => s.stats);
  const setStats = useApp((s) => s.setStats);
  const notify = useApp((s) => s.notify);

  const [durationKey, setDurationKey] = useState<DurationKey>("5");
  const [phase, setPhase] = useState<Phase>("idle");
  const [display, setDisplay] = useState({ clicks: 0, elapsed: 0 });
  const [result, setResult] = useState<{ cps: number; clicks: number; record: boolean; buckets: number[] } | null>(
    null,
  );
  const [ripples, setRipples] = useState<Ripple[]>([]);

  const duration = Number(durationKey);
  const clicks = useRef(0);
  const startedAt = useRef(0);
  const timestamps = useRef<number[]>([]);
  const frame = useRef(0);
  const lastRipple = useRef(0);
  const rippleSeq = useRef(0);

  const finish = useCallback(async () => {
    cancelAnimationFrame(frame.current);
    const total = clicks.current;
    const cps = total / duration;
    const bucketCount = Math.max(1, Math.min(duration, 30));
    const buckets = new Array<number>(bucketCount).fill(0);
    const bucketMs = (duration * 1000) / bucketCount;
    for (const t of timestamps.current) {
      buckets[Math.min(bucketCount - 1, Math.floor(t / bucketMs))] += 1;
    }
    const previousBest = stats.cpsTestBest[durationKey] ?? 0;
    setPhase("done");
    setDisplay({ clicks: total, elapsed: duration * 1000 });
    setResult({ cps, clicks: total, record: cps > previousBest && total > 0, buckets });
    if (total > 0) {
      try {
        setStats(await api.submitCpsTest(duration, cps));
      } catch {
        notify("error", "No se pudo guardar el resultado");
      }
    }
  }, [duration, durationKey, notify, setStats, stats.cpsTestBest]);

  const tick = useCallback(() => {
    const elapsed = performance.now() - startedAt.current;
    if (elapsed >= duration * 1000) {
      void finish();
      return;
    }
    setDisplay({ clicks: clicks.current, elapsed });
    frame.current = requestAnimationFrame(tick);
  }, [duration, finish]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const reset = () => {
    cancelAnimationFrame(frame.current);
    clicks.current = 0;
    timestamps.current = [];
    setPhase("idle");
    setResult(null);
    setDisplay({ clicks: 0, elapsed: 0 });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || phase === "done") return;
    const now = performance.now();
    if (phase === "idle") {
      startedAt.current = now;
      clicks.current = 0;
      timestamps.current = [];
      setPhase("running");
      frame.current = requestAnimationFrame(tick);
    }
    clicks.current += 1;
    timestamps.current.push(now - startedAt.current);

    if (now - lastRipple.current > RIPPLE_MIN_GAP_MS) {
      lastRipple.current = now;
      const rect = e.currentTarget.getBoundingClientRect();
      const ripple = { id: ++rippleSeq.current, x: e.clientX - rect.left, y: e.clientY - rect.top };
      setRipples((list) => [...list.slice(-MAX_RIPPLES + 1), ripple]);
    }
  };

  const elapsedSec = display.elapsed / 1000;
  const liveCps = phase === "running" && elapsedSec > 0.25 ? display.clicks / elapsedSec : 0;
  const remaining = Math.max(0, duration - elapsedSec);
  const maxBucket = result ? Math.max(1, ...result.buckets) : 1;

  return (
    <div className="grid-2" style={{ gridTemplateColumns: "1fr minmax(260px, 320px)" }}>
      <div className="stack">
        <div className="row">
          <div style={{ width: 360, maxWidth: "100%" }}>
            <Segmented
              accent
              value={durationKey}
              disabled={phase === "running"}
              options={DURATIONS.map((d) => ({ value: d, label: `${d} s` }))}
              onChange={(d) => {
                setDurationKey(d);
                reset();
              }}
            />
          </div>
          <button className="btn ghost" style={{ marginLeft: "auto" }} onClick={reset}>
            <RotateCcw size={15} /> Reiniciar
          </button>
        </div>

        <div
          className={`cps-arena ${phase === "running" ? "active" : ""} ${phase === "done" ? "done" : ""}`}
          onPointerDown={onPointerDown}
          onContextMenu={(e) => e.preventDefault()}
          role="button"
          aria-label="Zona de clic del test"
        >
          {ripples.map((r) => (
            <span
              key={r.id}
              className="ripple"
              style={{ left: r.x, top: r.y }}
              onAnimationEnd={() => setRipples((list) => list.filter((x) => x.id !== r.id))}
            />
          ))}
          <div className="cps-arena-center">
            {phase === "idle" && (
              <>
                <MousePointerClick size={42} color="var(--accent)" />
                <div className="cps-caption" style={{ fontSize: 18, fontWeight: 600 }}>
                  Haz clic aquí para empezar
                </div>
                <div className="muted" style={{ marginTop: 6 }}>
                  El tiempo corre desde el primer clic
                </div>
              </>
            )}
            {phase === "running" && (
              <>
                <div className="cps-big mono">{display.clicks}</div>
                <div className="cps-caption mono">
                  {remaining.toFixed(1)} s · {liveCps.toFixed(1)} CPS
                </div>
              </>
            )}
            {phase === "done" && result && (
              <>
                <div className="cps-big mono" style={{ color: "var(--accent)" }}>
                  {result.cps.toFixed(2)}
                </div>
                <div className="cps-caption">
                  CPS · {result.clicks} clics en {duration} s
                </div>
                <div className="rank">
                  <Trophy size={15} /> {result.record ? "¡Nuevo récord! · " : ""}
                  {rankFor(result.cps)}
                </div>
              </>
            )}
          </div>
        </div>

        {result && result.buckets.length > 1 && (
          <Card title="Ritmo durante el test">
            <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 90 }}>
              {result.buckets.map((count, i) => (
                <div
                  key={i}
                  title={`${count} clics`}
                  style={{
                    flex: 1,
                    height: `${Math.max(3, (count / maxBucket) * 100)}%`,
                    background: "var(--accent)",
                    opacity: 0.35 + (count / maxBucket) * 0.65,
                    borderRadius: 3,
                  }}
                />
              ))}
            </div>
            <div className="row muted" style={{ justifyContent: "space-between", fontSize: 11.5, marginTop: 6 }}>
              <span>0 s</span>
              <span>{duration} s</span>
            </div>
          </Card>
        )}
      </div>

      <div className="stack">
        <Card title="Mejores marcas" icon={<Trophy size={17} />}>
          <div className="best-list">
            {DURATIONS.map((d) => (
              <div key={d} className="metric" style={d === durationKey ? { borderColor: "var(--accent)" } : undefined}>
                <div className="metric-value">{stats.cpsTestBest[d]?.toFixed(2) ?? "—"}</div>
                <div className="metric-label">{d === "1" ? "1 segundo" : `${d} segundos`}</div>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Rangos">
          <div className="stack" style={{ gap: 6 }}>
            {RANKS.map(([limit, name], i) => (
              <div key={name} className="row" style={{ justifyContent: "space-between", fontSize: 13 }}>
                <span>{name}</span>
                <span className="mono muted">
                  {i === 0 ? `< ${limit}` : limit === Infinity ? `≥ ${RANKS[i - 1][0]}` : `${RANKS[i - 1][0]}–${limit}`}
                </span>
              </div>
            ))}
          </div>
          <p className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>
            Consejo: activa el autoclicker sobre esta zona para comprobar su cadencia real.
          </p>
        </Card>
      </div>
    </div>
  );
}
