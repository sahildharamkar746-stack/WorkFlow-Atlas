"use client";

export interface ApiResultState {
  endpoint: string;
  status: number;
  ok: boolean;
  body: unknown;
}

export function ApiStatusBanner({
  title,
  result,
}: {
  title: string;
  result: ApiResultState | null;
}) {
  if (!result) return null;

  const errObj =
    result.body &&
    typeof result.body === "object" &&
    "error" in result.body &&
    result.body.error &&
    typeof result.body.error === "object"
      ? (result.body.error as { code?: string; message?: string; issues?: unknown[] })
      : null;

  const bannerClass = result.ok
    ? "banner banner-ok"
    : result.status === 503
      ? "banner banner-warn"
      : "banner banner-err";

  return (
    <div className={bannerClass} role="status" aria-live="polite">
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
        <strong>{title}</strong>
        <span>
          HTTP {result.status} — {result.endpoint}
        </span>
      </div>
      {errObj ? (
        <div style={{ marginTop: "0.35rem" }}>
          <code>{errObj.code ?? "ERROR"}</code>: {errObj.message ?? "Request failed"}
        </div>
      ) : null}
      <pre className="pre-box">{JSON.stringify(result.body, null, 2)}</pre>
    </div>
  );
}
