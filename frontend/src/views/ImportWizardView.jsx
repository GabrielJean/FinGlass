import { locale, translate } from "../i18n.js";
import React, { useState, useRef, useEffect } from "react";
import { ActionNotice } from "../components/ActionNotice";
import { ImportDocumentGuide, importSources } from "../components/ImportDocumentGuide";
import { ImportPreview } from "../components/ImportPreview";
import { api } from "../api";
import { IMPORT_TYPES, normalizeImportCategory } from "../utils/importNavigation";
import { useActionNotice } from "../utils/useActionNotice";
import { detectWealthsimpleActivityCategory, isWealthsimpleActivity } from "../utils/wealthsimpleActivity";
import {
  Upload,
  Download,
  AlertTriangle,
  CreditCard,
  Building2,
  TrendingUp,
  PieChart,
  Sparkles,
  Banknote,
  Landmark,
} from "lucide-react";

const typeIcons = {
  auto: Sparkles, holdings: PieChart, acb: TrendingUp,
  chequing: Building2, credit: CreditCard, paychecks: Banknote,
  "registered-wealthsimple": Landmark,
};
const registeredTemplates = ["tfsa", "rrsp", "fhsa"];

function duplicateSummary(count) {
  return count === 1
    ? translate("Skipped {count} duplicate.", { count: count.toLocaleString(locale) })
    : translate("Skipped {count} duplicates.", { count: count.toLocaleString(locale) });
}

