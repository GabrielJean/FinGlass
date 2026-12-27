import React, { useState, useRef, useEffect } from "react";
import { api } from "../api";
import { IMPORT_TYPES, normalizeImportCategory } from "../utils/importNavigation";
import { formatMoney, formatDate } from "../utils/formatters";
import {
  Upload,
  Download,
  CheckCircle,
  AlertTriangle,
  Trash2,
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
  const [acbMode, setAcbMode] = useState("staged"); // 'staged' | 'direct'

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
  const fileTypes = activeCategory === "acb" && acbMode === "direct" ? [".csv"] : importType.formats;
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
      if (targetCat === "acb" && acbMode === "direct" && files.some((file) => file.name.toLowerCase().endsWith(".pdf"))) {
        throw new Error("PDF tax slips require the review workflow. Select Review before importing.");
      }

      if (targetCat === "paychecks") {
        const formData = new FormData();
        files.forEach((file) => formData.append("file", file));
        const { imported, skipped } = await api.imports.importPaychecks(formData);
        const countLabel = imported === 1 ? "paycheck" : "paychecks";
        setNotice(`Imported ${imported} ${countLabel}.${skipped ? ` Skipped ${skipped} already present.` : ""}`);
        setLastImportCategory("paychecks");
        return;
      }

      // 1. CHEQUING IMPORT
      if (targetCat === "chequing") {
        const formData = new FormData();
        files.forEach((file) => formData.append("file", file));
        const finalLabel = chequingLabel === "__new__" ? customChequingLabel.trim() : chequingLabel;
        if (finalLabel) {
          formData.append("account_label", finalLabel);
        }

        const res = await api.chequing.importCsv(formData);
        const inserted = res.inserted_count ?? res.inserted ?? res.imported ?? res.count ?? 0;
        const skipped = res.duplicates_skipped ?? res.skipped ?? 0;
        const msg = skipped > 0
          ? `Imported ${inserted} chequing transaction(s) across ${res.files || files.length} document(s) (${skipped} duplicate(s) recognized and skipped).`
          : `Successfully imported ${inserted} chequing transaction(s) across ${res.files || files.length} document(s).`;
        setNotice(msg);
        setLastImportCategory("chequing");
      }

      // 2. CREDIT CARD IMPORT
      else if (targetCat === "credit") {
        const formData = new FormData();
        files.forEach((file) => formData.append("file", file));
        const finalLabel = cardLabel === "__new__" ? customCardLabel.trim() : cardLabel;
        if (finalLabel) {
          formData.append("card_label", finalLabel);
        }
        if (creditProvider) {
          formData.append("provider", creditProvider);
        }

        const res = await api.creditCard.importRogersCsv(formData);
        const inserted = res.inserted_count ?? res.inserted ?? res.imported ?? res.count ?? 0;
        const skipped = res.duplicates_skipped ?? res.skipped ?? 0;
        const msg = skipped > 0
          ? `Imported ${inserted} credit card transaction(s) from ${res.files || files.length} document(s) (${skipped} duplicate(s) recognized and skipped).`
          : `Successfully imported ${inserted} credit card transaction(s) from ${res.files || files.length} document(s).`;
        setNotice(msg);
        setLastImportCategory("credit-card");
      }

      // 3. HOLDINGS REPORT IMPORT
      else if (targetCat === "holdings") {
        const formData = new FormData();
        formData.append("file", files[0]);

        const res = await api.holdings.importHoldingsCsv(formData);
        const imported = res.imported ?? res.inserted ?? res.parsed ?? 0;
        const asOfStr = res.as_of ? ` (as of ${res.as_of})` : "";
        setNotice(`Successfully imported ${imported} position(s) from Wealthsimple holdings report${asOfStr}. Previous snapshot updated.`);
        setLastImportCategory("holdings");
      }

      // 4. CRA TAX SHELTERS IMPORT
      else if (["tfsa", "rrsp", "fhsa"].includes(targetCat)) {
        const subtype = targetCat;
        const formData = new FormData();
        formData.append("file", files[0]);

        let res;
        if (subtype === "rrsp") res = await api.rrsp.importCsv(formData);
        else if (subtype === "fhsa") res = await api.fhsa.importCsv(formData);
        else res = await api.tfsa.importCsv(formData);

        const count = res.imported_count ?? res.count ?? res.inserted ?? 0;
        setNotice(`Successfully imported ${count} transaction(s) into your ${subtype.toUpperCase()} account.`);
        setLastImportCategory(subtype);
      }

      // 5. INVESTMENT TRADES & ACB (DEFAULT / ACB)
      else {
        if (acbMode === "direct") {
          const formData = new FormData();
          files.forEach((file) => formData.append("file", file));
          const res = await api.acb.importCsv(formData);
          const inserted = res.inserted ?? res.imported ?? res.count ?? 0;
          const skipped = res.skipped_existing ?? res.skipped ?? 0;
          const msg = skipped > 0
            ? `Successfully imported ${inserted} trade/distribution row(s) (${skipped} duplicate(s) in ledger skipped).`
            : `Successfully imported ${inserted} trade/distribution row(s) to ACB ledger.`;
          setNotice(msg);
          setLastImportCategory("acb");
        } else {
          // Interactive Staging Review
          const formData = new FormData();
          files.forEach((file) => formData.append("file", file));
          formData.append("import_type", "auto");
          formData.append("broker", "wealthsimple");

          const res = await api.imports.createReview(formData);
          setStagedBatch(res);
          const totalRows = res.rows?.length || 0;
          const newRows = res.new_rows !== undefined ? res.new_rows : (res.rows ? res.rows.filter((r) => !r.is_duplicate).length : totalRows);
          const dupRows = totalRows - newRows;
          if (dupRows > 0) {
            setNotice(
              `Parsed ${totalRows} transactions from ${res.files_count || files.length} document(s) (${newRows} new, ${dupRows} duplicates identified). Review staged rows below before committing.`
            );
          } else {
            setNotice(`Parsed ${totalRows} transactions from ${res.files_count || files.length} document(s) ready for review.`);
          }
        }
      }
    } catch (err) {
      setError(err.message || "Failed to process import document(s).");
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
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
      await api.imports.deleteReviewRow(batchId, rowId);
      setStagedBatch((batch) => batch?.batch_id === batchId
        ? { ...batch, rows: batch.rows.filter((row) => row.id !== rowId) }
        : batch);
      setNotice("Removed row from staging batch.");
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
          <h1>Import data</h1>
          <p>
            Choose an import type, check its options, then select your files.
          </p>
        </div>

        <div className="tabs" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={`tab-btn ${activeTab === "wizard" ? "active" : ""}`}
            disabled={loading || Boolean(stagedBatch)}
            onClick={() => changeTab("wizard")}
          >
            Import data
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "backup" ? "active" : ""}`}
            disabled={loading || Boolean(stagedBatch)}
            onClick={() => changeTab("backup")}
          >
            Backups & exports
          </button>
        </div>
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

      {/* Friendly Co-Pilot Explainer */}
      <div className="friendly-explainer">
        <div className="friendly-explainer-icon">📥</div>
        <div>
          <h4 className="friendly-explainer-title">One place for every import</h4>
          <p className="friendly-explainer-text">
            FinGlass provides native support for <strong>Wealthsimple custom activity statements</strong> across Chequing, Credit Cards, and Non-Registered Trade ACB tracking. Rogers Bank Mastercard statements and CRA Tax Shelters (TFSA, RRSP, FHSA) are also fully integrated. Automatic duplicate detection ensures identical transactions are never double-counted.
          </p>
        </div>
      </div>

      {activeTab === "wizard" ? (
        <>
          {/* Staged Review View (if reviewing investment ACB trades) */}
          {stagedBatch ? (
            <section className="panel" style={{ padding: 0, overflow: "hidden", marginBottom: "1.5rem" }}>
              <div className="panel-header" style={{ padding: "1.25rem 1.5rem" }}>
                <div>
                  <h3 style={{ margin: 0 }}>Review Staged Import ({stagedBatch.rows?.length || 0} rows)</h3>
                  <span className="fine">Verify transaction data before writing to the ledger. Duplicate checks run again at commit.</span>
                </div>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button
                    type="button"
                    className="secondary"
                    disabled={loading}
                    onClick={() => setStagedBatch(null)}
                  >
                    Discard Batch
                  </button>
                  <button
                    type="button"
                    disabled={loading || !stagedBatch.rows?.length}
                    onClick={handleCommitBatch}
                  >
                    <CheckCircle size={15} />
                    Commit to Ledger
                  </button>
                </div>
              </div>

              {stagedBatch.warnings && stagedBatch.warnings.length > 0 && (
                <div style={{ margin: "0.5rem 1.5rem 1rem", padding: "0.75rem 1rem", background: "var(--warning-bg)", border: "1px solid var(--warning-border)", borderRadius: "8px", fontSize: "0.85rem", color: "var(--warning-text)" }}>
                  {stagedBatch.warnings.map((w, idx) => (
                    <div key={idx} style={{ marginBottom: idx < stagedBatch.warnings.length - 1 ? "0.35rem" : 0 }}>
                      ⚠️ {w}
                    </div>
                  ))}
                </div>
              )}

              <div className="table-wrap" style={{ border: "none" }}>
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Security</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th className="num">Shares</th>
                      <th className="num">Price/Share</th>
                      <th className="num">Commission</th>
                      <th className="num">Total Amount</th>
                      <th style={{ textAlign: "center" }}>Remove</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Array.isArray(stagedBatch?.rows) ? stagedBatch.rows : []).map((row) => (
                      <tr key={row.id}>
                        <td className="mono">{formatDate(row.trade_date)}</td>
                        <td><strong className="mono">{row.security}</strong></td>
                        <td><span className="status info">{row.transaction_type}</span></td>
                        <td>
                          {row.is_duplicate ? (
                            <span className="status warning" style={{ fontSize: "0.75rem" }} title={row.duplicate_reason === "already_in_ledger" ? "Matching transaction already exists in your ledger" : "Duplicate from another uploaded document"}>
                              {row.duplicate_reason === "already_in_ledger" ? "In Ledger" : "Duplicate"}
                            </span>
                          ) : (
                            <span className="status success" style={{ fontSize: "0.75rem" }}>New</span>
                          )}
                        </td>
                        <td className="num">{Number(row.shares || 0).toFixed(4)}</td>
                        <td className="num">${Number(row.amount_per_share || 0).toFixed(4)}</td>
                        <td className="num">{Number(row.commission || 0) > 0 ? formatMoney(row.commission) : "-"}</td>
                        <td className="num font-bold">{formatMoney(row.amount)}</td>
                        <td style={{ textAlign: "center" }}>
                          <button
                            type="button"
                            className="link destructive"
                            disabled={loading}
                            onClick={() => handleDeleteStagedRow(row.id)}
                            title="Remove row"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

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
                    disabled={loading || Boolean(stagedBatch)}
                    onClick={() => { if (activeCategory !== id) changeCategory(id); }}
                  >
                    <Icon size={19} aria-hidden="true" />
                    <span>{label}</span>
                    <small>{formats.map(ext => ext.slice(1).toUpperCase()).join(" · ")}</small>
                  </button>
                );
              })}
            </div>
            {stagedBatch && <p className="fine">Finish or discard the current review before starting another import.</p>}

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
                <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
                  <label style={{ minWidth: "min(100%, 260px)" }}>
                    Import Review Workflow
                    <select
                      value={acbMode}
                      onChange={(e) => setAcbMode(e.target.value)}
                    >
                      <option value="staged">Review before importing (recommended)</option>
                      <option value="direct">Import CSV directly (skip review)</option>
                    </select>
                  </label>
                </div>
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
              disabled={loading || Boolean(stagedBatch)}
              style={{ display: "none" }}
              onChange={handleFileUpload}
            />

            <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={loading || Boolean(stagedBatch)}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={16} />
                {loading ? "Importing…" : multipleFiles ? "Choose files" : "Choose file"}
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
