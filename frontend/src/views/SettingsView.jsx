import React, { useState } from "react";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { Lock, RotateCcw } from "lucide-react";
import { featureCatalog } from "../utils/featureCatalog";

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
  const [passwordLoading, setPasswordLoading] = useState(false);

  const handleToggleFeature = async (key) => {
    if (savingFeature) return;
    setSavingFeature(true);
    setError("");
    setNotice("");
    try {
      const res = await api.settings.updateFeatures({ [key]: !features[key] });
      onFeaturesChanged?.(res.features);
      setNotice("Feature preferences saved.");
    } catch (err) {
      setError(err.message || "Failed to save feature setting.");
    } finally {
      setSavingFeature(false);
    }
  };

  const handleResetTips = async () => {
    setResettingTips(true);
    setTipsMessage(null);
    try {
      await onResetTips();
      setTipsMessage({ text: "Tips reset. Use the Tips button on any feature page to open its tip." });
    } catch (err) {
      setTipsMessage({ text: err.message || "Couldn’t reset tips. Try again.", error: true });
    } finally {
      setResettingTips(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");

    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    setPasswordLoading(true);
    try {
      await api.auth.changePassword(currentPassword, newPassword);
      setNotice("Password changed.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err.message || "Failed to change password.");
    } finally {
      setPasswordLoading(false);
    }
  };

  return (
    <div>
      <header>
        <p className="eyebrow">SYSTEM & SECURITY CONFIGURATION</p>
        <h1>Settings & Preferences</h1>
        <p>Choose your FinGlass features and manage your password.</p>
      </header>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {/* Feature Flags Grid */}
      <section className="panel">
        <div className="panel-header">
          <h3>Features</h3>
        </div>
        <p className="fine" style={{ marginBottom: "1.25rem" }}>
          Choose which features appear in the sidebar and on your Overview.
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "0.85rem" }}>
          {featureCatalog.map((f) => (
            <label
              key={f.key}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "0.85rem",
                padding: "1rem",
                borderRadius: "10px",
                background: features[f.key] ? "var(--accent-soft)" : "var(--bg-subtle)",
                border: features[f.key] ? "1px solid var(--border-panel)" : "1px solid var(--border-input)",
                cursor: savingFeature ? "wait" : "pointer",
                transition: "all 0.15s ease",
              }}
            >
              <input
                type="checkbox"
                checked={Boolean(features[f.key])}
                disabled={savingFeature}
                onChange={() => handleToggleFeature(f.key)}
                style={{ marginTop: "0.25rem", width: "auto", accentColor: "var(--accent)" }}
              />
              <div style={{ display: "grid", gap: "0.15rem" }}>
                <strong style={{ color: features[f.key] ? "var(--text-main)" : "var(--text-muted)", fontSize: "0.92rem" }}>
                  {f.label}
                </strong>
                <span className="fine">{f.desc}</span>
              </div>
            </label>
          ))}
        </div>
      </section>

      <section className="panel stack" aria-labelledby="tips-settings-heading">
        <div className="panel-header">
          <h3 id="tips-settings-heading">Feature tips</h3>
        </div>
        <p className="fine">Restore the Tips button on pages where you dismissed the tip.</p>
        <button type="button" className="secondary" style={{ justifySelf: "start" }} disabled={tipsBusy || resettingTips} onClick={handleResetTips}>
          <RotateCcw size={15} aria-hidden="true" />
          {resettingTips ? "Resetting tips…" : "Reset all tips"}
        </button>
        {tipsMessage && (
          <p className={tipsMessage.error ? "error-banner" : "fine"} role={tipsMessage.error ? "alert" : "status"}>
            {tipsMessage.text}
          </p>
        )}
      </section>

      {/* Security & Password */}
      <section className="panel" style={{ maxWidth: "560px" }}>
        <div className="panel-header">
          <h3>Security & Password</h3>
        </div>

        <form onSubmit={handleChangePassword} className="stack">
          <label>
            Current Password
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••••••"
            />
          </label>

          <label>
            New Password
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </label>

          <label>
            Confirm New Password
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••••••"
            />
          </label>

          <button type="submit" disabled={passwordLoading} style={{ justifySelf: "start" }}>
            <Lock size={15} />
            {passwordLoading ? "Updating..." : "Update Password"}
          </button>
        </form>
      </section>

      {/* Instance Information */}
      <section className="panel" style={{ maxWidth: "560px" }}>
        <div className="panel-header">
          <h3>System Information</h3>
        </div>
        <div style={{ display: "grid", gap: "0.6rem", fontSize: "0.88rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span className="fine">Authenticated User:</span>
            <strong>{user?.username}</strong>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span className="fine">User Role:</span>
            <span className={`status ${user?.is_superuser ? "positive" : "info"}`}>
              {user?.is_superuser ? "Superadministrator" : "Member"}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span className="fine">Application Engine:</span>
            <span className="mono">FinGlass v1.0.0 (Vite + React)</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span className="fine">Target Jurisdiction:</span>
            <span>Canada (CAD / CRA Tax Rules)</span>
          </div>
        </div>
      </section>
    </div>
  );
}

