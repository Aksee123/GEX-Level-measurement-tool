// OWNER: S4 (UI)
import type { SnapshotIndexEntry } from "../../types";

interface Props {
  /** Already filtered by underlying, newest first. */
  entries: SnapshotIndexEntry[];
  value: string | null;
  onChange: (date: string) => void;
}

export function DateSelector({ entries, value, onChange }: Props) {
  if (entries.length === 0) {
    return <span className="muted">No snapshots for this instrument</span>;
  }
  const current = entries.find((e) => e.tradingDate === value);
  return (
    <label className="date-select">
      <span className="muted">Session</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value)} aria-label="Trading date">
        {entries.map((e) => (
          <option key={e.tradingDate} value={e.tradingDate}>
            {e.tradingDate}
            {e.note ? ` (${e.note})` : ""}
          </option>
        ))}
      </select>
      {current?.note ? <span className="muted small">{current.note}</span> : null}
    </label>
  );
}
