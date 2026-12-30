import { translate, language, setLanguage } from "./i18n.js";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "./api";
import { ThemeToggle } from "./components/ThemeToggle";
import { Wordmark } from "./components/Wordmark";
import { FeatureSetupDialog } from "./components/FeatureSetupDialog";
import { FeatureTip } from "./components/FeatureTip";
import { featureCatalog } from "./utils/featureCatalog";
import { featureTips } from "./utils/featureTips";
import { useTipPreferences } from "./utils/useTipPreferences";
import { getImportParams, getImportPath } from "./utils/importNavigation";
import { AuthView } from "./views/AuthView";
import { OverviewView } from "./views/OverviewView";
import { HoldingsView } from "./views/HoldingsView";
import { ChequingView } from "./views/ChequingView";
import { PaychecksView } from "./views/PaychecksView";
import { CreditCardView } from "./views/CreditCardView";
import { TfsaView } from "./views/TfsaView";
import { RrspView } from "./views/RrspView";
import { FhsaView } from "./views/FhsaView";
import { AcbView } from "./views/AcbView";
import { NetWorthView } from "./views/NetWorthView";
import { RetirementView } from "./views/RetirementView";
import { ImportWizardView } from "./views/ImportWizardView";
import { SettingsView } from "./views/SettingsView";
import { AdminUsersView } from "./views/AdminUsersView";

import {
  PieChart,
  Layers,
  TrendingUp,
  Wallet,
  Banknote,
  CreditCard,
  ShieldCheck,
  Building,
  Home,
  LineChart,
  Compass,
  UploadCloud,
  Sliders,
  Users,
} from "lucide-react";

const APP_VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : (window.__APP_VERSION__ || "1.0.0");

function getViewPath(view, params) {
  if (view === "overview") return "/";
  if (view === "admin") return "/app-admin";
  if (view === "acb" && params.symbol) return `/security/${params.symbol}`;
  if (view === "import") return getImportPath(params);
  return `/${view}`;
}

function LanguagePicker({ className }) {
  return (
    <select className={className} aria-label="Language / Langue" value={language}
      onChange={(event) => setLanguage(event.target.value)}>
      <option value="en" lang="en">English</option>
      <option value="fr" lang="fr">Français</option>
    </select>
  );
}

