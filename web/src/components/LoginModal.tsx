import React, { useState } from "react";
import { apiUrl } from "../lib/api";
import { IconShield } from "./Icons";
import type { Lang } from "./Navbar";

export type SessionRole = "learner" | "recruiter" | "judge";

export type AuthUser = {
  role: SessionRole;
  learnerId: string | null;
  handle: string;
  dataOrigin: "synthetic_seed" | "live_session" | "demo";
  preferences: {
    preferredLanguage: Lang;
    weeklyHours: number;
    targetRole: string;
    lowDataOnly: boolean;
  };
};

type AuthTab = "learner" | "register" | "recruiter";

const ROLES = [
  { id: "J01", label: "J01 · Junior Software Developer" },
  { id: "J02", label: "J02 · Web Developer (trainee)" },
  { id: "J03", label: "J03 · Data Analyst (junior)" },
  { id: "J04", label: "J04 · QA Tester" },
  { id: "J05", label: "J05 · IT Support Executive" },
  { id: "J06", label: "J06 · Tech Support Associate" },
  { id: "J07", label: "J07 · Business Analyst (trainee)" },
  { id: "J08", label: "J08 · Backend Trainee" },
];

export const LoginModal: React.FC<{
  open: boolean;
  canClose: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: AuthUser) => void;
}> = ({ open, canClose, onClose, onAuthenticated }) => {
  const [authTab, setAuthTab] = useState<AuthTab>("learner");
  const [identifier, setIdentifier] = useState("L001");
  const [pin, setPin] = useState("1234");
  const [regPin, setRegPin] = useState("");
  const [regLang, setRegLang] = useState<Lang>("en");
  const [regHours, setRegHours] = useState(8);
  const [regRole, setRegRole] = useState("J01");
  const [regLowData, setRegLowData] = useState(true);
  const [recPin, setRecPin] = useState("2026");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function doLogin(body: Record<string, unknown>) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl("/api/auth/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.hint ?? data.error ?? "Authentication failed");
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  async function doRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{4}$/.test(regPin)) {
      setError("Choose a 4-digit numeric PIN (e.g. 4821).");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl("/api/auth/register"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: regPin,
          preferredLanguage: regLang,
          weeklyHours: regHours,
          targetRole: regRole,
          lowDataOnly: regLowData,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Registration failed");
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError("Network error while creating blind profile.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Blind Role Sign In"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        background: "rgba(9, 9, 11, 0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 12,
      }}
    >
      <div className="sp-card" style={{ width: "100%", maxWidth: 440, padding: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: 7,
                background: "var(--sp-primary)",
                color: "var(--sp-primary-text)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <IconShield size={15} />
            </span>
            <div>
              <strong style={{ fontSize: 15 }}>Blind Role Access</strong>
              <div style={{ fontSize: 11, color: "var(--sp-text-muted)" }}>
                Zero PII collected: no name, college, or marks.
              </div>
            </div>
          </div>
          {canClose && (
            <button type="button" onClick={onClose} className="sp-btn" style={{ padding: "4px 8px", fontSize: 11 }}>
              Close
            </button>
          )}
        </div>

        <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          {([
            ["learner", "Learner Sign In"],
            ["register", "New Blind Profile"],
            ["recruiter", "Recruiter Sign In"],
          ] as [AuthTab, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setAuthTab(id);
                setError(null);
              }}
              className={`sp-btn ${authTab === id ? "sp-btn-primary" : ""}`}
              style={{ flex: 1, fontSize: 11.5, padding: "6px 8px" }}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            style={{
              marginBottom: 10,
              padding: "8px 10px",
              borderRadius: 8,
              fontSize: 12,
              background: "var(--sp-danger-bg)",
              color: "var(--sp-danger)",
              border: "1px solid var(--sp-danger-border)",
            }}
          >
            {error}
          </div>
        )}

        {authTab === "learner" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void doLogin({ role: "learner", identifier, pin });
            }}
            style={{ display: "grid", gap: 10 }}
          >
            <label htmlFor="auth-learner-id" style={{ fontSize: 12, fontWeight: 600 }}>
              Blind ID or Handle
              <input
                id="auth-learner-id"
                name="identifier"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="L001 or CAND-001"
                style={{ width: "100%", padding: "7px 9px", marginTop: 4, fontSize: 13 }}
              />
            </label>
            <label htmlFor="auth-learner-pin" style={{ fontSize: 12, fontWeight: 600 }}>
              4-Digit PIN (demo learners: 1234)
              <input
                id="auth-learner-pin"
                name="pin"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                style={{ width: "100%", padding: "7px 9px", marginTop: 4, fontSize: 13 }}
              />
            </label>
            <button type="submit" disabled={loading} className="sp-btn sp-btn-primary">
              {loading ? "Signing in…" : "Sign In as Learner"}
            </button>
          </form>
        )}

        {authTab === "register" && (
          <form onSubmit={(e) => void doRegister(e)} style={{ display: "grid", gap: 10 }}>
            <label htmlFor="reg-pin" style={{ fontSize: 12, fontWeight: 600 }}>
              Choose 4-Digit PIN (scrypt-hashed, no email/name)
              <input
                id="reg-pin"
                name="regPin"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={regPin}
                onChange={(e) => setRegPin(e.target.value.replace(/\D/g, ""))}
                placeholder="e.g. 4821"
                style={{ width: "100%", padding: "7px 9px", marginTop: 4, fontSize: 13 }}
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <label htmlFor="reg-lang" style={{ fontSize: 12, fontWeight: 600 }}>
                Language
                <select
                  id="reg-lang"
                  name="regLang"
                  value={regLang}
                  onChange={(e) => setRegLang(e.target.value as Lang)}
                  style={{ width: "100%", padding: "7px 8px", marginTop: 4, fontSize: 12.5 }}
                >
                  <option value="en">English</option>
                  <option value="kn">ಕನ್ನಡ (Kannada)</option>
                  <option value="hi">हिन्दी (Hindi)</option>
                </select>
              </label>
              <label htmlFor="reg-hours" style={{ fontSize: 12, fontWeight: 600 }}>
                Weekly Hours ({regHours}h)
                <input
                  id="reg-hours"
                  name="regHours"
                  type="range"
                  min={4}
                  max={20}
                  value={regHours}
                  onChange={(e) => setRegHours(Number(e.target.value))}
                  style={{ width: "100%", marginTop: 10 }}
                />
              </label>
            </div>
            <label htmlFor="reg-role" style={{ fontSize: 12, fontWeight: 600 }}>
              Target Job Role
              <select
                id="reg-role"
                name="regRole"
                value={regRole}
                onChange={(e) => setRegRole(e.target.value)}
                style={{ width: "100%", padding: "7px 8px", marginTop: 4, fontSize: 12.5 }}
              >
                {ROLES.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </label>
            <label htmlFor="reg-lowdata" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
              <input
                id="reg-lowdata"
                name="regLowData"
                type="checkbox"
                checked={regLowData}
                onChange={(e) => setRegLowData(e.target.checked)}
              />
              Prefer low-bandwidth free resources
            </label>
            <button type="submit" disabled={loading} className="sp-btn sp-btn-primary">
              {loading ? "Creating…" : "Create Blind Profile"}
            </button>
          </form>
        )}

        {authTab === "recruiter" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void doLogin({ role: "recruiter", pin: recPin });
            }}
            style={{ display: "grid", gap: 10 }}
          >
            <label htmlFor="rec-pin" style={{ fontSize: 12, fontWeight: 600 }}>
              Recruiter Access PIN (demo PIN: 2026)
              <input
                id="rec-pin"
                name="recPin"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={recPin}
                onChange={(e) => setRecPin(e.target.value)}
                style={{ width: "100%", padding: "7px 9px", marginTop: 4, fontSize: 13 }}
              />
            </label>
            <button type="submit" disabled={loading} className="sp-btn sp-btn-primary">
              {loading ? "Signing in…" : "Sign In as Blind Recruiter"}
            </button>
          </form>
        )}

        <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--sp-border)" }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: "var(--sp-text-muted)", marginBottom: 6 }}>
            1-Click Demo Access
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <button
              type="button"
              disabled={loading}
              onClick={() => void doLogin({ role: "learner", identifier: "L001", demo: true })}
              className="sp-btn sp-btn-accent"
              style={{ flex: 1, fontSize: 11.5 }}
            >
              Demo Learner (CAND-001)
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void doLogin({ role: "recruiter", demo: true })}
              className="sp-btn"
              style={{ flex: 1, fontSize: 11.5 }}
            >
              Demo Recruiter
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void doLogin({ role: "judge", identifier: "L001", demo: true })}
              className="sp-btn sp-btn-primary"
              style={{ width: "100%", fontSize: 11.5 }}
            >
              Judge View (All 5 Tabs)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
