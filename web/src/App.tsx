import { useEffect, useMemo, useState } from "react";
import { apiUrl } from "./lib/api";
import { Navbar, type Lang, type Tab } from "./components/Navbar";
import { LoopProgressBar } from "./components/LoopProgressBar";
import { LoginModal, type AuthUser, type SessionRole } from "./components/LoginModal";
import { PreferencesPanel, type TextScale, type ThemeMode } from "./components/PreferencesPanel";
import { AssessmentPage } from "./pages/AssessmentPage";
import { RoadmapPage } from "./pages/RoadmapPage";
import { VerifyPage } from "./pages/VerifyPage";
import { RecruiterPage } from "./pages/RecruiterPage";
import { FairnessPage } from "./pages/FairnessPage";

const TOKEN_KEY = "sp_session_token";
const THEME_KEY = "sp_theme";
const SCALE_KEY = "sp_text_scale";

const ROLE_TABS: Record<SessionRole, Tab[]> = {
  learner: ["assess", "roadmap", "verify"],
  recruiter: ["recruiter", "verify", "fairness"],
  judge: ["assess", "roadmap", "verify", "recruiter", "fairness"],
};

function parseRoute(pathname: string): { tab: Tab; credId: string | null } {
  const verifyMatch = pathname.match(/^\/verify\/([^/]+)\/?$/);
  if (verifyMatch) {
    return { tab: "verify", credId: decodeURIComponent(verifyMatch[1]) };
  }
  const clean = pathname.replace(/^\/+|\/+$/g, "");
  if (clean === "roadmap" || clean === "verify" || clean === "recruiter" || clean === "fairness" || clean === "assess") {
    return { tab: clean, credId: null };
  }
  return { tab: "assess", credId: null };
}

