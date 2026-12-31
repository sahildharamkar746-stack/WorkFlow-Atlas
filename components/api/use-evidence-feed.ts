"use client";

import { useEffect, useState } from "react";
import { demoEvents } from "@/components/dashboard/demo-data";
import { EvidenceApiClientError, evidenceApiReadsEnabled, listEvidence } from "./evidence-client";
import { fallbackEvidenceFeed, loadingEvidenceFeed, resolvedEvidenceFeed, type EvidenceFeedState } from "./evidence-feed-state";

export function useEvidenceFeed(): EvidenceFeedState {
  const enabled = evidenceApiReadsEnabled();
  const [state, setState] = useState<EvidenceFeedState>(() => enabled
    ? loadingEvidenceFeed()
    : fallbackEvidenceFeed(demoEvents, "demo"));

  useEffect(() => {
    if (!enabled) {
      setState(fallbackEvidenceFeed(demoEvents, "demo"));
      return;
    }

    const controller = new AbortController();
    setState(loadingEvidenceFeed());
    listEvidence({ limit: 100, offset: 0, signal: controller.signal })
      .then(({ records, pagination }) => setState(resolvedEvidenceFeed(records, pagination.total)))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof EvidenceApiClientError
          ? error.message
          : "The evidence API request failed.";
        setState(fallbackEvidenceFeed(demoEvents, "error", message));
      });

    return () => controller.abort();
  }, [enabled]);

  return state;
}
