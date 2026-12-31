"use client";

export function TokenSessionPanel({
  roleLabel,
  token,
  onChange,
}: {
  roleLabel: string;
  token: string;
  onChange: (next: string) => void;
}) {
  return (
    <section className="card" aria-label={`${roleLabel} Session`}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
        <h2>{roleLabel} Bearer JWT (In-Memory Only)</h2>
        <span className={token.trim() ? "badge badge-ok" : "badge badge-warn"}>
          {token.trim() ? "Token Loaded in Memory" : "No Token Loaded"}
        </span>
      </div>
      <p className="muted" style={{ marginTop: "0.25rem" }}>
        Tokens are held strictly in React component state and are never written to localStorage, sessionStorage, cookies, or URLs.
      </p>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`${roleLabel.toLowerCase()}-jwt-input`}>
            Supabase Access JWT (requires server-controlled <code>app_metadata.role</code>)
          </label>
          <input
            id={`${roleLabel.toLowerCase()}-jwt-input`}
            type="password"
            autoComplete="off"
            placeholder="Paste synthetic demonstration JWT (not stored on disk)"
            value={token}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            onClick={() => onChange("")}
            disabled={!token}
          >
            Clear Token
          </button>
        </div>
      </div>
    </section>
  );
}
