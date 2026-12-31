"use client";

import { useState } from "react";
import type { EvidenceEvent } from "@/types/evidence";
import { EvidenceApiClientError, getEvidence } from "./evidence-client";
import { Icon } from "@/components/dashboard/icons";

type DetailState = { phase: "idle" | "loading" | "error"; event?: EvidenceEvent; message?: string };

export function EvidenceDetailsToggle({ id, enabled }: { id: string; enabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<DetailState>({ phase: "idle" });

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (!enabled || state.event || state.phase === "loading") return;
    setState({ phase: "loading" });
    try {
      const event = await getEvidence(id);
      setState({ phase: "idle", event });
    } catch (error) {
      setState({ phase: "error", message: error instanceof EvidenceApiClientError ? error.message : "Could not load this evidence record." });
    }
  }

  if (!enabled) return <span className="table-muted">Synthetic demo</span>;

  return (
    <div className="evidence-details-toggle">
      <button aria-expanded={open} className="evidence-details-button" onClick={toggle} type="button">{open ? "Close" : "Fetch details"} <Icon name="chevron" size={12} /></button>
      {open && <div className="evidence-details-popover" aria-live="polite">
        {state.phase === "loading" && <span>Loading record…</span>}
        {state.phase === "error" && <span className="detail-error">{state.message}</span>}
        {state.event && <><strong>{state.event.title}</strong><span>{state.event.description}</span><small>{state.event.id}</small></>}
      </div>}
    </div>
  );
}
