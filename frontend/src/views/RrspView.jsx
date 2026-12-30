import { formatFixed, translate } from "../i18n.js";
import React, { useEffect, useState } from "react";
import { ImportButton } from "../components/ImportButton";
import { EmptyState } from "../components/EmptyState";
import { RegisteredAccountForm, RegisteredTransferForm } from "../components/RegisteredAccountForms";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { formatMoney, formatDate, formatAmountInput } from "../utils/formatters";
import { Plus, Trash2, Settings, ArrowRightLeft, AlertCircle, Building } from "lucide-react";

export function RrspView({ onImport }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();

  const [summary, setSummary] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [limits, setLimits] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [openingBalance, setOpeningBalance] = useState(null);

  // Modals
  const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
  const [roomForm, setRoomForm] = useState({ amount: "", base_year: 2024 });

  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formError, setFormError] = useState("");
  const [depositForm, setDepositForm] = useState({
    account_id: "",
    contribution_date: new Date().toISOString().split("T")[0],
    amount: "",
    contribution_type: "Deposit",
    is_unused: false, is_unused_refund: false,
    deducted_tax_year: "",
    memo: "",
  });

  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const [sumRes, accRes, limitsRes, txRes, openRes] = await Promise.all([
        api.rrsp.getSummary(),
        api.rrsp.getAccounts(),
        api.rrsp.getAnnualLimits(),
        api.rrsp.getTransactions(),
        api.rrsp.getOpeningBalance(),
      ]);
      setSummary(sumRes);
      setAccounts(Array.isArray(accRes) ? accRes : (accRes?.accounts || []));
      setLimits(Array.isArray(limitsRes) ? limitsRes : (limitsRes?.limits || []));
      setTransactions(Array.isArray(txRes) ? txRes : (txRes?.transactions || txRes?.rows || []));
      setOpeningBalance(openRes);
      if (openRes) {
        setRoomForm({
          amount: formatAmountInput(openRes.opening_balance),
          base_year: openRes.base_year || 2024,
        });
      }
    } catch (err) {
      setError(err.message || translate("Failed to load RRSP data."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveRoom = async (e) => {
    e.preventDefault();
    try {
      await api.rrsp.setOpeningBalance(Number(roomForm.amount), Number(roomForm.base_year));
      setNotice(translate("RRSP deduction room configured."));
      setIsRoomModalOpen(false);
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to update RRSP room."));
    }
  };

  const handleSaveDeposit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        rrsp_account_id: Number(depositForm.account_id),
        contribution_date: depositForm.contribution_date,
        amount: Number(depositForm.amount),
        contribution_type: depositForm.contribution_type,
        is_unused_refund: depositForm.contribution_type === "Withdrawal" && depositForm.is_unused_refund,
        is_unused: depositForm.contribution_type === "Deposit" && depositForm.is_unused,
        deducted_tax_year: depositForm.contribution_type === "Deposit" && depositForm.deducted_tax_year ? Number(depositForm.deducted_tax_year) : null,
        memo: depositForm.memo,
      };
      const result = editingId == null ? await api.rrsp.createContribution(payload) : await api.rrsp.updateTransaction(editingId, payload);
      setNotice(result?.warning || (editingId == null ? translate("RRSP transaction recorded.") : translate("RRSP transaction updated.")), result?.warning ? "warning" : "success");
      setIsDepositModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(err.message || translate("Failed to save transaction."));
    }
  };

  const handleSaveTransfer = async (transfer) => {
    await api.rrsp.createTransfer({
      from_rrsp_account_id: Number(transfer.from_account_id),
      to_rrsp_account_id: Number(transfer.to_account_id),
      transfer_date: transfer.transfer_date,
      amount: Number(transfer.amount),
      memo: "",
    });
    setNotice(translate("RRSP transfer recorded."));
    loadData();
  };

  const handleSaveAccount = async (account) => {
    await api.rrsp.createAccount({ ...account, opening_balance: 0 });
    setNotice(`${translate("Created account")} ${account.account_name}.`);
    loadData();
  };

  const handleDeleteTx = async (row) => {
    const confirmation = row.transfer_id ? translate("Delete both legs of this transfer?") : translate("Delete this RRSP record?");
    if (!window.confirm(confirmation)) return;
    try {
      const result = await api.rrsp.deleteTransaction(row.id);
      setNotice(result?.deleted === 2 ? translate("Transfer deleted.") : translate("Record deleted."));
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to delete."));
    }
  };

  const handleReset = async () => {
    if (!window.confirm(translate("WARNING: This will reset all RRSP contributions and limit history. Continue?"))) return;
    try {
      await api.rrsp.reset();
      setNotice(translate("RRSP records reset."));
      loadData();
    } catch (err) {
      setError(err.message || translate("Reset failed."));
    }
  };

  const isRoomConfigured = Boolean(
    openingBalance?.configured ||
    summary?.configured ||
    summary?.opening_balance_configured
  );

  if (loading && !summary) {
    return <div className="loading">{translate("Loading RRSP details...")}</div>;
  }

  const availableRoom = Number(summary?.total_available_room || 0);
  const remainingRoom = Number(summary?.total_remaining ?? summary?.deduction_limit_remaining ?? summary?.current_year_room ?? 0);
  const usedRoom = Number(summary?.room_used ?? summary?.total_used ?? 0);
  const totalDeposits = Number(summary?.total_deposits ?? summary?.current_year_contributions ?? 0);
  const unusedContributions = Number(summary?.total_unused_contributions ?? summary?.unused_contributions ?? 0);
  const roomStatus = summary?.room_status || (remainingRoom <= 0 && availableRoom > 0 ? "full" : "normal");

  const usedPct = availableRoom > 0 ? Math.min(100, Math.max(0, (usedRoom / availableRoom) * 100)) : 0;
  const remainingPct = availableRoom > 0 ? Math.min(100, Math.max(0, (remainingRoom / availableRoom) * 100)) : 0;

  const barColor = roomStatus === "over-limit"
    ? "var(--negative)"
    : roomStatus === "near-limit"
    ? "var(--warning-text)"
    : roomStatus === "full"
    ? "var(--positive)"
    : "var(--accent-secondary)";

  return (
    <div>
      <div className="top-bar">
        <div>
          <p className="eyebrow">{translate("CRA RETIREMENT SAVINGS")}</p>
          <h1>{translate("Registered Retirement Savings Plan (RRSP)")}</h1>
          <p>{translate("Deduction limits, carried-forward unused contributions, and tax deduction tracking.")}</p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <ImportButton onClick={onImport} />
          <button
            type="button"
            className="secondary"
            onClick={() => setIsRoomModalOpen(true)}
          >
            <Settings size={15} />
            {translate("Set Deduction Limit")}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => setIsTransferModalOpen(true)}
            disabled={accounts.length < 2}
          >
            <ArrowRightLeft size={15} />
            {translate("Transfer")}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setFormError("");
              setDepositForm({ account_id: accounts[0]?.id || "", contribution_date: new Date().toISOString().split("T")[0], amount: "", contribution_type: "Deposit", is_unused: false, is_unused_refund: false, deducted_tax_year: "", memo: "" });
              setIsDepositModalOpen(true);
            }}
          >
            <Plus size={15} />
            {translate("Add Transaction")}
          </button>
        </div>
      </div>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {!loading && !isRoomConfigured && (
        <div className="notice" style={{ marginBottom: "1.5rem", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <AlertCircle size={20} color="var(--accent-secondary)" />
            <span>
              {translate("Your baseline RRSP deduction limit has not been set. Provide your available room from your CRA Notice of Assessment.")}
            </span>
          </div>
          <button type="button" onClick={() => setIsRoomModalOpen(true)}>
            {translate("Set Limit Now")}
          </button>
        </div>
      )}

      {/* Friendly Co-Pilot Explainer */}
      <div className="friendly-explainer">
        <div className="friendly-explainer-icon">🍁</div>
        <div>
          <h4 className="friendly-explainer-title">{translate("About Your RRSP Deduction Limit")}</h4>
          <p className="friendly-explainer-text">
            {translate("The Registered Retirement Savings Plan (RRSP) cuts your tax bill today. Every dollar you deposit is")} <strong>{translate("subtracted directly from your taxable income")}</strong>{translate(", resulting in an income tax refund this tax season. Your money grows sheltered from taxes until you retire!")}
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="kpi-label">{translate("Remaining Deduction Room")}</span>
            {roomStatus && roomStatus !== "normal" && (
              <span className={`room-badge ${roomStatus}`}>
                {roomStatus.replace("-", " ")}
              </span>
            )}
          </div>
          <span className="kpi-val" style={{ color: "var(--accent-secondary)" }}>
            {formatMoney(remainingRoom)}
          </span>
          <span className="kpi-sub">
            {translate("of")} <strong className="num">{formatMoney(availableRoom)}</strong> {translate("deduction limit")}
          </span>
          <div className="room-progress-wrap">
            <div className="room-progress-track">
              <div
                className="room-progress-fill"
                style={{ width: `${usedPct}%`, background: barColor }}
              />
            </div>
            <div className="room-progress-meta">
              <span>{formatFixed(usedPct, 1)}{translate("% utilized")}</span>
              <span>{formatFixed(remainingPct, 1)}{translate("% limit left")}</span>
            </div>
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Total Contributions")}</span>
          <span className="kpi-val text-positive">
            {formatMoney(totalDeposits)}
          </span>
          <span className="kpi-sub">
            {formatFixed(usedPct, 1)}{translate("% of available deduction room")}
          </span>
          <div className="room-progress-wrap">
            <div className="room-progress-track">
              <div
                className="room-progress-fill"
                style={{ width: `${usedPct}%`, background: "var(--positive)" }}
              />
            </div>
            <div className="room-progress-meta">
              <span>{translate("Deducted room used:")} {formatMoney(usedRoom)}</span>
            </div>
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("Unused Contributions")}</span>
          <span className="kpi-val" style={{ color: "var(--warning-text)" }}>
            {formatMoney(unusedContributions)}
          </span>
          <span className="kpi-sub">{translate("Carried forward for future deduction")}</span>
          <div className="room-progress-wrap">
            <div className="room-progress-meta" style={{ marginTop: "0.85rem" }}>
              <span>{translate("Cushion remaining: {amount}", { amount: formatMoney(summary?.cushion_remaining || 2000) })}</span>
            </div>
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">{translate("RRSP Accounts")}</span>
          <span className="kpi-val">{accounts.length}</span>
          <span className="kpi-sub">
            <button type="button" className="link" onClick={() => setIsAccountModalOpen(true)} style={{ padding: 0 }}>
              {translate("+ Add institution")}
            </button>
          </span>
        </div>
      </section>

      {/* Transactions Ledger */}
      <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <div className="panel-header" style={{ padding: "1.25rem 1.5rem 0.75rem" }}>
          <h3>{translate("RRSP Contributions & Transfers Ledger")}</h3>
          <button type="button" className="link destructive" onClick={handleReset}>
            {translate("Reset RRSP")}
          </button>
        </div>

        {loading ? (
          <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading records...")}</div>
        ) : transactions.length === 0 ? (
          <EmptyState icon={Building}>
            <h3>{translate("No RRSP activity recorded")}</h3>
            <p>{translate("Record your contributions or import your CSV statement to calculate tax deduction room.")}</p>
          </EmptyState>
        ) : (
          <div className="table-wrap table-scroll" style={{ border: "none" }} tabIndex={0} role="region" aria-label={translate("RRSP transactions")}>
            <table>
              <thead>
                <tr>
                  <th>{translate("Date")}</th>
                  <th>{translate("Account")}</th>
                  <th>{translate("Type")}</th>
                  <th>{translate("Unused / Deducted")}</th>
                  <th>{translate("Memo")}</th>
                  <th className="num">{translate("Amount")}</th>
                  <th style={{ textAlign: "center" }}>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {(Array.isArray(transactions) ? transactions : []).map((t) => {
                  const linkedTransfer = Boolean(t.transfer_id);
                  const legacyTransfer = !linkedTransfer && String(t.memo || "").startsWith("[Transfer ");
                  return (
                    <tr key={t.id}>
                      <td className="mono">{formatDate(t.contribution_date)}</td>
                      <td><strong>{t.account_name || translate("RRSP")}</strong></td>
                      <td>
                        <span className="status info">
                          {translate(t.contribution_type.replace("_", " "))}
                        </span>
                      </td>
                      <td>
                        {t.is_unused_refund ? (
                          <span className="status neutral">{translate("Unused contribution refund")}</span>
                        ) : t.is_unused ? (
                          <span className="status warning">{translate("Unused")}</span>
                        ) : t.deducted_tax_year ? (
                          <span className="status positive">{translate("Deducted")} {t.deducted_tax_year}</span>
                        ) : (
                          <span className="fine">{translate("Standard")}</span>
                        )}
                      </td>
                      <td className="fine">{t.memo || "-"}</td>
                      <td className="num font-bold text-positive">
                        {formatMoney(t.amount)}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        {(t.contribution_type === "Deposit" || t.contribution_type === "Withdrawal") && !linkedTransfer && !legacyTransfer && <button type="button" className="link" aria-label={`${translate("Edit transaction")} ${t.id}`} onClick={() => { setFormError(""); setEditingId(t.id); setDepositForm({ account_id: t.rrsp_account_id, contribution_date: t.contribution_date, amount: formatAmountInput(t.amount), contribution_type: t.contribution_type, is_unused: !!t.is_unused, is_unused_refund: !!t.is_unused_refund, deducted_tax_year: t.deducted_tax_year ?? "", memo: t.memo || "" }); setIsDepositModalOpen(true); }}>{translate("Edit")}</button>}
                        {!legacyTransfer && <button
                          type="button"
                          className="link destructive"
                          onClick={() => handleDeleteTx(t)}
                          title={linkedTransfer ? translate("Delete linked transfer") : translate("Delete record")}
                          aria-label={linkedTransfer ? translate("Delete linked transfer") : translate("Delete record")}
                        >
                          <Trash2 size={14} />
                        </button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Baseline Room Modal */}
      {isRoomModalOpen && (
        <div className="modal-overlay" onClick={() => setIsRoomModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{translate("CRA DEDUCTION LIMIT SETUP")}</p>
            <h2>{translate("Configure RRSP Deduction Room")}</h2>
            <form onSubmit={handleSaveRoom} className="stack">
              <label>
                {translate("Base Tax Year")}
                <input
                  type="number"
                  required
                  min="2000"
                  max="2035"
                  value={roomForm.base_year}
                  onChange={(e) => setRoomForm({ ...roomForm, base_year: e.target.value })}
                />
              </label>

              <label>
                {translate("Available Deduction Limit (CAD)")}
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder={translate("e.g. 25000")}
                  value={roomForm.amount}
                  onChange={(e) => setRoomForm({ ...roomForm, amount: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsRoomModalOpen(false)}>
                  {translate("Cancel")}
                </button>
                <button type="submit">{translate("Save Limit")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Contribution Modal */}
      {isDepositModalOpen && (
        <div className="modal-overlay" onClick={() => setIsDepositModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">{translate("RECORD CONTRIBUTION")}</p>
            <h2>{editingId == null ? translate("Add RRSP Contribution") : translate("Edit RRSP Transaction")}</h2>
            <form onSubmit={handleSaveDeposit} className="stack">
              {formError && <div className="error-banner" role="alert">{formError}</div>}
              <label>
                <span>{translate("Account")}</span>
                <select
                  required
                  value={depositForm.account_id}
                  onChange={(e) => setDepositForm({ ...depositForm, account_id: e.target.value })}
                >
                  <option value="">{translate("Select account...")}</option>
                  {(Array.isArray(accounts) ? accounts : []).map((a) => (
                    <option key={a.id} value={a.id}>{a.account_name}</option>
                  ))}
                </select>
              </label>

              <label>{translate("Type")}<select value={depositForm.contribution_type} onChange={(e) => setDepositForm({ ...depositForm, contribution_type: e.target.value, is_unused: false, is_unused_refund: false, deducted_tax_year: "" })}><option value="Deposit">{translate("Deposit")}</option><option value="Withdrawal">{translate("Withdrawal")}</option></select></label>

              <div className="form-grid-2">
                <label>
                  <span>{translate("Amount (CAD)")}</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={depositForm.amount}
                    onChange={(e) => setDepositForm({ ...depositForm, amount: e.target.value })}
                  />
                </label>

                <label>
                  <span>{translate("Contribution Date")}</span>
                  <input
                    type="date"
                    required
                    value={depositForm.contribution_date}
                    onChange={(e) => setDepositForm({ ...depositForm, contribution_date: e.target.value })}
                  />
                </label>
              </div>

              {depositForm.contribution_type === "Deposit" && <div className="form-grid-2">
                <label className="checkbox-label" style={{ marginTop: "1.5rem" }}>
                  <input
                    type="checkbox"
                    checked={depositForm.is_unused}
                    onChange={(e) => setDepositForm({ ...depositForm, is_unused: e.target.checked })}
                  />
                  {translate("Mark as Unused Contribution")}
                </label>

                <label>
                  <span>{translate("Deducted in Tax Year (optional)")}</span>
                  <input
                    type="number"
                    placeholder={translate("e.g. 2024")}
                    value={depositForm.deducted_tax_year}
                    onChange={(e) => setDepositForm({ ...depositForm, deducted_tax_year: e.target.value })}
                  />
                </label>
              </div>}

              {depositForm.contribution_type === "Withdrawal" && (
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={depositForm.is_unused_refund}
                    onChange={(e) => setDepositForm({ ...depositForm, is_unused_refund: e.target.checked })}
                  />
                  {translate("Refund of unused contributions")}
                </label>
              )}

              <label>
                <span>{translate("Memo / Note")}</span>
                <input
                  type="text"
                  placeholder={translate("e.g. Employer matching plan")}
                  value={depositForm.memo}
                  onChange={(e) => setDepositForm({ ...depositForm, memo: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsDepositModalOpen(false)}>
                  {translate("Cancel")}
                </button>
                <button type="submit">{editingId == null ? translate("Record Transaction") : translate("Save Changes")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <RegisteredTransferForm
        open={isTransferModalOpen}
        accountType="RRSP"
        accounts={accounts}
        onClose={() => setIsTransferModalOpen(false)}
        onSave={handleSaveTransfer}
      />
      <RegisteredAccountForm
        open={isAccountModalOpen}
        accountType="RRSP"
        namePlaceholder={translate("e.g. Questrade RRSP")}
        numberPlaceholder={translate("e.g. ACT_RRSP_001")}
        onClose={() => setIsAccountModalOpen(false)}
        onSave={handleSaveAccount}
      />
    </div>
  );
}
