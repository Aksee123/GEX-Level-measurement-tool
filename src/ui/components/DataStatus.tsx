// OWNER: S4 (UI)
import type { SnapshotResult } from "../../types";

interface Props {
  loading: boolean;
  result: SnapshotResult | null;
}

export function DataStatus({ loading, result }: Props) {
  if (loading) {
    return (
      <div className="status status-loading" role="status" data-testid="status-loading">
        Loading snapshot...
      </div>
    );
  }
  if (result === null) return <div className="status muted">No snapshot selected</div>;
  if (result.status === "error") {
    return (
      <div className="status status-error" role="alert" data-testid="status-error">
        <strong>Error {result.error.code}</strong>
        <span className="status-message" title={result.error.message}>
          {result.error.message}
        </span>
      </div>
    );
  }
  const m = result.metadata;
  return (
    <div className="status status-ok" data-testid="status-ok">
      {m.synthetic ? <span className="badge badge-synthetic">SYNTHETIC</span> : null}
      <span>
        Snapshot <span className="num">{m.snapshotTime}</span>
      </span>
      <span className="muted status-source" title={m.dataSource}>
        Source: {m.dataSource}
      </span>
    </div>
  );
}
