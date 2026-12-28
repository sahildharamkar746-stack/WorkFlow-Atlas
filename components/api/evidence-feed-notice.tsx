import type { EvidenceFeedState } from "./evidence-feed-state";
import { Icon } from "@/components/dashboard/icons";

export function EvidenceFeedNotice({ feed }: { feed: EvidenceFeedState }) {
  const content = {
    demo: { title: "Synthetic evidence fallback", message: "Live reads are disabled until the backend provides candidate-scoped access." },
    loading: { title: "Loading evidence", message: "Requesting records from the evidence API…" },
    live: { title: "Live evidence API", message: `${feed.records.length} records loaded${feed.total > feed.records.length ? ` · showing latest ${feed.records.length} of ${feed.total}` : ""}. Validation and proof status are not part of this response.` },
    empty: { title: "No evidence records yet", message: "The API request succeeded and returned an empty evidence list." },
    error: { title: "Evidence API unavailable", message: `${feed.message ?? "The request failed."} Showing clearly labeled synthetic fallback data.` },
  }[feed.phase];

  return (
    <div aria-live="polite" className={`demo-banner evidence-feed-notice evidence-feed-${feed.phase}`} role={feed.phase === "error" ? "alert" : undefined}>
      <span className="demo-banner-icon"><Icon name={feed.phase === "error" ? "alert" : feed.phase === "loading" ? "clock" : "eye"} size={16} /></span>
      <span><strong>{content.title}</strong> — {content.message}</span>
      <span className="banner-spacer" />
    </div>
  );
}