export default function App() {
  const initialRoute = useMemo(
    () => parseRoute(typeof window !== "undefined" ? window.location.pathname : "/"),
    []
  );

  const [tab, setTab] = useState<Tab>(initialRoute.tab);
  const [issuedCredId, setIssuedCredId] = useState<string | null>(initialRoute.credId);
  const [lang, setLang] = useState<Lang>(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("sp_lang") : null;
    return saved === "kn" || saved === "hi" ? saved : "en";
  });
  const [learnerId, setLearnerId] = useState("L001");
  const [roleId, setRoleId] = useState("J01");
  const [weeklyHours, setWeeklyHours] = useState(6);
  const [lowDataOnly, setLowDataOnly] = useState(true);

  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem(THEME_KEY) : null;
    return saved === "dark" ? "dark" : "light";
  });
  const [textScale, setTextScale] = useState<TextScale>(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem(SCALE_KEY) : null;
    return saved === "large" ? "large" : "standard";
  });

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [engineLabel, setEngineLabel] = useState("Rubric Engine: Checking…");

  // Sync theme & text scale attributes on <html>
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.scale = textScale;
    localStorage.setItem(SCALE_KEY, textScale);
  }, [textScale]);

  useEffect(() => {
    localStorage.setItem("sp_lang", lang);
  }, [lang]);

  // Listen to browser back/forward for /verify/:id and tab routes
  useEffect(() => {
    const onPopState = () => {
      const next = parseRoute(window.location.pathname);
      setTab(next.tab);
      if (next.credId) setIssuedCredId(next.credId);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Load health status & restore blind session token if present
  useEffect(() => {
    fetch(apiUrl("/api/health"))
      .then((r) => r.json())
      .then((d) =>
        setEngineLabel(
          d.llmConfigured ? "Rubric Engine: Live LLM" : "Rubric Engine: Deterministic"
        )
      )
      .catch(() => setEngineLabel("API Offline"));

    const savedToken = localStorage.getItem(TOKEN_KEY);
    if (!savedToken) {
      // Never block public /verify/:id behind login; otherwise show blind login modal
      if (initialRoute.tab !== "verify") {
        setAuthModalOpen(true);
      }
      return;
    }

    fetch(apiUrl("/api/auth/me"), {
      headers: { Authorization: `Bearer ${savedToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.authenticated && data.user) {
          applyUserSession(data.user as AuthUser, false);
        } else {
          localStorage.removeItem(TOKEN_KEY);
          if (initialRoute.tab !== "verify") setAuthModalOpen(true);
        }
      })
      .catch(() => {
        if (initialRoute.tab !== "verify") setAuthModalOpen(true);
      });
  }, [initialRoute.tab]);

  function applyUserSession(nextUser: AuthUser, redirectToRoleHome = true) {
    setUser(nextUser);
    if (nextUser.learnerId) setLearnerId(nextUser.learnerId);
    if (nextUser.preferences) {
      setRoleId(nextUser.preferences.targetRole);
      setWeeklyHours(nextUser.preferences.weeklyHours);
      setLowDataOnly(nextUser.preferences.lowDataOnly);
      setLang(nextUser.preferences.preferredLanguage);
    }
    if (redirectToRoleHome) {
      const allowed = ROLE_TABS[nextUser.role];
      if (!allowed.includes(tab)) {
        const homeTab = allowed[0];
        setTab(homeTab);
        window.history.replaceState(null, "", `/${homeTab}`);
      }
    }
  }

  function handleAuthenticated(token: string, nextUser: AuthUser) {
    localStorage.setItem(TOKEN_KEY, token);
    setAuthModalOpen(false);
    applyUserSession(nextUser, true);
  }

  function handleSignOut() {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
    setPrefsOpen(false);
    setAuthModalOpen(true);
  }

  function navigateTab(nextTab: Tab, credIdOverride?: string) {
    setTab(nextTab);
    if (nextTab === "verify" && (credIdOverride ?? issuedCredId)) {
      const cid = credIdOverride ?? issuedCredId!;
      window.history.pushState(null, "", `/verify/${encodeURIComponent(cid)}`);
    } else {
      window.history.pushState(null, "", `/${nextTab}`);
    }
  }

  async function persistPrefs(patch: {
    preferredLanguage?: Lang;
    weeklyHours?: number;
    targetRole?: string;
    lowDataOnly?: boolean;
  }) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return;
    await fetch(apiUrl("/api/auth/preferences"), {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    }).catch(() => {});
  }

  const allowedTabs: Tab[] = user
    ? ROLE_TABS[user.role]
    : initialRoute.tab === "verify"
      ? ["verify"]
      : ROLE_TABS.judge;

  return (
    <main className="sp-shell">
      <Navbar
        activeTab={tab}
        allowedTabs={allowedTabs}
        onTabChange={(next) => navigateTab(next)}
        lang={lang}
        onLangChange={(l) => {
          setLang(l);
          void persistPrefs({ preferredLanguage: l });
        }}
        engineLabel={engineLabel}
        user={user}
        prefsOpen={prefsOpen}
        onTogglePrefs={() => setPrefsOpen((v) => !v)}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={handleSignOut}
      />

      <LoopProgressBar
        activeTab={tab}
        allowedTabs={allowedTabs}
        onNavigate={(next) => navigateTab(next)}
      />

      <PreferencesPanel
        open={prefsOpen}
        onClose={() => setPrefsOpen(false)}
        roleId={roleId}
        onRoleChange={(r) => {
          setRoleId(r);
          void persistPrefs({ targetRole: r });
        }}
        weeklyHours={weeklyHours}
        onWeeklyHoursChange={(h) => {
          setWeeklyHours(h);
          void persistPrefs({ weeklyHours: h });
        }}
        lowDataOnly={lowDataOnly}
        onLowDataChange={(v) => {
          setLowDataOnly(v);
          void persistPrefs({ lowDataOnly: v });
        }}
        lang={lang}
        onLangChange={(l) => {
          setLang(l);
          void persistPrefs({ preferredLanguage: l });
        }}
        theme={theme}
        onThemeChange={setTheme}
        textScale={textScale}
        onTextScaleChange={setTextScale}
      />

      {tab === "assess" && (
        <AssessmentPage
          learnerId={learnerId}
          setLearnerId={setLearnerId}
          roleId={roleId}
          setRoleId={(r) => {
            setRoleId(r);
            void persistPrefs({ targetRole: r });
          }}
          lang={lang}
          onLangChange={(l) => {
            setLang(l);
            void persistPrefs({ preferredLanguage: l });
          }}
          onIssued={(cred) => {
            setIssuedCredId(cred.id);
            navigateTab("verify", cred.id);
          }}
        />
      )}

      {tab === "roadmap" && (
        <RoadmapPage
          learnerId={learnerId}
          roleId={roleId}
          lang={lang}
          weeklyHours={weeklyHours}
          lowDataOnly={lowDataOnly}
        />
      )}

      {tab === "verify" && (
        <VerifyPage credentialId={issuedCredId} lang={lang} />
      )}

      {tab === "recruiter" && <RecruiterPage />}

      {tab === "fairness" && <FairnessPage lang={lang} />}

      <LoginModal
        open={authModalOpen}
        canClose={Boolean(user) || initialRoute.tab === "verify"}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </main>
  );
}
