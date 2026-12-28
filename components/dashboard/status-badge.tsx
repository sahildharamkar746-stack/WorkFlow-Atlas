import type { EvidenceStatus } from "@/types/evidence";
import { statusLabel } from "./demo-data";

export function StatusBadge({ status, label }: { status: EvidenceStatus; label?: string }) {
  return (
    <span className={`status-badge status-${status}`}>
      <span className="status-dot" />
      {label ?? statusLabel[status]}
    </span>
  );
}
