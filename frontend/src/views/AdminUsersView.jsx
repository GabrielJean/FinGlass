import { SortHeader, useTableSort, CompactSort } from "../components/TableSort";
import { FormDialog } from "../components/FormDialog";
import { formatFixed, locale, translate } from "../i18n.js";
import React, { useEffect, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { formatDate, formatDateTime } from "../utils/formatters";
import {
  Users,
  KeyRound,
  Trash2,
  FileClock,
  Database,
  Download,
  UploadCloud,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
} from "lucide-react";

const auditActions = {
  set_password: translate("Password reset"),
  grant_admin: translate("Admin access granted"),
  remove_admin: translate("Admin access removed"),
  reactivate_user: translate("Account reactivated"),
  deactivate_user: translate("Account deactivated"),
  delete_user: translate("Account deleted"),
  DATABASE_EXPORT: translate("Database exported"),
  DATABASE_RESTORE: translate("Database restored"),
};

function auditDetails(details) {
  if (!details || !Object.keys(details).length) return "—";
  if (details.file_name && Number.isFinite(details.size_bytes)) {
    return translate("{filename} ({size} bytes)", { filename: details.file_name, size: details.size_bytes.toLocaleString(locale) });
  }
  if (details.timestamp) return translate("Export timestamp: {timestamp}", { timestamp: details.timestamp });
  return JSON.stringify(details);
}

export function AdminUsersView({ currentUser }) {
  const auditSort = useTableSort();
  const sort = useTableSort();
  const sortLabels = [translate("Username"), translate("Role"), translate("Status"), translate("Created"), translate("Last Login")];
  const [loading, setLoading] = useState(true);
  const [dialogError, setDialogError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();

  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [activeTab, setActiveTab] = useState("users"); // 'users' | 'audit' | 'database'

  // Password reset modal
  const [pwdUser, setPwdUser] = useState(null);
  const [newPassword, setNewPassword] = useState("");

  // Delete modal
  const [delUser, setDelUser] = useState(null);
  const [confirmName, setConfirmName] = useState("");

  // Database management state
  const [dbExporting, setDbExporting] = useState(false);
  const [dbImporting, setDbImporting] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [confirmOverwriteModal, setConfirmOverwriteModal] = useState(false);
  const overwritePhrase = translate("OVERWRITE");
  const [overwriteConfirmText, setOverwriteConfirmText] = useState("");

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const [uRes, aRes] = await Promise.all([
        api.admin.getUsers(),
        api.admin.getAuditLogs(100),
      ]);
      const userList = Array.isArray(uRes) ? uRes : (uRes?.users || []);
      const auditList = Array.isArray(aRes) ? aRes : (aRes?.logs || []);
      setUsers(userList);
      setAuditLogs(auditList);
    } catch (err) {
      setError(err.message || translate("Failed to load admin user data."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleToggleActive = async (targetUser) => {
    const nextState = !targetUser.is_active;
    try {
      await api.admin.setUserActive(targetUser.id, nextState);
      setNotice(translate("Updated the account status for {username}.", { username: targetUser.username }));
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to update account status."));
    }
  };

  const handleToggleAdmin = async (targetUser) => {
    const nextState = !targetUser.is_superuser;
    try {
      await api.admin.setUserSuperuser(targetUser.id, nextState);
      setNotice(translate("Updated admin privileges for {username}.", { username: targetUser.username }));
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to change admin permissions."));
    }
  };

  const handleSetPassword = async (e) => {
    e.preventDefault();
    if (!pwdUser || !newPassword) return;
    try {
      await api.admin.setUserPassword(pwdUser.id, newPassword);
      setNotice(translate("Reset the password for {username}.", { username: pwdUser.username }));
      setPwdUser(null);
      setNewPassword("");
      loadData();
    } catch (err) {
      setDialogError(err.message || translate("Failed to reset password."));
    }
  };

  const handleDeleteUser = async (e) => {
    e.preventDefault();
    if (!delUser || confirmName !== delUser.username) return;
    try {
      await api.admin.deleteUser(delUser.id, confirmName);
      setNotice(translate("Deleted the account for {username}.", { username: delUser.username }));
      setDelUser(null);
      setConfirmName("");
      loadData();
    } catch (err) {
      setDialogError(err.message || translate("Failed to delete account."));
    }
  };

  const handleExportDatabase = async () => {
    setDbExporting(true);
    setError("");
    setNotice("");
    try {
      await api.admin.exportDatabase();
      setNotice(translate("Application database backup downloaded successfully."));
    } catch (err) {
      setError(err.message || translate("Failed to download database."));
    } finally {
      setDbExporting(false);
    }
  };

  const handleImportDatabase = async () => {
    if (!importFile || overwriteConfirmText !== overwritePhrase) return;
    setDbImporting(true);
    setError("");
    setNotice("");
    try {
      const res = await api.admin.importDatabase(importFile);
      setConfirmOverwriteModal(false);
      setImportFile(null);
      setNotice(res.message || translate("Database imported and overwritten successfully! Reloading..."));
      setTimeout(() => {
        window.location.reload();
      }, 1500);
    } catch (err) {
      setDialogError(err.message || translate("Failed to import database."));
      setDbImporting(false);
    }
  };

  return (
    <div className="admin-view">
      <div className="top-bar">
        <div>
          <h1>{translate("Administration & User Control")}</h1>
        </div>

        <div>
          <a
            href="/admin/"
            target="_blank"
            rel="noopener noreferrer"
            className="button-secondary"
            title={translate("Open Django Backend Admin Panel in a new browser tab")}
          >
            <ShieldCheck size={16} color="var(--accent)" />
            {translate("Django Admin Panel")}
            <ExternalLink size={13} style={{ opacity: 0.7 }} />
          </a>
        </div>
      </div>

      <div className="tabs" style={{ marginBottom: "1.25rem" }}>
        <button
          type="button"
          className={`tab-btn ${activeTab === "users" ? "active" : ""}`}
          aria-pressed={activeTab === "users"}
          onClick={() => setActiveTab("users")}
        >
          <Users size={14} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
          {translate("Accounts ({count})", { count: users.length.toLocaleString(locale) })}
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === "audit" ? "active" : ""}`}
          aria-pressed={activeTab === "audit"}
          onClick={() => setActiveTab("audit")}
        >
          <FileClock size={14} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
          {translate("Audit trail ({count})", { count: auditLogs.length.toLocaleString(locale) })}
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === "database" ? "active" : ""}`}
          aria-pressed={activeTab === "database"}
          onClick={() => setActiveTab("database")}
        >
          <Database size={14} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
          {translate("Database & Maintenance")}
        </button>
      </div>

      {error && <div className="error-banner" role="alert" style={{ marginBottom: "1rem" }}>{error}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {activeTab === "users" && (
        <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
          {loading ? (
            <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading accounts...")}</div>
          ) : (
            <div className="table-wrap table-scroll admin-users" style={{ border: "none" }}>
              <CompactSort sort={sort} labels={sortLabels} />
              <table>
                <thead>
                  <tr>
                    <SortHeader sort={sort} column={0}>{sortLabels[0]}</SortHeader>
                    <SortHeader sort={sort} column={1}>{sortLabels[1]}</SortHeader>
                    <SortHeader sort={sort} column={2}>{sortLabels[2]}</SortHeader>
                    <SortHeader sort={sort} column={3}>{sortLabels[3]}</SortHeader>
                    <SortHeader sort={sort} column={4}>{sortLabels[4]}</SortHeader>
                    <th style={{ textAlign: "right" }}>{translate("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sort.ordered((Array.isArray(users) ? users : []), [
                  u => u.username, u => u.is_superuser, u => u.is_active, u => u.created_at, u => u.last_login,
                ]).map((u) => {
                    const isSelf = u.id === currentUser?.id;

                    return (
                      <tr key={u.id}>
                        <td>
                          <strong>{u.username}</strong>
                          {isSelf && <span className="fine" style={{ marginLeft: 6 }}>{translate("(You)")}</span>}
                        </td>
                        <td>
                          <span className={`status ${u.is_superuser ? "positive" : "info"}`}>
                            {u.is_superuser ? translate("Administrator") : translate("Standard Member")}
                          </span>
                        </td>
                        <td>
                          <span className={`status ${u.is_active ? "positive" : "negative"}`}>
                            {u.is_active ? translate("Active") : translate("Deactivated")}
                          </span>
                        </td>
                        <td className="fine" data-label={translate("Created")}>{formatDate(u.created_at)}</td>
                        <td className="fine" data-label={translate("Last Login")}>{u.last_login ? formatDateTime(u.last_login) : translate("Never")}</td>
                        <td className="admin-actions"><div>
                          <button
                            type="button"
                            className="secondary"

                            onClick={() => {
                              setDialogError("");
                              setPwdUser(u);
                              setNewPassword("");
                            }}
                          >
                            <KeyRound size={13} /> {translate("Password")}
                          </button>

                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                className="secondary"

                                onClick={() => handleToggleAdmin(u)}
                              >
                                {u.is_superuser ? translate("Revoke Admin") : translate("Grant Admin")}
                              </button>

                              <button
                                type="button"
                                className={u.is_active ? "outline" : "secondary"}

                                onClick={() => handleToggleActive(u)}
                              >
                                {u.is_active ? translate("Deactivate") : translate("Activate")}
                              </button>

                              <button
                                type="button"
                                className="link destructive"
                                aria-label={translate("Delete account for {username}", { username: u.username })}

                                onClick={() => {
                                  setDialogError("");
                                  setDelUser(u);
                                  setConfirmName("");
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                        </div></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === "audit" && (
        /* Audit Trail Table */
        <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
          {loading ? (
            <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading logs...")}</div>
          ) : auditLogs.length === 0 ? (
            <EmptyState icon={FileClock}>
              <h3>{translate("No administrative actions recorded")}</h3>
              <p>{translate("Security operations such as user additions, permission modifications, and database operations appear here.")}</p>
            </EmptyState>
          ) : (
            <div className="table-wrap table-scroll" style={{ border: "none" }}>
              <table>
                <thead>
                  <tr>
                    <SortHeader sort={auditSort} column={0}>{translate("Timestamp")}</SortHeader>
                    <SortHeader sort={auditSort} column={1}>{translate("Action")}</SortHeader>
                    <SortHeader sort={auditSort} column={2}>{translate("Actor")}</SortHeader>
                    <SortHeader sort={auditSort} column={3}>{translate("Target User")}</SortHeader>
                    <th>{translate("Details")}</th>
                  </tr>
                </thead>
                <tbody>
                  {auditSort.ordered((Array.isArray(auditLogs) ? auditLogs : []), [
                  log => log.created_at, log => auditActions[log.action_type] || log.action_type, log => log.actor_username, log => log.target_username,
                ]).map((log) => (
                    <tr key={log.id}>
                      <td className="mono fine">{formatDateTime(log.created_at)}</td>
                      <td>
                        <span className={`status ${log.action_type.includes("RESTORE") ? "negative" : log.action_type.includes("EXPORT") ? "positive" : "info"}`}>
                          {Object.hasOwn(auditActions, log.action_type) ? auditActions[log.action_type] : log.action_type}
                        </span>
                      </td>
                      <td><strong>{log.actor_username || translate("System")}</strong></td>
                      <td>{log.target_username || "-"}</td>
                      <td className="fine">
                        {auditDetails(log.details)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === "database" && (
        <div className="stack" style={{ gap: "1.75rem" }}>
          {/* Download Full Database Snapshot */}
          <section className="panel">
            <div className="panel-header">
              <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                <Database size={20} color="var(--accent)" />
                <h2 style={{ fontSize: "1.2rem", margin: 0 }}>{translate("Export & Download Application Database")}</h2>
              </div>
              <span className="status positive">{translate("Live SQLite Snapshot")}</span>
            </div>

            <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", lineHeight: 1.6, margin: "0 0 1.25rem" }}>
              {translate("Download a complete, transactionally-consistent snapshot of the active SQLite database directly to your computer. This full snapshot contains all registered accounts, portfolios, ACB history, banking flows, credit card ledger records, and CRA contribution tracking.")}
            </p>

            <div style={{ display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={handleExportDatabase}
                disabled={dbExporting}
              >
                <Download size={15} />
                {dbExporting ? translate("Generating database snapshot...") : translate("Download SQL Database (.sqlite3)")}
              </button>
              <span className="fine" style={{ color: "var(--text-fine)" }}>
                {translate("Online backup runs via SQLite WAL backup engine without locking active reads.")}
              </span>
            </div>
          </section>

          {/* Django Backend Admin Section */}
          <section className="panel" style={{ padding: "1.25rem 1.5rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1.25rem", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
                <div style={{ width: "42px", height: "42px", borderRadius: "var(--radius-md)", background: "var(--accent-soft)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)", flexShrink: 0 }}>
                  <ShieldCheck size={22} />
                </div>
                <div>
                  <h3 style={{ margin: "0 0 0.2rem", fontSize: "1.05rem" }}>{translate("Django Administration Panel")}</h3>
                  <p className="fine" style={{ margin: 0, color: "var(--text-muted)" }}>
                    {translate("Access Django's built-in backend site (")}<code>{"/admin/"}</code>{translate(") for direct inspection of raw tables, relational models, and system objects.")}
                  </p>
                </div>
              </div>
              <a
                href="/admin/"
                target="_blank"
                rel="noopener noreferrer"
                className="button-secondary"
                style={{ whiteSpace: "nowrap" }}
                title={translate("Launch Django Admin in a new tab")}
              >
                {translate("Launch Django Admin")} <ExternalLink size={13} style={{ marginLeft: 4 }} />
              </a>
            </div>
          </section>

          {/* Import and Overwrite Database */}
          <section className="panel" style={{ borderColor: "var(--negative-border)", background: "var(--negative-bg)" }}>
            <div className="panel-header" style={{ borderBottomColor: "var(--negative-border)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                <AlertTriangle size={20} color="var(--negative)" />
                <h2 style={{ fontSize: "1.2rem", margin: 0, color: "var(--negative-text)" }}>{translate("Restore application database")}</h2>
              </div>
              <span className="status negative">{translate("Destructive Action")}</span>
            </div>

            <div className="error-banner" role="alert" style={{ marginBottom: "1.25rem", background: "var(--negative-bg)", border: "1px solid var(--negative-border)" }}>
              <strong>{translate("CRITICAL WARNING:")}</strong> {translate("Uploading a database file will")} <u>{translate("completely overwrite and replace all existing data")}</u> {translate("in this FinGlass instance. All current accounts, transactions, imported records, and settings will be permanently lost and replaced with the uploaded file.")}
            </div>

            <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", lineHeight: 1.6, margin: "0 0 1.25rem" }}>
              {translate("Select a valid FinGlass SQLite database file (")}<code>{".sqlite3"}</code> {translate("or")} <code>{".db"}</code>{translate("). The system will verify file integrity, validate internal schema tables, restore the data, and run any pending migrations before reloading.")}
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "1rem", maxWidth: "560px" }}>
              <label>
                <span>{translate("Select Database File")}</span>
                <input
                  type="file"
                  accept=".sqlite3,.db,application/vnd.sqlite3,application/x-sqlite3"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setImportFile(file);
                    setError("");
                  }}
                />
              </label>

              {importFile && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "var(--bg-input)", padding: "0.75rem 1rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-input)", gap: "1rem", flexWrap: "wrap" }}>
                  <div>
                    <strong style={{ fontSize: "0.88rem", display: "block" }}>{importFile.name}</strong>
                    <span className="fine" style={{ color: "var(--text-fine)" }}>
                      {formatFixed(importFile.size / (1024 * 1024), 2)} {translate("MB · Ready for restore")}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="danger"
                    disabled={dbImporting}
                    onClick={() => {
                      setOverwriteConfirmText("");
                      setDialogError("");
                      setConfirmOverwriteModal(true);
                    }}
                  >
                    <UploadCloud size={15} />
                    {translate("Restore database")}
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Overwrite Confirmation Modal */}
      {confirmOverwriteModal && importFile && (
        <FormDialog onClose={() => !dbImporting && setConfirmOverwriteModal(false)} title={<span className="text-negative">{translate("Overwrite Whole Database?")}</span>}>
          {dialogError && <div role="alert" className="error-banner">{dialogError}</div>}

          <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", lineHeight: 1.6 }}>
            {translate("You are about to overwrite all current data with")} <strong>{importFile.name}</strong> ({formatFixed(importFile.size / (1024 * 1024), 2)} {translate("MB).")}
          </p>
          <p className="fine" style={{ color: "var(--negative-text)", marginTop: "0.5rem" }}>
            {translate("This cannot be undone. To proceed, please type")} <strong>{overwritePhrase}</strong> {translate("below:")}
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleImportDatabase();
            }}
            className="stack"
            style={{ marginTop: "1rem" }}
          >
            <label>
              <span>{translate("Confirmation Phrase")}</span>
              <input
                type="text"
                required
                placeholder={overwritePhrase}
                value={overwriteConfirmText}
                onChange={(e) => setOverwriteConfirmText(e.target.value)}
                disabled={dbImporting}
                autoFocus
              />
            </label>

            <div className="modal-footer">
              <button
                type="button"
                className="secondary"
                disabled={dbImporting}
                onClick={() => setConfirmOverwriteModal(false)}
              >
                {translate("Cancel")}
              </button>
              <button
                type="submit"
                className="danger"
                disabled={overwriteConfirmText !== overwritePhrase || dbImporting}
              >
                {dbImporting ? (
                  <>
                    <RefreshCw size={14} className="spin" /> {translate("Overwriting database...")}
                  </>
                ) : (
                  translate("Confirm & Overwrite All Data")
                )}
              </button>
            </div>
          </form>
        </FormDialog>
      )}

      {/* Set Password Modal */}
      {pwdUser && (
        <FormDialog onClose={() => setPwdUser(null)} title={<>{translate("Reset Password for")} {pwdUser.username}</>}>
          {dialogError && <div role="alert" className="error-banner">{dialogError}</div>}
          <form onSubmit={handleSetPassword} className="stack">
            <label>
              <span>{translate("New Password")}</span>
              <input
                type="password"
                required
                minLength={8}
                placeholder={translate("At least 8 characters")}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </label>

            <div className="modal-footer">
              <button type="button" className="secondary" onClick={() => setPwdUser(null)}>
                {translate("Cancel")}
              </button>
              <button type="submit">{translate("Update Password")}</button>
            </div>
          </form>
        </FormDialog>
      )}

      {/* Delete User Modal */}
      {delUser && (
        <FormDialog onClose={() => setDelUser(null)} title={<>{translate("Delete Account")} {delUser.username}</>}>
          {dialogError && <div role="alert" className="error-banner">{dialogError}</div>}
          <p className="fine">
            {translate("This action is permanent and will delete the user account and associated audit ownership. Type")} <strong>{delUser.username}</strong> {translate("below to confirm.")}
          </p>

          <form onSubmit={handleDeleteUser} className="stack">
            <label>
              <span>{translate("Confirm Username")}</span>
              <input
                type="text"
                required
                placeholder={delUser.username}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
              />
            </label>

            <div className="modal-footer">
              <button type="button" className="secondary" onClick={() => setDelUser(null)}>
                {translate("Cancel")}
              </button>
              <button
                type="submit"
                className="danger"
                disabled={confirmName !== delUser.username}
              >
                {translate("Delete Account")}
              </button>
            </div>
          </form>
        </FormDialog>
      )}
    </div>
  );
}

