export function Countdown({
  remaining,
  message,
  onCancel,
}: {
  remaining: number | null;
  message: string;
  onCancel: () => void;
}) {
  if (remaining === null) return null;
  return (
    <div className="countdown">
      <div className="countdown-inner">
        <div key={remaining} className="countdown-number">
          {remaining}
        </div>
        <p className="countdown-text">{message}</p>
        <button className="btn" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
