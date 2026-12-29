import React, { useState, useRef, useEffect } from "react";
import { ImportPreview } from "../components/ImportPreview";
import { api } from "../api";
import { IMPORT_TYPES, normalizeImportCategory } from "../utils/importNavigation";
import {
  Upload,
  Download,
  CheckCircle,
  AlertTriangle,
  CreditCard,
  Building2,
  TrendingUp,
  PieChart,
  ShieldCheck,
  Sparkles,
  Banknote,
  Home,
  Landmark,
} from "lucide-react";

const typeIcons = {
  auto: Sparkles, holdings: PieChart, acb: TrendingUp,
  chequing: Building2, credit: CreditCard, paychecks: Banknote,
  tfsa: ShieldCheck, rrsp: Landmark, fhsa: Home,
};

export function ImportWizardView({ onNavigate, initialCategory = "auto", initialTab = "wizard", initialAccountLabel = "", initialCardLabel = "" }) {
  const [activeTab, setActiveTab] = useState(initialTab === "backup" ? "backup" : "wizard");
  const [activeCategory, setActiveCategory] = useState(() => normalizeImportCategory(initialCategory));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lastImportCategory, setLastImportCategory] = useState(null);

  // Staged review state (for investment ACB & tax slips)
  const [stagedBatch, setStagedBatch] = useState(null);
  const [preview, setPreview] = useState(null);

  // Chequing options
  const [chequingAccounts, setChequingAccounts] = useState(() => initialAccountLabel ? [initialAccountLabel] : []);
  const [chequingLabel, setChequingLabel] = useState(initialAccountLabel);
  const [customChequingLabel, setCustomChequingLabel] = useState("");

  // Credit card options
  const [creditCards, setCreditCards] = useState(() => initialCardLabel ? [initialCardLabel] : []);
  const [cardLabel, setCardLabel] = useState(initialCardLabel);
  const [customCardLabel, setCustomCardLabel] = useState("");
  const [creditProvider, setCreditProvider] = useState("auto"); // 'auto' | 'wealthsimple' | 'rogers'

  const fileInputRef = useRef(null);
  const backupInputRef = useRef(null);
  const importType = IMPORT_TYPES.find((type) => type.id === activeCategory);
  const fileTypes = importType.formats;
  const multipleFiles = importType.multiple;

  useEffect(() => {
    setActiveTab(initialTab === "backup" ? "backup" : "wizard");
  }, [initialTab]);

  const changeCategory = (category) => {
    setActiveCategory(category);
    if (onNavigate) onNavigate("import", { category });
  };

  const changeTab = (tab) => {
    setActiveTab(tab);
    if (onNavigate) onNavigate("import", {
      category: activeCategory,
      ...(tab === "backup" ? { tab } : {}),
      ...(initialAccountLabel ? { accountLabel: initialAccountLabel } : {}),
      ...(initialCardLabel ? { cardLabel: initialCardLabel } : {}),
    });
  };

  // Load existing accounts for quick label assignment
  useEffect(() => {
    async function loadAccountLabels() {
      try {
        const [cheqRes, ccRes] = await Promise.allSettled([
          api.chequing.getAccounts(),
          api.creditCard.getCards(),
        ]);
        if (cheqRes.status === "fulfilled") {
          const accounts = Array.isArray(cheqRes.value) ? cheqRes.value : (cheqRes.value?.accounts || []);
          setChequingAccounts([...new Set([initialAccountLabel, ...accounts.map((a) => a.label || a.name || a)].filter(Boolean))]);
        }
        if (ccRes.status === "fulfilled") {
          const cards = Array.isArray(ccRes.value) ? ccRes.value : (ccRes.value?.cards || []);
          setCreditCards([...new Set([initialCardLabel, ...cards.map((c) => c.label || c.name || c)].filter(Boolean))]);
        }
      } catch {
        // Non-critical, fallback to manual label entry
      }
    }
    loadAccountLabels();
  }, []);

  // Sniff file header to auto-detect category if in auto mode
  const sniffCategory = async (file) => {
    const filename = (file.name || "").toLowerCase();
    const ext = filename.split(".").pop();

    if (ext === "xlsx") return "paychecks";
    if (ext === "pdf") return "acb";

    try {
      const slice = file.slice(0, 4096);
      const text = await slice.text();
      const lower = text.toLowerCase();
      const header = lower.split(/\r?\n/, 1)[0];
      if (header.includes("pay date") && header.includes("cheque number") && header.includes("gross")) {
        return "paychecks";
      }
      if (filename.includes("tax") || filename.includes("t3") || filename.includes("t5008")) {
        return "acb";
      }

      // Chequing custom activity statement
      if (
        (lower.includes("account_number") && (lower.includes("payee") || lower.includes("transaction_sub_type"))) ||
        filename.includes("chequing") ||
        filename.includes("courant")
      ) {
        return "chequing";
      }

      // Credit card custom activity statement (Wealthsimple or Rogers Bank)
      if (
        lower.includes("merchant") ||
        lower.includes("card_last4") ||
        lower.includes("cardholder") ||
        lower.includes("posted_date") ||
        lower.includes("rewards") ||
        filename.includes("card-activities") ||
        filename.includes("credit-card") ||
        filename.includes("rogers")
      ) {
        return "credit";
      }

      // Holdings report
      if (
        lower.includes("market_price") ||
        lower.includes("market_value") ||
        lower.includes("book_value") ||
        filename.includes("holdings")
      ) {
        return "holdings";
      }

      // Registered CRA accounts
      if (filename.includes("tfsa")) return "tfsa";
      if (filename.includes("rrsp")) return "rrsp";
      if (filename.includes("fhsa")) return "fhsa";

      // Non-registered Trade activities (ACB)
      if (
        lower.includes("activity_type") ||
        lower.includes("effective_date") ||
        lower.includes("noncashdistribution") ||
        lower.includes("returnofcapital") ||
        filename.includes("activities")
      ) {
        return "acb";
      }
    } catch {
      // Fallback
    }

    return "acb";
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    setLoading(true);
    setError("");
    setNotice("");
    setLastImportCategory(null);

    try {
      let targetCat = activeCategory;
      if (targetCat === "auto") {
        const categories = await Promise.all(files.map(sniffCategory));
        targetCat = categories[0];
        if (new Set(categories).size > 1) {
          throw new Error("Choose files of the same import type. Import different statement types separately.");
        }
      }

      const targetType = IMPORT_TYPES.find((type) => type.id === targetCat);
      if (!targetType.multiple && files.length > 1) {
        throw new Error(`${targetType.label} imports accept one file at a time.`);
      }
      if (files.some((file) => !targetType.formats.some((extension) => file.name.toLowerCase().endsWith(extension)))) {
        throw new Error(`Choose a supported file for ${targetType.label}: ${targetType.formats.join(", ")}.`);
      }
      const formData = new FormData();
      files.forEach(file => formData.append("file", file));
      if (targetCat === "acb") {
        formData.append("import_type", "auto");
        formData.append("broker", "wealthsimple");
        const res = await api.imports.createReview(formData);
        setStagedBatch({ ...res, files, type: targetType });
        return;
      }

      if (targetCat === "chequing") {
        const label = chequingLabel === "__new__" ? customChequingLabel.trim() : chequingLabel;
        if (label) formData.append("account_label", label);
      } else if (targetCat === "credit") {
        const label = cardLabel === "__new__" ? customCardLabel.trim() : cardLabel;
        if (label) formData.append("card_label", label);
        formData.append("provider", creditProvider);
      }

      const submit = {
        paychecks: api.imports.importPaychecks,
        chequing: api.chequing.importCsv,
        credit: api.creditCard.importRogersCsv,
        holdings: api.holdings.importHoldingsCsv,
        tfsa: api.tfsa.importCsv,
        rrsp: api.rrsp.importCsv,
        fhsa: api.fhsa.importCsv,
      }[targetCat];
      formData.append("preview_only", "true");
      const { rows } = await submit(formData);
      if (!Array.isArray(rows) || !rows.length) throw new Error("No rows available to preview.");
      setPreview({
        type: targetType, files, rows, formData, submit,
        registered: ["tfsa", "rrsp", "fhsa"].includes(targetCat),
      });
    } catch (err) {
      setError(err.message || "Failed to process import document(s).");
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const confirmImport = async () => {
    if (loading || !preview) return;
    setLoading(true);
    setError("");
    try {
      const { type, submit, registered } = preview;
      const formData = new FormData();
      for (const [key, value] of preview.formData) {
        if (key !== "preview_only") formData.append(key, value);
      }
      if (registered) {
        formData.append("overwrite_mode", "replace_all");
        formData.append("overwrite_confirm", "REPLACE");
      }
      const result = await submit(formData);
      const count = type.id === "holdings"
        ? result.inserted ?? result.imported
        : (result.imported ?? result.inserted ?? result.imported_count ?? 0) + (result.transfers ?? 0);
      const skipped = result.skipped ?? result.duplicates_skipped ?? 0;
      const setup = result.setup_rows_parsed ?? 0;
      const summary = [`Imported ${count} ${count === 1 ? "row" : "rows"}.`];
      if (setup) summary.push(`Applied ${setup} setup ${setup === 1 ? "row" : "rows"}.`);
      if (skipped) summary.push(`Skipped ${skipped} ${skipped === 1 ? "duplicate" : "duplicates"}.`);
      setNotice(`${type.label} · ${summary.join(" ")}`);
      setLastImportCategory(type.id === "credit" ? "credit-card" : type.id);
      setPreview(null);
    } catch (err) {
      setError(err.message || "Failed to import files.");
    } finally {
      setLoading(false);
    }
  };

  const handleCommitBatch = async () => {
    if (loading || !stagedBatch?.batch_id || !stagedBatch.rows?.length) return;
    setLoading(true);
    setError("");
    try {
      const res = await api.imports.commitReview(stagedBatch.batch_id);
      const committed = res.committed_rows ?? res.inserted ?? 0;
      const skipped = res.skipped_duplicates ?? res.skipped_existing ?? res.skipped ?? 0;
      if (res.already_committed) {
        setNotice("This batch was already committed.");
      } else if (skipped > 0) {
        setNotice(`Committed ${committed} new trade(s) to ACB ledger (${skipped} duplicate(s) skipped).`);
      } else {
        setNotice(`Committed ${committed} transaction(s) to ACB ledger.`);
      }
      setStagedBatch(null);
      setLastImportCategory("acb");
    } catch (err) {
      setError(err.message || "Failed to commit staged batch.");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteStagedRow = async (rowId) => {
    const batchId = stagedBatch?.batch_id;
    if (loading || !batchId) return;

    setLoading(true);
    setError("");
    try {
      const { duplicate_reasons: reasons = {} } = await api.imports.deleteReviewRow(batchId, rowId);
      setStagedBatch((batch) => batch?.batch_id === batchId
        ? { ...batch, rows: batch.rows.filter(row => row.id !== rowId).map(row =>
          row.id in reasons ? { ...row, duplicate_reason: reasons[row.id], is_duplicate: Boolean(reasons[row.id]) } : row
        ) }
        : batch);

    } catch (err) {
      if (err.status === 409) {
        setStagedBatch((batch) => batch?.batch_id === batchId ? null : batch);
      }
      setError(err.message || "Failed to remove staged row.");
    } finally {
      setLoading(false);
    }
  };

  const handleBackupUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!window.confirm("Restore this portfolio archive into your account? Matching records may be updated.")) return;

    setLoading(true);
    setError("");
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await api.imports.importBackup(formData);
      setNotice(`Database backup restored successfully. ${res.details || ""}`);
    } catch (err) {
      setError(err.message || "Failed to restore backup snapshot.");
    } finally {
      setLoading(false);
      if (backupInputRef.current) backupInputRef.current.value = "";
    }
  };

  return (
    <div className="import-page">
      {/* Top Bar */}
      <div className="top-bar">
        <div>
          <p className="eyebrow">DATA PORTABILITY & ONBOARDING</p>
          <h1>{preview || stagedBatch ? "Review import" : "Import data"}</h1>
          {!preview && !stagedBatch && <p>Choose your files, preview the data, then confirm the import.</p>}
        </div>

        {!preview && !stagedBatch && <div className="tabs" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={`tab-btn ${activeTab === "wizard" ? "active" : ""}`}
            disabled={loading}
            onClick={() => changeTab("wizard")}
          >
            Import data
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "backup" ? "active" : ""}`}
            disabled={loading}
            onClick={() => changeTab("backup")}
          >
            Backups & exports
          </button>
        </div>}
      </div>

      {/* Notifications & Success Banners */}
      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      {notice && (
        <div className="success-banner" style={{ marginBottom: "1rem", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <CheckCircle size={16} />
            <span>{notice}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            {lastImportCategory && onNavigate && (
              <button
                type="button"
                className="link"
                style={{ fontWeight: 700, textDecoration: "underline" }}
                onClick={() => onNavigate(lastImportCategory)}
              >
                View imported data →
              </button>
            )}
            <button type="button" className="link" onClick={() => setNotice("")}>Dismiss</button>
          </div>
        </div>
      )}

      {preview || stagedBatch ? (
        <ImportPreview
          preview={preview || stagedBatch}
          loading={loading}
          onCancel={() => { setPreview(null); setStagedBatch(null); setError(""); }}
          onConfirm={stagedBatch ? handleCommitBatch : confirmImport}
          onRemove={stagedBatch ? handleDeleteStagedRow : undefined}
        />
      ) : activeTab === "wizard" ? (
        <>
          {/* Import type selector: shared by every entry point. */}
          <section className="panel" style={{ marginBottom: "1.5rem" }}>
            <div className="panel-header">
              <h2>Import type</h2>
            </div>
            <div className="import-types" role="group" aria-label="Import type">
              {IMPORT_TYPES.map(({ id, label, formats }) => {
                const Icon = typeIcons[id];
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={activeCategory === id}
                    disabled={loading}
                    onClick={() => { if (activeCategory !== id) changeCategory(id); }}
                  >
                    <Icon size={19} aria-hidden="true" />
                    <span>{label}</span>
                    <small>{formats.map(ext => ext.slice(1).toUpperCase()).join(" · ")}</small>
                  </button>
                );
              })}
            </div>


            {/* Category Configuration Panels */}
            {activeCategory === "auto" && (
              <div style={{ background: "var(--bg-card)", padding: "1.25rem", borderRadius: "8px", border: "1px dashed var(--border-panel)", marginBottom: "1.5rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
                  <Sparkles size={16} color="var(--accent)" />
                  <strong style={{ fontSize: "0.95rem" }}>Auto-Detect Intelligent Uploader</strong>
                </div>
                <p className="fine" style={{ margin: 0 }}>
                  Choose a supported statement or a Government of Canada pay history workbook. Excel files are checked for the pay history layout.
                </p>
              </div>
            )}

            {activeCategory === "chequing" && (
              <div style={{ background: "var(--bg-card)", padding: "1.25rem", borderRadius: "8px", border: "1px solid var(--border-panel)", marginBottom: "1.5rem" }}>
                <h4 style={{ margin: "0 0 0.5rem 0", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <Building2 size={16} color="var(--accent)" /> Wealthsimple Chequing Configuration
                </h4>
                <p className="fine" style={{ marginBottom: "1rem" }}>
                  Upload custom activities statement export from Wealthsimple Chequing (<code>chequing-activities-*.csv</code>). Assign all incoming transactions to a named cash account:
                </p>
                <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "flex-end" }}>
                  <label style={{ minWidth: "min(100%, 240px)", flex: 1 }}>
                    Target Account Label
                    <select
                      value={chequingLabel}
                      onChange={(e) => setChequingLabel(e.target.value)}
                    >
                      <option value="">Use account from statement</option>
                      {chequingAccounts.map((acc) => (
                        <option key={acc} value={acc}>{acc}</option>
                      ))}
                      <option value="__new__">+ Create New Account Label...</option>
                    </select>
                  </label>

                  {chequingLabel === "__new__" && (
                    <label style={{ minWidth: "min(100%, 220px)", flex: 1 }}>
                      New Account Label Name
                      <input
                        type="text"
                        placeholder="e.g. Main Chequing, Joint Account"
                        value={customChequingLabel}
                        onChange={(e) => setCustomChequingLabel(e.target.value)}
                        autoFocus
                      />
                    </label>
                  )}
                </div>
              </div>
            )}

            {activeCategory === "credit" && (
              <div style={{ background: "var(--bg-card)", padding: "1.25rem", borderRadius: "8px", border: "1px solid var(--border-panel)", marginBottom: "1.5rem" }}>
                <h4 style={{ margin: "0 0 0.5rem 0", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <CreditCard size={16} color="var(--accent)" /> Credit Card Statement Configuration
                </h4>
                <p className="fine" style={{ marginBottom: "1rem" }}>
                  Supports custom activity exports from Wealthsimple Credit (<code>card-activities-*.csv</code>) and Rogers Bank Mastercard CSV statements.
                </p>
                <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "flex-end" }}>
                  <label style={{ minWidth: "min(100%, 180px)" }}>
                    Statement Provider
                    <select
                      value={creditProvider}
                      onChange={(e) => setCreditProvider(e.target.value)}
                    >
                      <option value="auto">Auto-detect Provider</option>
                      <option value="wealthsimple">Wealthsimple Credit Card</option>
                      <option value="rogers">Rogers Bank Mastercard</option>
                    </select>
                  </label>

                  <label style={{ minWidth: "min(100%, 220px)", flex: 1 }}>
                    Card Label
                    <select
                      value={cardLabel}
                      onChange={(e) => setCardLabel(e.target.value)}
                    >
                      <option value="">Use card from statement</option>
                      {creditCards.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                      <option value="__new__">+ Create New Card Label...</option>
                    </select>
                  </label>

                  {cardLabel === "__new__" && (
                    <label style={{ minWidth: "min(100%, 200px)", flex: 1 }}>
                      New Card Label Name
                      <input
                        type="text"
                        placeholder="e.g. Wealthsimple Visa, Rogers MC"
                        value={customCardLabel}
                        onChange={(e) => setCustomCardLabel(e.target.value)}
                        autoFocus
                      />
                    </label>
                  )}
                </div>
              </div>
            )}

            {activeCategory === "acb" && (
              <div style={{ background: "var(--bg-card)", padding: "1.25rem", borderRadius: "8px", border: "1px solid var(--border-panel)", marginBottom: "1.5rem" }}>
                <h4 style={{ margin: "0 0 0.5rem 0", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <TrendingUp size={16} color="var(--accent)" /> Capital Gains & ACB Staging Configuration
                </h4>
                <p className="fine" style={{ marginBottom: "1rem" }}>
                  Upload Wealthsimple Trade Non-Registered Activity CSV (<code>activities-export-*.csv</code>) or CRA/Wealthsimple Tax PDF slip (T3, T5008). Registered account trades (TFSA, RRSP, FHSA) are automatically excluded to preserve non-taxable cost base accuracy.
                </p>
              </div>
            )}

            {activeCategory === "holdings" && (
              <div style={{ background: "var(--bg-card)", padding: "1.25rem", borderRadius: "8px", border: "1px solid var(--border-panel)", marginBottom: "1.5rem" }}>
                <h4 style={{ margin: "0 0 0.5rem 0", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <PieChart size={16} color="var(--accent)" /> Wealthsimple Holdings Report
                </h4>
                <p className="fine" style={{ margin: 0 }}>
                  Upload your comprehensive Wealthsimple Holdings report (<code>holdings-*.csv</code>). Overwrites the current portfolio snapshot with up-to-date position quantities, current market prices, book value in CAD, and total market values.
                </p>
              </div>
            )}

            {["tfsa", "rrsp", "fhsa"].includes(activeCategory) && (
              <div className="paycheck-import-guide">
                <ShieldCheck size={24} aria-hidden="true" />
                <div>
                  <h4>{activeCategory.toUpperCase()} contribution history</h4>
                  <p className="fine">
                    Upload the contribution CSV for this account type. To import a different registered account, change the import type above.
                  </p>
                </div>
              </div>
            )}

            {activeCategory === "paychecks" && (
              <div className="paycheck-import-guide">
                <Banknote size={24} aria-hidden="true" />
                <div>
                  <h4>Government of Canada pay history</h4>
                  <p className="fine">Choose your Excel workbook (.xlsx) as exported. Paychecks already in your history are skipped.</p>
                </div>
              </div>
            )}

            {/* Hidden File Input & Upload Trigger */}
            <input
              id="import-files"
              aria-label="Files to import"
              type="file"
              ref={fileInputRef}
              accept={fileTypes.join(",")}
              multiple={multipleFiles}
              disabled={loading}
              style={{ display: "none" }}
              onChange={handleFileUpload}
            />

            <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={16} />
                {loading ? "Preparing preview…" : multipleFiles ? "Choose files" : "Choose file"}
              </button>

              <span className="fine">
                {fileTypes.map((extension) => extension.slice(1).toUpperCase()).join(" · ")}
                {!multipleFiles && " · Single file"}
              </span>
            </div>
          </section>
        </>
      ) : (
        /* Database Backup & Full Export Section */
        <>
          <section className="panel stack">
            <div className="panel-header">
              <h3>Portfolio archive</h3>
            </div>
            <p className="fine">
              Download your investment trades, holdings, net worth, banking records, paychecks, registered contributions and room settings, and retirement plan.
            </p>

            <div>
              <a
                href="/api/export/all"
                download="finglass_full_export.zip"
                style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "0.5rem", padding: "0.75rem 1.25rem", borderRadius: "9px", background: "var(--accent)", color: "var(--accent-text)", fontWeight: 800 }}
              >
                <Download size={16} />
                Download Full Archive (.ZIP)
              </a>
            </div>
          </section>

          <section className="panel stack">
            <div className="panel-header">
              <h3>Restore portfolio archive</h3>
            </div>
            <div className="notice" style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
              <AlertTriangle size={20} color="var(--warning-text)" />
              <span>
                <strong>Restore an exported ZIP archive:</strong> Matching records in your account may be updated. Whole-application SQLite database restore is a separate action in Admin Control.
              </span>
            </div>

            <input
              type="file"
              ref={backupInputRef}
              accept=".zip"
              style={{ display: "none" }}
              onChange={handleBackupUpload}
            />

            <div>
              <button
                type="button"
                className="danger"
                disabled={loading}
                onClick={() => backupInputRef.current?.click()}
              >
                <Upload size={16} />
                {loading ? "Restoring archive…" : "Restore ZIP archive"}
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
