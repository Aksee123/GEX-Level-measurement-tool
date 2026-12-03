// OWNER: S4 (UI)
import { INSTRUMENT_MAP, SUPPORTED_UNDERLYINGS } from "../../types";
import type { Underlying } from "../../types";

interface Props {
  value: Underlying;
  onChange: (u: Underlying) => void;
}

export function InstrumentSelector({ value, onChange }: Props) {
  return (
    <div className="segmented" role="group" aria-label="Instrument">
      {SUPPORTED_UNDERLYINGS.map((u) => (
        <button
          key={u}
          type="button"
          className={u === value ? "seg active" : "seg"}
          aria-pressed={u === value}
          onClick={() => onChange(u)}
        >
          {u} to {INSTRUMENT_MAP[u]}
        </button>
      ))}
    </div>
  );
}