export function ImportWizardView({ onNavigate, initialCategory = "auto", initialTab = "wizard", initialAccountLabel = "", initialCardLabel = "" }) {
  const [activeTab, setActiveTab] = useState(initialTab === "backup" ? "backup" : "wizard");
  const [activeCategory, setActiveCategory] = useState(() => normalizeImportCategory(initialCategory));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();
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
  const titleRef = useRef(null);
  const returnFocusAfterReview = useRef(false);
  const importType = IMPORT_TYPES.find((type) => type.id === activeCategory);
  const fileTypes = importType.formats;
  const multipleFiles = importType.multiple;
  const customRegistered = registeredTemplates.includes(activeCategory);
  const registered = customRegistered || activeCategory === "registered-wealthsimple";

  useEffect(() => {
    setActiveTab(initialTab === "backup" ? "backup" : "wizard");
  }, [initialTab]);

  useEffect(() => {
    if (!preview && !stagedBatch && returnFocusAfterReview.current) {
      returnFocusAfterReview.current = false;
      titleRef.current?.focus();
    }
  }, [preview, stagedBatch]);

  const changeCategory = (category) => {
    setActiveCategory(category);
    setError("");
    if (onNavigate) onNavigate("import", { category });
  };

  const changeTab = (tab) => {
    setActiveTab(tab);
    setError("");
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

    let text;
    try {
      text = await file.slice(0, 4096).text();
    } catch {
      return "acb";
    }
    const header = text.split(/\r\n|[\r\n]/, 1)[0];
    if (isWealthsimpleActivity(header)) {
      return detectWealthsimpleActivityCategory(await file.text());
    }

    if (text) {
      const lower = text.toLowerCase();
      const lowerHeader = header.toLowerCase();
      if (lowerHeader.includes("pay date") && lowerHeader.includes("cheque number") && lowerHeader.includes("gross")) {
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
          throw new Error(translate("Choose files of the same import type. Import different statement types separately."));
        }
      }

      const targetType = IMPORT_TYPES.find((type) => type.id === targetCat);
      if (!targetType.multiple && files.length > 1) {
        throw new Error(translate("{type} imports accept one file at a time.", { type: targetType.label }));
      }
      if (files.some((file) => !targetType.formats.some((extension) => file.name.toLowerCase().endsWith(extension)))) {
        throw new Error(translate("{type} accepts {formats} files. Check the document guide and choose the matching export.", { type: targetType.label, formats: targetType.formats.join(translate(" or ")) }));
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
        "registered-wealthsimple": api.imports.importWealthsimpleRegistered,
        tfsa: api.tfsa.importCsv,
        rrsp: api.rrsp.importCsv,
        fhsa: api.fhsa.importCsv,
      }[targetCat];
      formData.append("preview_only", "true");
      const result = await submit(formData);
      const { rows } = result;
      if (!Array.isArray(rows) || !rows.length) throw new Error(translate("No rows available to preview."));
      const registered = ["tfsa", "rrsp", "fhsa"].includes(targetCat);
      const importMode = result.import_mode === "append" ? "append" : registered ? "replace_all" : null;
      setPreview({
        type: targetType, files, rows, formData, submit, importMode,
        skippedActivity: result.skipped_activity,
        unclassifiedActivity: result.unclassified_activity,
        ignoredOtherAccounts: result.ignored_other_accounts,
        reviewWithdrawals: result.review_withdrawals,
      });
    } catch (err) {
      setError(err.message || translate("Failed to process import document(s)."));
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
      const { type, submit, importMode } = preview;
      const formData = new FormData();
      for (const [key, value] of preview.formData) {
        if (key !== "preview_only") formData.append(key, value);
      }
      if (importMode) formData.append("overwrite_mode", importMode);
      if (importMode === "replace_all") {
        formData.append("overwrite_confirm", "REPLACE");
      }
      const result = await submit(formData);
      const holdings = type.id === "holdings";
      const inserted = result.inserted ?? result.imported ?? result.imported_count;
      const count = (inserted ?? 0) + (result.transfers ?? 0);
      const updated = holdings ? result.updated ?? 0 : 0;
      const skipped = result.duplicates_skipped ?? result.skipped ?? 0;
      const setup = result.setup_rows_parsed ?? 0;
      const summary = [];
      if (holdings && result.overwritten) summary.push(translate("Replaced your holdings snapshot."));
      if (count && holdings) summary.push(count === 1
        ? translate("Imported {count} position.", { count: count.toLocaleString(locale) })
        : translate("Imported {count} positions.", { count: count.toLocaleString(locale) }));
      if (count && !holdings) summary.push(count === 1
        ? translate("Imported {count} row.", { count: count.toLocaleString(locale) })
        : translate("Imported {count} rows.", { count: count.toLocaleString(locale) }));
      if (updated) summary.push(updated === 1
        ? translate("Applied {count} holdings update.", { count: updated.toLocaleString(locale) })
        : translate("Applied {count} holdings updates.", { count: updated.toLocaleString(locale) }));
      if (setup) summary.push(setup === 1
        ? translate("Applied {count} setup row.", { count: setup.toLocaleString(locale) })
        : translate("Applied {count} setup rows.", { count: setup.toLocaleString(locale) }));
      const changed = summary.length > 0;
      if (!changed) summary.push(inserted === 0 ? translate("No new rows were imported.") : translate("Import completed."));
      if (skipped) summary.push(duplicateSummary(skipped));
      setNotice(`${type.label} · ${summary.join(" ")}`, changed ? "success" : "info");
      setLastImportCategory(type.id === "registered-wealthsimple" ? null : type.id === "credit" ? "credit-card" : type.id);
      returnFocusAfterReview.current = true;
      setPreview(null);
    } catch (err) {
      setError(err.message || translate("Failed to import files."));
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
      const committed = res.committed_rows ?? res.inserted;
      const skipped = res.skipped_duplicates ?? res.skipped_existing ?? res.skipped ?? 0;
      if (res.already_committed) {
        setNotice(translate("This batch was already committed."), "info");
      } else {
        const summary = committed > 0
          ? committed === 1
            ? translate("Committed {count} transaction to the ACB ledger.", { count: committed.toLocaleString(locale) })
            : translate("Committed {count} transactions to the ACB ledger.", { count: committed.toLocaleString(locale) })
          : committed === 0 ? translate("No new transactions were added to the ACB ledger.") : translate("Import review completed.");
        setNotice(skipped ? `${summary} ${duplicateSummary(skipped)}` : summary, committed > 0 ? "success" : "info");
      }
      returnFocusAfterReview.current = true;
      setStagedBatch(null);
      setLastImportCategory("acb");
    } catch (err) {
      setError(err.message || translate("Failed to commit staged batch."));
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
      setError(err.message || translate("Failed to remove staged row."));
    } finally {
      setLoading(false);
    }
  };

  const handleBackupUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!window.confirm(translate("Restore this portfolio archive into your account? Matching records may be updated."))) return;

    setLoading(true);
    setError("");
    setNotice("");
    setLastImportCategory(null);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const { total_inserted: added, total_updated: matched } = await api.imports.importBackup(formData);
      const summary = [translate("Portfolio archive restored.")];
      if (added) summary.push(added === 1
        ? translate("Added {count} record.", { count: added.toLocaleString(locale) })
        : translate("Added {count} records.", { count: added.toLocaleString(locale) }));
      if (matched) summary.push(matched === 1
        ? translate("Matched or updated {count} existing record.", { count: matched.toLocaleString(locale) })
        : translate("Matched or updated {count} existing records.", { count: matched.toLocaleString(locale) }));
      if (added === 0 && matched === 0) summary.push(translate("No records were added or matched."));
      setNotice(summary.join(" "), added === 0 && matched === 0 ? "info" : "success");
    } catch (err) {
      setError(err.message || translate("Failed to restore backup snapshot."));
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
          <h1 ref={titleRef} tabIndex={-1}>{preview || stagedBatch ? translate("Review import") : translate("Import data")}</h1>
          {!preview && !stagedBatch && activeTab === "wizard" && <p>{translate("Find the right export, then preview your data before importing it.")}</p>}
        </div>

        {!preview && !stagedBatch && <div className="tabs" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={`tab-btn ${activeTab === "wizard" ? "active" : ""}`}
            disabled={loading}
            onClick={() => changeTab("wizard")}
          >
            {translate("Import data")}
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === "backup" ? "active" : ""}`}
            disabled={loading}
            onClick={() => changeTab("backup")}
          >
            {translate("Backups & exports")}
          </button>
        </div>}
      </div>

      {/* Notifications & Success Banners */}
      {error && <div className="error-banner" role="alert" style={{ marginBottom: "1rem" }}>{error}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")}>
        {lastImportCategory && onNavigate && (
          <button type="button" className="link" onClick={() => onNavigate(lastImportCategory)}>
            {notice?.tone === "success" ? translate("View imported data →") : translate("View data →")}
          </button>
        )}
      </ActionNotice>

      {preview || stagedBatch ? (
        <ImportPreview
          preview={preview || stagedBatch}
          loading={loading}
          onCancel={() => {
            returnFocusAfterReview.current = true;
            setPreview(null);
            setStagedBatch(null);
            setError("");
          }}
          onConfirm={stagedBatch ? handleCommitBatch : confirmImport}
          onRemove={stagedBatch ? handleDeleteStagedRow : undefined}
        />
      ) : activeTab === "wizard" ? (
        <>
          <section className="panel import-type-panel" aria-labelledby="import-types-heading">
            <h2 id="import-types-heading">{translate("What do you want to import?")}</h2>
            <div className="import-types" role="group" aria-labelledby="import-types-heading">
              {IMPORT_TYPES.filter(({ id }) => !registeredTemplates.includes(id)).map(({ id, label, formats }) => {
                const Icon = typeIcons[id];
                const registeredCard = id === "registered-wealthsimple";
                const selected = registeredCard ? registered : activeCategory === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    disabled={loading}
                    onClick={() => { if (!selected) changeCategory(id); }}
                  >
                    <Icon size={19} aria-hidden="true" />
                    <span>{registeredCard ? translate("Registered accounts") : label}</span>
                    <small>{importSources[id] && `${importSources[id]} · `}{formats.map(ext => ext.slice(1).toUpperCase()).join(" / ")}</small>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="panel import-upload-panel" aria-labelledby="import-upload-heading">
            <div className="import-upload-heading">
              <h2 id="import-upload-heading">{activeCategory === "auto" ? translate("Upload a file you already have") : registered ? translate("Registered accounts") : importType.label}</h2>
              {registered && (
                <div className="import-upload-options">
                  <label>
                    {translate("Import source")}
                    <select
                      value={customRegistered ? "custom" : "wealthsimple"}
                      onChange={(e) => changeCategory(e.target.value === "custom" ? "tfsa" : "registered-wealthsimple")}
                      disabled={loading}
                    >
                      <option value="wealthsimple">{translate("Wealthsimple")}</option>
                      <option value="custom">{translate("Custom import")}</option>
                    </select>
                  </label>
                  {customRegistered && (
                    <label>
                      {translate("Account type")}
                      <select value={activeCategory} onChange={(e) => changeCategory(e.target.value)} disabled={loading}>
                        {registeredTemplates.map((category) => <option key={category} value={category}>{translate(category.toUpperCase())}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              )}
              {activeCategory === "credit" && (
                <label>
                  {translate("Card issuer")}
                  <select value={creditProvider} onChange={(e) => setCreditProvider(e.target.value)} disabled={loading}>
                    <option value="auto">{translate("Auto-detect issuer")}</option>
                    <option value="wealthsimple">{translate("Wealthsimple")}</option>
                    <option value="rogers">{translate("Rogers Bank")}</option>
                  </select>
                </label>
              )}
            </div>

            <ImportDocumentGuide category={activeCategory} creditProvider={creditProvider} />

            {activeCategory === "chequing" && (
              <div className="import-destination">
                <label>
                  {translate("Destination account")}
                  <select value={chequingLabel} onChange={(e) => setChequingLabel(e.target.value)} disabled={loading}>
                    <option value="">{translate("Use account from statement")}</option>
                    {chequingAccounts.map((account) => (
                      <option key={account} value={account}>{account}</option>
                    ))}
                    <option value="__new__">{translate("Create a new account label")}</option>
                  </select>
                </label>
                {chequingLabel === "__new__" && (
                  <label>
                    {translate("New account name")}
                    <input value={customChequingLabel} onChange={(e) => setCustomChequingLabel(e.target.value)} disabled={loading} autoFocus />
                  </label>
                )}
              </div>
            )}

            {activeCategory === "credit" && (
              <div className="import-destination">
                <label>
                  {translate("Destination card")}
                  <select value={cardLabel} onChange={(e) => setCardLabel(e.target.value)} disabled={loading}>
                    <option value="">{translate("Use card from statement")}</option>
                    {creditCards.map((card) => (
                      <option key={card} value={card}>{card}</option>
                    ))}
                    <option value="__new__">{translate("Create a new card label")}</option>
                  </select>
                </label>
                {cardLabel === "__new__" && (
                  <label>
                    {translate("New card name")}
                    <input value={customCardLabel} onChange={(e) => setCustomCardLabel(e.target.value)} disabled={loading} autoFocus />
                  </label>
                )}
              </div>
            )}

            <input
              id="import-files"
              aria-label={translate("Files to import")}
              type="file"
              ref={fileInputRef}
              accept={fileTypes.join(",")}
              multiple={multipleFiles}
              disabled={loading}
              style={{ display: "none" }}
              onChange={handleFileUpload}
            />

            <div className="import-upload-actions">
              <button
                type="button"
                aria-describedby="import-file-hint"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={16} aria-hidden="true" />
                {loading ? translate("Preparing preview…") : multipleFiles ? translate("Choose files") : translate("Choose file")}
              </button>
              <p id="import-file-hint" className="fine" role="status">
                {loading ? translate("Reading your files…") : `${fileTypes.map((extension) => extension.slice(1).toUpperCase()).join(translate(" or "))} · ${multipleFiles ? translate("One or more files") : translate("One file")} ${translate("· Review before importing")}`}
              </p>
            </div>
          </section>
        </>
      ) : (
        /* Database Backup & Full Export Section */
        <>
          <section className="panel stack">
            <div className="panel-header">
              <h3>{translate("Portfolio archive")}</h3>
            </div>
            <p className="fine">
              {translate("Download your investment trades, holdings, net worth, banking records, paychecks, registered contributions and room settings, and retirement plan.")}
            </p>

            <div>
              <a
                href="/api/export/all"
                download="finglass_full_export.zip"
                style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "0.5rem", padding: "0.75rem 1.25rem", borderRadius: "9px", background: "var(--accent)", color: "var(--accent-text)", fontWeight: 800 }}
              >
                <Download size={16} />
                {translate("Download Full Archive (.ZIP)")}
              </a>
            </div>
          </section>

          <section className="panel stack">
            <div className="panel-header">
              <h3>{translate("Restore portfolio archive")}</h3>
            </div>
            <div className="notice" style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
              <AlertTriangle size={20} color="var(--warning-text)" />
              <span>
                <strong>{translate("Restore an exported ZIP archive:")}</strong> {translate("Matching records in your account may be updated. Whole-application SQLite database restore is a separate action in Admin Control.")}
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
                {loading ? translate("Restoring archive…") : translate("Restore ZIP archive")}
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
