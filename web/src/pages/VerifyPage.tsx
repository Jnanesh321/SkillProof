import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { apiUrl } from "../lib/api";
import translations from "../i18n/translations.json";
import { IconAlertCircle, IconCheckCircle, IconDownload } from "../components/Icons";
import type { Lang } from "../components/Navbar";

type VerifiedSkill = {
  skill_id: string;
  name?: string;
  level: number;
  evidence_type: string;
  data_origin?: string;
  evidence_count?: number;
  confidence?: "low" | "normal";
  confidence_label?: string | null;
  evidence_quotes?: string[];
};

type VerifyPayload = {
  cred_id: string;
  handle: string;
  role_id: string;
  verified_skills: VerifiedSkill[];
  evidence_digest: string;
  issued_at: string;
  data_origin: string;
};

type VerifyResult = {
  valid: boolean;
  reason?: string | null;
  id?: string;
  jws?: string;
  payload?: VerifyPayload;
  evidenceDigest?: string;
  dataOrigin?: string;
  issuedAt?: string;
};

function mutateJwsSignature(jws: string): string {
  const parts = jws.split(".");
  if (parts.length !== 3) return `${jws}X`;
  const sig = parts[2];
  const last = sig[sig.length - 1];
  const replacement = last === "A" ? "B" : "A";
  return `${parts[0]}.${parts[1]}.${sig.slice(0, -1)}${replacement}`;
}

function ScannableQr({ value, size = 104 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl("");
      return;
    }
    QRCode.toDataURL(value, { width: size * 2, margin: 1, color: { dark: "#0f172a", light: "#ffffff" } })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) return null;
  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={`Scannable QR code for ${value}`}
      style={{ border: "1px solid var(--sp-border-strong)", borderRadius: 8, background: "#fff", flexShrink: 0 }}
    />
  );
}

