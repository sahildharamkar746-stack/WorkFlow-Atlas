import type { EvidenceStatus } from "@/types/evidence";

type BadgeStatus = EvidenceStatus | "active" | "superseded" | "revoked";

const statusLabel: Record<string, string> = {
  validated: "Validated",
  suspicious: "Flagged",
  needs_review: "Review needed",
  active: "Active",
  superseded: "Superseded",
  revoked: "Revoked",
};

export function StatusBadge({ status, label }: { status: BadgeStatus; label?: string }) {
  return (
    <span className={`status-badge status-${status}`}>
      <span className="status-dot" />
      {label ?? statusLabel[status] ?? status}
    </span>
  );
}
