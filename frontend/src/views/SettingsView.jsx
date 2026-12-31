import { translate } from "../i18n.js";
import React, { useState } from "react";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { Lock, RotateCcw } from "lucide-react";
import { featureGroups } from "../utils/featureCatalog";

const appVersion = typeof __APP_VERSION__ === "undefined" ? globalThis.window?.__APP_VERSION__ ?? "—" : __APP_VERSION__;

export function SettingsView({ user, features, onFeaturesChanged, onResetTips, tipsBusy }) {
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();
  const [savingFeature, setSavingFeature] = useState(false);
  const [tipsMessage, setTipsMessage] = useState(null);
  const [resettingTips, setResettingTips] = useState(false);

  // Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordNotice, setPasswordNotice] = useActionNotice();
  const [passwordError, setPasswordError] = useState("");
  const [passwordLoading, setPasswordLoading] = useState(false);

  const handleToggleFeature = async (key) => {
    if (savingFeature) return;
    setSavingFeature(true);
    setError("");
    setNotice("");
    try {
      const res = await api.settings.updateFeatures({ [key]: !features[key] });
      onFeaturesChanged?.(res.features);
      setNotice(translate("Feature preferences saved."));
    } catch (err) {
      setError(err.message || translate("Failed to save feature setting."));
    } finally {
      setSavingFeature(false);
    }
  };

  const handleResetTips = async () => {
    setResettingTips(true);
    setTipsMessage(null);
    try {
      await onResetTips();
      setTipsMessage({ text: translate("Tips reset. Use the Tips button on any feature page to open its tip.") });
    } catch (err) {
      setTipsMessage({ text: err.message || translate("Couldn’t reset tips. Try again."), error: true });
    } finally {
      setResettingTips(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordError("");
    setPasswordNotice("");

    if (newPassword.length < 8) {
      setPasswordError(translate("New password must be at least 8 characters."));
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError(translate("New passwords do not match."));
      return;
    }

    setPasswordLoading(true);
    try {
      await api.auth.changePassword(currentPassword, newPassword);
      setPasswordNotice(translate("Password changed."));
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setPasswordError(err.message || translate("Failed to change password."));
    } finally {
      setPasswordLoading(false);
    }
  };

  return (
    <div className="settings-view">
      <header>
        <h1>{translate("Settings & Preferences")}</h1>
      </header>

      {error && <div className="error-banner" role="alert" style={{ marginBottom: "1rem" }}>{error}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {/* Feature Flags Grid */}
      <section className="panel">
        <div className="panel-header">
          <h2>{translate("Features")}</h2>
        </div>
        <p className="fine" style={{ marginBottom: "1.25rem" }}>
          {translate("Choose which features appear in the sidebar and on your Overview.")}
        </p>

        {featureGroups.map(group => (
          <fieldset key={group.label} aria-busy={savingFeature}>
            <legend>{group.label}</legend>
            <div className="settings-tools">
              {group.features.map(({ key, label, desc }) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={Boolean(features[key])}
                    disabled={savingFeature}
                    aria-labelledby={`setting-${key}`}
                    aria-describedby={`hint-${key}`}
                    onChange={() => handleToggleFeature(key)}
                  />
                  <span>
                    <strong id={`setting-${key}`}>{label}</strong>
                    <span id={`hint-${key}`} className="fine">{desc}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </section>

      <section className="panel stack" aria-labelledby="tips-settings-heading">
        <div className="panel-header">
          <h2 id="tips-settings-heading">{translate("Feature tips")}</h2>
        </div>
        <p className="fine">{translate("Restore the Tips button on pages where you dismissed the tip.")}</p>
        <button type="button" className="secondary" style={{ justifySelf: "start" }} disabled={tipsBusy || resettingTips} onClick={handleResetTips}>
          <RotateCcw size={15} aria-hidden="true" />
          {resettingTips ? translate("Resetting tips…") : translate("Reset all tips")}
        </button>
        {tipsMessage && (
          <p className={tipsMessage.error ? "error-banner" : "fine"} role={tipsMessage.error ? "alert" : "status"}>
            {tipsMessage.text}
          </p>
        )}
      </section>

      {/* Security & Password */}
      <section className="panel">
        <div className="panel-header">
          <h2>{translate("Security & Password")}</h2>
        </div>

        <form onSubmit={handleChangePassword} className="stack">
          <ActionNotice notice={passwordNotice} onDismiss={() => setPasswordNotice("")} />
          {passwordError && <div className="error-banner" role="alert">{passwordError}</div>}
          <label>
            {translate("Current Password")}
            <input
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••••••"
            />
          </label>

          <label>
            {translate("New Password")}
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={translate("At least 8 characters")}
            />
          </label>

          <label>
            {translate("Confirm New Password")}
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••••••"
            />
          </label>

          <button type="submit" disabled={passwordLoading} style={{ justifySelf: "start" }}>
            <Lock size={15} />
            {passwordLoading ? translate("Updating...") : translate("Update Password")}
          </button>
        </form>
      </section>

      {/* Instance Information */}
      <section className="panel">
        <div className="panel-header">
          <h2>{translate("System Information")}</h2>
        </div>
        <div className="settings-information">
          <div>
            <span className="fine">{translate("Authenticated User:")}</span>
            <strong>{user?.username}</strong>
          </div>
          <div>
            <span className="fine">{translate("User Role:")}</span>
            <span className={`status ${user?.is_superuser ? "positive" : "info"}`}>
              {user?.is_superuser ? translate("Superadministrator") : translate("Member")}
            </span>
          </div>
          <div>
            <span className="fine">{translate("Application Engine:")}</span>
            <span className="mono">{translate("FinGlass v{version} (Vite + React)", { version: appVersion })}</span>
          </div>
          <div>
            <span className="fine">{translate("Target Jurisdiction:")}</span>
            <span>{translate("Canada (CAD / CRA Tax Rules)")}</span>
          </div>
        </div>
      </section>
    </div>
  );
}