export function VerifyPage({
  credentialId,
  lang,
}: {
  credentialId: string | null;
  lang: Lang;
}) {
  const t = translations[lang];
  const [inputId, setInputId] = useState(credentialId ?? "");
  const [record, setRecord] = useState<VerifyResult | null>(null);
  const [tampered, setTampered] = useState(false);
  const [tamperCheck, setTamperCheck] = useState<{ valid: boolean; reason?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showExternal, setShowExternal] = useState(false);
  const [externalJws, setExternalJws] = useState("");
  const [externalResult, setExternalResult] = useState<{
    valid: boolean;
    reason?: string;
    payload?: Record<string, unknown>;
  } | null>(null);
  const [qrBaseUrl, setQrBaseUrl] = useState<string>(() => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const isPublicOrigin =
      typeof window !== "undefined" &&
      window.location.hostname !== "localhost" &&
      window.location.hostname !== "127.0.0.1";
    const saved = typeof window !== "undefined" ? localStorage.getItem("sp_qr_base_url") : null;
    if (saved) {
      const savedIsPrivate = /^https?:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(saved);
      if (!isPublicOrigin || !savedIsPrivate) {
        return saved.replace(/\/+$/, "");
      }
    }
    const envObj = (import.meta as { env?: Record<string, string> }).env;
    if (envObj?.PUBLIC_BASE_URL) {
      return envObj.PUBLIC_BASE_URL.replace(/\/+$/, "");
    }
    return origin;
  });
  const [copiedUrl, setCopiedUrl] = useState(false);

  async function verifyId(id: string) {
    if (!id.trim()) return;
    setLoading(true);
    setError(null);
    setTampered(false);
    setTamperCheck(null);
    try {
      const res = await fetch(apiUrl(`/api/credentials/verify/${encodeURIComponent(id.trim())}`));
      const data = (await res.json()) as VerifyResult;
      if (!res.ok) {
        setRecord(null);
        setError(data.reason === "not_found" ? "Credential ID not found." : `HTTP ${res.status}`);
        return;
      }
      setRecord(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification failed");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (credentialId) {
      setInputId(credentialId);
      void verifyId(credentialId);
    }
  }, [credentialId]);

  async function toggleTamper() {
    if (!record?.jws) return;
    if (tampered) {
      setTampered(false);
      setTamperCheck(null);
      return;
    }
    setLoading(true);
    try {
      const mutated = mutateJwsSignature(record.jws);
      const res = await fetch(apiUrl("/api/credentials/verify-raw"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jws: mutated }),
      });
      const check = (await res.json()) as { valid: boolean; reason?: string };
      setTampered(true);
      setTamperCheck(check);
    } finally {
      setLoading(false);
    }
  }

  function downloadProof() {
    if (!record || !payload) return;
    const blob = new Blob(
      [
        JSON.stringify(
          {
            id: record.id,
            jws: record.jws,
            payload,
            evidenceDigest: record.evidenceDigest,
            issuedAt: record.issuedAt,
          },
          null,
          2
        ),
      ],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${payload.cred_id}.jws.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function verifyExternal() {
    if (!externalJws.trim()) return;
    setLoading(true);
    setExternalResult(null);
    try {
      const res = await fetch(apiUrl("/api/credentials/verify-raw"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jws: externalJws.trim() }),
      });
      setExternalResult(await res.json());
    } finally {
      setLoading(false);
    }
  }

  const isCurrentlyValid = tampered ? Boolean(tamperCheck?.valid) : Boolean(record?.valid);
  const payload = record?.payload;
  const cleanBase = qrBaseUrl.trim().replace(/\/+$/, "");
  const verifyUrl = payload
    ? `${cleanBase || (typeof window !== "undefined" ? window.location.origin : "")}/verify/${payload.cred_id}`
    : "";
  const isLocalhostQr = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(verifyUrl);

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <div className="sp-card">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <input
            id="verify-credential-id"
            name="credentialId"
            aria-label="Credential ID"
            className="sp-mono"
            value={inputId}
            onChange={(e) => setInputId(e.target.value)}
            placeholder="Paste credential ID (e.g. sp_...)"
            style={{ flex: 1, minWidth: 160, padding: "7px 9px", fontSize: 13 }}
          />
          <button
            type="button"
            onClick={() => void verifyId(inputId)}
            disabled={loading || !inputId.trim()}
            className="sp-btn sp-btn-primary"
          >
            {loading ? "Checking…" : t.verify_credential}
          </button>
        </div>
        {!record && !error && (
          <p style={{ margin: "8px 0 0", fontSize: 12, color: "var(--sp-text-muted)" }}>
            Issue a credential on the Assess tab to auto-load it here, or paste an existing credential ID.
          </p>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="sp-card"
          style={{
            borderColor: "var(--sp-danger-border)",
            background: "var(--sp-danger-bg)",
            color: "var(--sp-danger)",
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      {record && payload && (
        <>
          <div
            className="sp-card"
            style={{
              borderColor: isCurrentlyValid ? "var(--sp-success-border)" : "var(--sp-danger-border)",
              borderLeft: isCurrentlyValid ? "5px solid var(--sp-success)" : "5px solid var(--sp-danger)",
              background: isCurrentlyValid ? "var(--sp-success-bg)" : "var(--sp-danger-bg)",
              color: isCurrentlyValid ? "var(--sp-success)" : "var(--sp-danger)",
              fontWeight: 700,
              fontSize: 14,
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
            }}
          >
            <span style={{ flexShrink: 0, marginTop: 1 }}>
              {isCurrentlyValid ? <IconCheckCircle size={20} /> : <IconAlertCircle size={20} />}
            </span>
            <div>
              {isCurrentlyValid
                ? "Ed25519 Signature Valid — Tamper-Free Credential"
                : "Signature Invalid — Payload Tampered"}
              {tampered && tamperCheck?.reason && (
                <div style={{ fontSize: 11, fontWeight: 500, marginTop: 4 }}>
                  Server check (<code>POST /api/credentials/verify-raw</code>): <code>{tamperCheck.reason}</code>
                </div>
              )}
            </div>
          </div>

          <div className="sp-card">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, marginBottom: 10, alignItems: "flex-start" }}>
              <div style={{ flex: 1, minWidth: 190 }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 6 }}>
                  <span style={{ fontSize: 13 }}>
                    Blind Handle: <strong className="sp-mono">{payload.handle}</strong> · Role:{" "}
                    <strong className="sp-mono">{payload.role_id}</strong>
                  </span>
                  <span className="sp-badge">
                    {payload.data_origin === "demo_synthetic" ? "Demo data" : "Live session"}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--sp-text-muted)", wordBreak: "break-all" }}>
                  Credential ID: <code>{payload.cred_id}</code>
                  <br />
                  Evidence Digest (SHA-256): <code>{payload.evidence_digest}</code>
                  <br />
                  Zero PII included: no name, gender, college tier, or marks.
                </div>
              </div>
              <div style={{ display: "grid", justifyItems: "center", gap: 4, maxWidth: 180 }}>
                <ScannableQr value={verifyUrl} size={110} />
                <a
                  href={verifyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="sp-mono"
                  style={{ fontSize: 10, color: "var(--sp-accent)", wordBreak: "break-all", textAlign: "center" }}
                >
                  {verifyUrl}
                </a>
                <button
                  type="button"
                  onClick={() => {
                    if (navigator.clipboard) {
                      void navigator.clipboard.writeText(verifyUrl);
                      setCopiedUrl(true);
                      setTimeout(() => setCopiedUrl(false), 1800);
                    }
                  }}
                  className="sp-btn"
                  style={{ padding: "2px 8px", fontSize: 10.5 }}
                >
                  {copiedUrl ? "Copied!" : "Copy Verify Link"}
                </button>
              </div>
            </div>

            {isLocalhostQr && (
              <div
                style={{
                  marginBottom: 8,
                  padding: "6px 9px",
                  borderRadius: 6,
                  fontSize: 11.5,
                  background: "var(--sp-warn-bg)",
                  border: "1px solid var(--sp-warn-border)",
                  color: "var(--sp-warn)",
                }}
              >
                QR currently encodes <code className="sp-mono">localhost</code> — a second phone cannot reach localhost. Enter your Vercel, tunnel, or LAN URL below.
              </div>
            )}

            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 10 }}>
              <label htmlFor="qr-base-url" style={{ fontSize: 11, color: "var(--sp-text-muted)" }}>
                QR Reachable URL (for 2nd phone):
              </label>
              <input
                id="qr-base-url"
                name="qrBaseUrl"
                className="sp-mono"
                value={qrBaseUrl}
                onChange={(e) => {
                  setQrBaseUrl(e.target.value);
                  localStorage.setItem("sp_qr_base_url", e.target.value);
                }}
                placeholder="https://your-app.vercel.app"
                style={{ flex: 1, minWidth: 180, padding: "4px 7px", fontSize: 11.5 }}
              />
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem("sp_qr_base_url");
                  setQrBaseUrl(typeof window !== "undefined" ? window.location.origin : "");
                }}
                className="sp-btn"
                style={{ padding: "4px 8px", fontSize: 11 }}
              >
                Use Current Origin
              </button>
            </div>

            <div style={{ display: "grid", gap: 8 }}>
              {payload.verified_skills.map((s) => (
                <div
                  key={s.skill_id}
                  style={{
                    borderTop: "1px solid var(--sp-border)",
                    paddingTop: 8,
                    fontSize: 13,
                  }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 6 }}>
                    <span>
                      <strong className="sp-mono">{s.skill_id}</strong> {s.name ?? ""}
                    </span>
                    <span style={{ fontSize: 12, display: "inline-flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                      <strong>{t.levels[String(s.level) as "0" | "1" | "2" | "3" | "4"]}</strong>{" "}
                      <span className="sp-badge">{s.evidence_type}</span>
                      {s.confidence === "low" && (
                        <span
                          className="sp-badge"
                          style={{
                            background: "var(--sp-warn-bg)",
                            color: "var(--sp-warn)",
                            borderColor: "var(--sp-warn-border)",
                          }}
                        >
                          {s.confidence_label ?? "Low confidence: 1 question"}
                        </span>
                      )}
                    </span>
                  </div>
                  {s.evidence_quotes && s.evidence_quotes.length > 0 && (
                    <div
                      style={{
                        marginTop: 4,
                        paddingLeft: 8,
                        borderLeft: "2px solid var(--sp-accent)",
                        fontSize: 12,
                        color: "var(--sp-text-muted)",
                      }}
                    >
                      {s.evidence_quotes.map((q, qi) => (
                        <div key={qi}>“{q}”</div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div style={{ marginTop: 14, display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button
                type="button"
                onClick={() => void toggleTamper()}
                disabled={loading}
                className="sp-btn"
                style={{
                  borderColor: tampered ? "var(--sp-success-border)" : "var(--sp-danger-border)",
                  background: tampered ? "var(--sp-success-bg)" : "var(--sp-danger-bg)",
                  color: tampered ? "var(--sp-success)" : "var(--sp-danger)",
                }}
              >
                {tampered ? t.restore_valid : t.simulate_tamper}
              </button>
              <button type="button" onClick={downloadProof} className="sp-btn">
                <IconDownload size={14} /> Download Signed Proof (.jws.json)
              </button>
            </div>
          </div>
        </>
      )}

      <div className="sp-card">
        <button
          type="button"
          onClick={() => setShowExternal((v) => !v)}
          style={{
            background: "none",
            border: "none",
            padding: 0,
            color: "var(--sp-text)",
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          {showExternal ? "▾" : "▸"} Verify External JWS (Stateless)
        </button>
        {showExternal && (
          <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
            <textarea
              id="external-jws-input"
              name="externalJws"
              aria-label="External JWS token"
              className="sp-mono"
              rows={3}
              value={externalJws}
              onChange={(e) => setExternalJws(e.target.value)}
              placeholder="Paste any compact EdDSA JWS string (eyJhbGciOiJFZERTQSIs...) to verify without database lookup"
              style={{ width: "100%", padding: 8, fontSize: 12 }}
            />
            <div>
              <button
                type="button"
                onClick={() => void verifyExternal()}
                disabled={loading || !externalJws.trim()}
                className="sp-btn sp-btn-primary"
              >
                Verify Raw JWS
              </button>
            </div>
            {externalResult && (
              <div
                style={{
                  padding: 10,
                  borderRadius: 8,
                  fontSize: 12,
                  border: externalResult.valid ? "1px solid var(--sp-success-border)" : "1px solid var(--sp-danger-border)",
                  background: externalResult.valid ? "var(--sp-success-bg)" : "var(--sp-danger-bg)",
                  color: externalResult.valid ? "var(--sp-success)" : "var(--sp-danger)",
                }}
              >
                {externalResult.valid ? (
                  <>
                    <strong>Valid Ed25519 JWS</strong>
                    <pre className="sp-mono" style={{ margin: "6px 0 0", whiteSpace: "pre-wrap", fontSize: 11 }}>
                      {JSON.stringify(externalResult.payload, null, 2)}
                    </pre>
                  </>
                ) : (
                  <>
                    <strong>Invalid JWS</strong> — <code>{externalResult.reason ?? "signature_mismatch"}</code>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