export function App() {
  const [ready, setReady] = useState(false);
  const [hasUsers, setHasUsers] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [currentView, setCurrentView] = useState("overview");
  const [viewParams, setViewParams] = useState({});
  const contentRef = useRef(null);
  const tips = useTipPreferences(currentUser?.id);
  const viewPath = getViewPath(currentView, viewParams);

  useLayoutEffect(() => {
    if (!contentRef.current) return;
    contentRef.current.scrollTop = 0;
    // On narrow screens the document or body scrolls instead of the content panel.
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [viewPath, ready]);

  const [features, setFeatures] = useState(() => Object.fromEntries(
    featureCatalog.map(({ key }) => [key, true]),
  ));

  const getInitialViewFromPath = () => {
    const path = window.location.pathname.replace(/^\/|\/$/g, "");
    if (!path) return "overview";
    if (path === "holdings") return "holdings";
    if (path === "chequing") return "chequing";
    if (path === "paychecks") return "paychecks";
    if (path === "credit-card") return "credit-card";
    if (path === "tfsa") return "tfsa";
    if (path === "rrsp") return "rrsp";
    if (path === "fhsa") return "fhsa";
    if (path === "retirement") return "retirement";
    if (path === "acb") return "acb";
    if (path.startsWith("security/")) {
      const sym = path.replace("security/", "");
      return { view: "acb", params: { symbol: sym } };
    }
    if (path === "net-worth") return "net-worth";
    if (path === "import") {
      return { view: "import", params: getImportParams(window.location.search) };
    }
    if (path === "app-admin") return "admin";
    if (path === "settings") return "settings";
    return "overview";
  };

  const navigateTo = (viewName, params = {}) => {
    setCurrentView(viewName);
    setViewParams(params);

    const path = getViewPath(viewName, params);
    if (window.location.pathname + window.location.search !== path) {
      window.history.pushState({ view: viewName, params }, "", path);
    }
  };

  const importAction = (category = "auto") => features.imports
    ? (options = {}) => navigateTo("import", { category, ...options })
    : undefined;

  useEffect(() => {
    const handlePopState = () => {
      const init = getInitialViewFromPath();
      if (typeof init === "string") {
        setCurrentView(init);
        setViewParams({});
      } else {
        setCurrentView(init.view);
        setViewParams(init.params || {});
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const bootstrap = async () => {
    setReady(false);
    try {
      const setupCheck = await api.auth.checkSetup();
      setHasUsers(setupCheck.has_users);

      if (setupCheck.has_users) {
        try {
          const user = await api.auth.me();
          setCurrentUser(user);
          // Load features
          const featRes = await api.settings.getFeatures();
          if (featRes?.features) setFeatures(featRes.features);

          const init = getInitialViewFromPath();
          if (typeof init === "string") {
            setCurrentView(init);
          } else {
            setCurrentView(init.view);
            setViewParams(init.params);
          }
        } catch {
          setCurrentUser(null);
        }
      }
    } catch {
      // Offline or network error
    } finally {
      setReady(true);
    }
  };

  useEffect(() => {
    bootstrap();
  }, []);

  const handleLogout = async () => {
    try {
      await api.auth.logout();
    } finally {
      setCurrentUser(null);
      navigateTo("overview");
    }
  };

  const completeFeatureSetup = async (selectedFeatures) => {
    const { features: saved } = await api.settings.updateFeatures(selectedFeatures, { completeOnboarding: true });
    setFeatures(saved);
    setCurrentUser((user) => ({ ...user, needs_feature_setup: false }));
  };

  if (!ready) {
    return <div className="loading">{translate("Connecting to FinGlass...")}</div>;
  }

  if (!currentUser) {
    return (
      <>
        <LanguagePicker className="auth-language" />
        <ThemeToggle className="auth-theme-toggle" />
        <AuthView
          hasUsers={hasUsers}
          onAuthenticated={(user) => {
            setCurrentUser(user);
            bootstrap();
          }}
        />
      </>
    );
  }

  const tipId = currentView === "import" && viewParams.tab === "backup" ? "backup" : currentView;
  const currentTip = featureTips[tipId];
  const showTip = currentTip && !currentUser.needs_feature_setup && (currentView !== "admin" || currentUser.is_superuser)
    && tips.dismissed && !tips.dismissed.includes(tipId);

  return (
    <div className="app-shell">
      {/* Sidebar Navigation */}
      <aside>
        <div className="sidebar-brand-row">
          <Wordmark version={APP_VERSION} />
          <ThemeToggle />
        </div>

        <div className="signal" style={{ marginTop: "0.75rem" }}>
          <span aria-hidden="true"></span> {translate("Private workspace")}
        </div>

        <LanguagePicker className="sidebar-language" />
        <nav>
          <div className="nav-category">{translate("PORTFOLIO")}</div>
          <button
            type="button"
            className={currentView === "overview" ? "selected" : ""}
            onClick={() => navigateTo("overview")}
          >
            <PieChart size={17} /> {translate("Overview")}
          </button>

          {features.holdings_overview && (
            <button
              type="button"
              className={currentView === "holdings" ? "selected" : ""}
              onClick={() => navigateTo("holdings")}
            >
              <Layers size={17} /> {translate("Holdings & Assets")}
            </button>
          )}

          {features.acb_tracker && (
            <button
              type="button"
              className={currentView === "acb" ? "selected" : ""}
              onClick={() => navigateTo("acb")}
            >
              <TrendingUp size={17} /> {translate("Capital Gains (ACB)")}
            </button>
          )}

          {(features.chequing_tracker || features.credit_card || features.paycheck_tracker) && (
            <div className="nav-category">{translate("BANKING & CASH FLOW")}</div>
          )}

          {features.paycheck_tracker && (
            <button
              type="button"
              className={currentView === "paychecks" ? "selected" : ""}
              onClick={() => navigateTo("paychecks")}
            >
              <Banknote size={17} /> {translate("Paychecks")}
            </button>
          )}

          {features.chequing_tracker && (
            <button
              type="button"
              className={currentView === "chequing" ? "selected" : ""}
              onClick={() => navigateTo("chequing")}
            >
              <Wallet size={17} /> {translate("Chequing & Cash Flow")}
            </button>
          )}

          {features.credit_card && (
            <button
              type="button"
              className={currentView === "credit-card" ? "selected" : ""}
              onClick={() => navigateTo("credit-card")}
            >
              <CreditCard size={17} /> {translate("Credit Cards & Spend")}
            </button>
          )}

          {(features.tfsa_tracker || features.rrsp_tracker || features.fhsa_tracker) && (
            <div className="nav-category">{translate("CRA TAX SHELTERS")}</div>
          )}

          {features.tfsa_tracker && (
            <button
              type="button"
              className={currentView === "tfsa" ? "selected" : ""}
              onClick={() => navigateTo("tfsa")}
            >
              <ShieldCheck size={17} /> {translate("TFSA (Tax-Free Room)")}
            </button>
          )}

          {features.rrsp_tracker && (
            <button
              type="button"
              className={currentView === "rrsp" ? "selected" : ""}
              onClick={() => navigateTo("rrsp")}
            >
              <Building size={17} /> {translate("RRSP (Tax Deduction)")}
            </button>
          )}

          {features.fhsa_tracker && (
            <button
              type="button"
              className={currentView === "fhsa" ? "selected" : ""}
              onClick={() => navigateTo("fhsa")}
            >
              <Home size={17} /> {translate("FHSA (First Home)")}
            </button>
          )}

          {features.retirement_planner && (
            <>
              <div className="nav-category">{translate("RETIREMENT PLANNING")}</div>
              <button
                type="button"
                className={currentView === "retirement" ? "selected" : ""}
                onClick={() => navigateTo("retirement")}
              >
                <Compass size={17} /> {translate("Retirement Plan")}
              </button>
            </>
          )}

          <div className="nav-category">{translate("PLANNING & TOOLS")}</div>
          {features.net_worth && (
            <button
              type="button"
              className={currentView === "net-worth" ? "selected" : ""}
              onClick={() => navigateTo("net-worth")}
            >
              <LineChart size={17} /> {translate("Net Worth Tracker")}
            </button>
          )}

          {features.imports && (
            <button
              type="button"
              className={currentView === "import" ? "selected" : ""}
              onClick={() => navigateTo("import")}
            >
              <UploadCloud size={17} /> {translate("Import data")}
            </button>
          )}

          <button
            type="button"
            className={currentView === "settings" ? "selected" : ""}
            onClick={() => navigateTo("settings")}
          >
            <Sliders size={17} /> {translate("Settings & Features")}
          </button>

          {currentUser.is_superuser && (
            <button
              type="button"
              className={currentView === "admin" ? "selected" : ""}
              onClick={() => navigateTo("admin")}
            >
              <Users size={17} /> {translate("Admin Control")}
            </button>
          )}
        </nav>

        {/* Account Info Footer */}
        <div className="account">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>{currentUser.username}</strong>
            <span className={`status ${currentUser.is_superuser ? "positive" : "info"}`} style={{ fontSize: "9px" }}>
              {currentUser.is_superuser ? translate("Admin") : translate("Member")}
            </span>
          </div>
          <small>{currentUser.is_superuser ? translate("Superuser Access") : translate("Standard User")}</small>
          <div className="account-actions">
            <button
              type="button"
              className="link"
              onClick={() => navigateTo("settings")}
              style={{ padding: 0 }}
            >
              {translate("Settings")}
            </button>
            <span style={{ color: "var(--border-panel)" }}>·</span>
            <button
              type="button"
              className="link destructive"
              onClick={handleLogout}
              style={{ padding: 0 }}
            >
              {translate("Sign Out")}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <section className="content" ref={contentRef}>
        {showTip && (
          <FeatureTip key={tipId} tip={currentTip} busy={tips.busy} onDismiss={() => tips.dismiss(tipId)} />
        )}
        {currentView === "overview" && <OverviewView features={features} onNavigate={navigateTo} onImport={importAction()} />}
        {currentView === "holdings" && <HoldingsView onNavigate={navigateTo} onImport={importAction("holdings")} />}
        {currentView === "chequing" && <ChequingView key={currentUser.id} onImport={importAction("chequing")} />}
        {currentView === "paychecks" && (
          <PaychecksView onImport={importAction("paychecks")} />
        )}
        {currentView === "credit-card" && <CreditCardView key={currentUser.id} onImport={importAction("credit")} />}
        {currentView === "tfsa" && <TfsaView onImport={importAction("tfsa")} />}
        {currentView === "rrsp" && <RrspView onImport={importAction("rrsp")} />}
        {currentView === "fhsa" && <FhsaView onImport={importAction("fhsa")} />}
        {currentView === "retirement" && <RetirementView key={currentUser.id} />}
        {currentView === "acb" && <AcbView initialSymbol={viewParams?.symbol} onImport={importAction("acb")} />}
        {currentView === "net-worth" && <NetWorthView />}
        {currentView === "import" && (
          <ImportWizardView
            key={getImportPath({ ...viewParams, tab: undefined })}
            initialCategory={viewParams.category}
            initialTab={viewParams.tab}
            initialAccountLabel={viewParams.accountLabel}
            initialCardLabel={viewParams.cardLabel}
            onNavigate={navigateTo}
          />
        )}
        {currentView === "settings" && (
          <SettingsView
            user={currentUser}
            features={features}
            onFeaturesChanged={setFeatures}
            onResetTips={tips.reset}
            tipsBusy={tips.busy}
          />
        )}
        {currentView === "admin" && <AdminUsersView currentUser={currentUser} />}

        <footer className="app-version">
          {translate("FinGlass v")}{APP_VERSION} {translate("· Canadian Personal Wealth Intelligence")}
        </footer>
      </section>
      {currentUser.needs_feature_setup && (
        <FeatureSetupDialog key={currentUser.id} features={features} onComplete={completeFeatureSetup} />
      )}
    </div>
  );
}

