import React, { useEffect, useState } from "react";
import { ImportButton } from "../components/ImportButton";
import { EmptyState } from "../components/EmptyState";
import { RegisteredAccountForm, RegisteredTransferForm } from "../components/RegisteredAccountForms";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { formatMoney, formatDate, formatAmountInput } from "../utils/formatters";
import { Plus, Trash2, Settings, ArrowRightLeft, AlertCircle, ShieldCheck } from "lucide-react";

export function TfsaView({ onImport }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();

  const [summary, setSummary] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [transactions, setTransactions] = useState([]);

  // Modals
  const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
  const [roomForm, setRoomForm] = useState({ amount: "", base_year: new Date().getFullYear() });

  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formError, setFormError] = useState("");
  const [depositForm, setDepositForm] = useState({
    account_id: "",
    contribution_date: new Date().toISOString().split("T")[0],
    amount: "",
    contribution_type: "Deposit",
    memo: "",
  });

  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const [sumRes, accRes, txRes] = await Promise.all([
        api.tfsa.getSummary(),
        api.tfsa.getAccounts(),
        api.tfsa.getTransactions(),
      ]);
      setSummary(sumRes);
      setAccounts(Array.isArray(accRes) ? accRes : (accRes?.accounts || []));
      setTransactions(Array.isArray(txRes) ? txRes : (txRes?.transactions || txRes?.rows || []));
      setRoomForm({
        amount: sumRes.opening_balance_confirmed ? formatAmountInput(sumRes.opening_balance) : "",
        base_year: sumRes.opening_balance_confirmed ? sumRes.opening_balance_base_year : sumRes.current_year,
      });
    } catch (err) {
      setError(err.message || "Failed to load TFSA details.");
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
      await api.tfsa.setOpeningBalance(Number(roomForm.amount), Number(roomForm.base_year));
      setNotice("TFSA starting room saved.");
      setIsRoomModalOpen(false);
      loadData();
    } catch (err) {
      setError(err.message || "Failed to update TFSA room.");
    }
  };

  const handleSaveDeposit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        tfsa_account_id: Number(depositForm.account_id),
        contribution_date: depositForm.contribution_date,
        amount: Number(depositForm.amount),
        contribution_type: depositForm.contribution_type,
        memo: depositForm.memo,
      };
      const result = editingId == null ? await api.tfsa.createContribution(payload) : await api.tfsa.updateTransaction(editingId, payload);
      setNotice(result?.warning || (editingId == null ? `TFSA ${depositForm.contribution_type.toLowerCase()} recorded.` : "TFSA transaction updated."), result?.warning ? "warning" : "success");
      setIsDepositModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(err.message || "Failed to save transaction.");
    }
  };

  const handleSaveTransfer = async (transfer) => {
    await api.tfsa.createTransfer({
      from_tfsa_account_id: Number(transfer.from_account_id),
      to_tfsa_account_id: Number(transfer.to_account_id),
      transfer_date: transfer.transfer_date,
      amount: Number(transfer.amount),
      memo: "",
    });
    setNotice("TFSA institution transfer recorded.");
    loadData();
  };

  const handleSaveAccount = async (account) => {
    await api.tfsa.createAccount({ ...account, opening_balance: 0 });
    setNotice(`Created account ${account.account_name}.`);
    loadData();
  };

  const handleDeleteTx = async (row) => {
    const confirmation = row.transfer_id ? "Delete both legs of this transfer?" : "Delete this TFSA record?";
    if (!window.confirm(confirmation)) return;
    try {
      const result = await api.tfsa.deleteTransaction(row.id);
      setNotice(result?.deleted === 2 ? "Transfer deleted." : "Record deleted.");
      loadData();
    } catch (err) {
      setError(err.message || "Failed to delete.");
    }
  };

  const handleReset = async () => {
    if (!window.confirm("WARNING: This will reset all TFSA contributions and room history. Continue?")) return;
    try {
      await api.tfsa.reset();
      setNotice("TFSA room and records have been reset.");
      loadData();
    } catch (err) {
      setError(err.message || "Reset failed.");
    }
  };

  if (loading && !summary) {
    return <div className="loading">Loading TFSA details...</div>;
  }

  const availableRoom = Number(summary?.total_available_room || 0);
  const remainingRoom = Number(summary?.total_remaining ?? summary?.current_year_room ?? 0);
  const usedRoom = Number(summary?.room_used ?? summary?.total_used ?? 0);
  const totalDeposits = Number(summary?.total_deposits ?? summary?.current_year_contributions ?? 0);
  const totalWithdrawals = Number(summary?.total_withdrawals ?? summary?.current_year_withdrawals ?? 0);
  const roomStatus = summary?.room_status || (remainingRoom <= 0 && availableRoom > 0 ? "full" : "normal");
  const roomEstimated = summary?.opening_balance_confirmed === false;
  const annualLimits = summary?.available_annual_limits ?? [];
  const firstAnnualYear = annualLimits.at(-1)?.year;
  const lastAnnualYear = annualLimits[0]?.year;
  const annualYears = firstAnnualYear === lastAnnualYear ? firstAnnualYear : `${firstAnnualYear}–${lastAnnualYear}`;

  const usedPct = availableRoom > 0 ? Math.min(100, Math.max(0, (usedRoom / availableRoom) * 100)) : 0;
  const remainingPct = availableRoom > 0 ? Math.min(100, Math.max(0, (remainingRoom / availableRoom) * 100)) : 0;

  const barColor = roomEstimated ? "var(--accent)" : roomStatus === "over-limit"
    ? "var(--negative)"
    : roomStatus === "near-limit"
    ? "var(--warning-text)"
    : roomStatus === "full"
    ? "var(--positive)"
    : "var(--accent)";

  return (
    <div>
      <div className="top-bar">
        <div>
          <p className="eyebrow">CRA REGISTERED TAX SHELTER</p>
          <h1>Tax-Free Savings Account (TFSA)</h1>
          <p>Track TFSA contribution room, withdrawals, and institution transfers.</p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <ImportButton onClick={onImport} />
          <button
            type="button"
            className="secondary"
            onClick={() => setIsRoomModalOpen(true)}
          >
            <Settings size={15} />
            Set CRA Room
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => setIsTransferModalOpen(true)}
            disabled={accounts.length < 2}
          >
            <ArrowRightLeft size={15} />
            Transfer
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setFormError("");
              setDepositForm({ account_id: accounts[0]?.id || "", contribution_date: new Date().toISOString().split("T")[0], amount: "", contribution_type: "Deposit", memo: "" });
              setIsDepositModalOpen(true);
            }}
          >
            <Plus size={15} />
            Add Deposit/Withdrawal
          </button>
        </div>
      </div>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {!loading && roomEstimated && (
        <div className="notice" style={{ marginBottom: "1.5rem", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <AlertCircle size={20} color="var(--accent)" />
            <span>
              {summary.base_year_annual_room_included
                ? `This estimate counts annual limits starting in ${summary.opening_balance_base_year}. Any unused room before that year is missing from the estimate.`
                : "Set your January 1 TFSA contribution room to check your remaining room and any excess."}
            </span>
          </div>
          <button type="button" onClick={() => setIsRoomModalOpen(true)}>
            Set Room Now
          </button>
        </div>
      )}

      {/* Friendly Co-Pilot Explainer */}
      <div className="friendly-explainer">
        <div className="friendly-explainer-icon">🇨🇦</div>
        <div>
          <h4 className="friendly-explainer-title">About Your TFSA Contribution Room</h4>
          <p className="friendly-explainer-text">
            The Tax-Free Savings Account (TFSA) is Canada's most powerful tax shelter. Any money you deposit grows <strong>100% tax-free</strong>. You can withdraw your money at any time without paying income tax, and whatever amount you withdraw is added back to your contribution room on January 1st of the following year!
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="kpi-label">Remaining TFSA Room</span>
            {roomEstimated ? <span className="status info">Estimate</span> : roomStatus !== "normal" && (
              <span className={`room-badge ${roomStatus}`}>
                {roomStatus.replace("-", " ")}
              </span>
            )}
          </div>
          <span className="kpi-val" style={{ color: "var(--accent)" }}>
            {formatMoney(remainingRoom)}
          </span>
          <span className="kpi-sub">
            of <strong className="num">{formatMoney(availableRoom)}</strong> in opening room and annual limits
          </span>
          {summary?.opening_balance_confirmed && (
            <span className="kpi-sub">
              {formatMoney(summary.opening_balance)} opening room on Jan 1, {summary.opening_balance_base_year}
              {annualLimits.length > 0 && <> + {formatMoney(summary.total_annual_room)} in annual limits ({annualYears})</>}
            </span>
          )}
          {roomStatus === "over-limit" && (
            <span className={roomEstimated ? "kpi-sub" : "kpi-sub negative"}>
              <strong className="num">{formatMoney(summary.over_contribution_amount)}</strong> {roomEstimated ? "possible excess" : "over the limit"}
            </span>
          )}
          <div className="room-progress-wrap">
            <div className="room-progress-track">
              <div
                className="room-progress-fill"
                style={{ width: `${usedPct}%`, background: barColor }}
              />
            </div>
            <div className="room-progress-meta">
              <span>{usedPct.toFixed(1)}% utilized</span>
              <span>{remainingPct.toFixed(1)}% room left</span>
            </div>
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Total Deposits</span>
          <span className="kpi-val text-positive">
            {formatMoney(totalDeposits)}
          </span>
          <span className="kpi-sub">
            {usedPct.toFixed(1)}% of total available room
          </span>
          <div className="room-progress-wrap">
            <div className="room-progress-track">
              <div
                className="room-progress-fill"
                style={{ width: `${usedPct}%`, background: "var(--positive)" }}
              />
            </div>
            <div className="room-progress-meta">
              <span>Net room used: {formatMoney(usedRoom)}</span>
            </div>
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Total Withdrawals</span>
          <span className="kpi-val">
            {formatMoney(totalWithdrawals)}
          </span>
          <span className="kpi-sub">Re-added to room on Jan 1 next year</span>
          <div className="room-progress-wrap">
            <div className="room-progress-meta" style={{ marginTop: "0.85rem" }}>
              <span>Eligible added: {formatMoney(summary?.room_withdrawals_eligible || 0)}</span>
              <span>Pending: {formatMoney(summary?.room_withdrawals_pending || 0)}</span>
            </div>
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">TFSA Accounts</span>
          <span className="kpi-val">{accounts.length}</span>
          <span className="kpi-sub">
            <button type="button" className="link" onClick={() => setIsAccountModalOpen(true)} style={{ padding: 0 }}>
              + Add institution
            </button>
          </span>
        </div>
      </section>

      {/* Transactions Ledger */}
      <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <div className="panel-header" style={{ padding: "1.25rem 1.5rem 0.75rem" }}>
          <h3>TFSA Transactions Ledger</h3>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button type="button" className="link destructive" onClick={handleReset}>
              Reset TFSA
            </button>
          </div>
        </div>

        {loading ? (
          <div className="loading" style={{ minHeight: "200px" }}>Loading records...</div>
        ) : transactions.length === 0 ? (
          <EmptyState icon={ShieldCheck}>
            <h3>No TFSA activity recorded</h3>
            <p>Log your contributions or import your statements to calculate your remaining CRA room.</p>
          </EmptyState>
        ) : (
          <div className="table-wrap table-scroll" style={{ border: "none" }} tabIndex={0} role="region" aria-label="TFSA transactions">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Account</th>
                  <th>Type</th>
                  <th>Memo / Details</th>
                  <th className="num">Amount</th>
                  <th style={{ textAlign: "center" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(Array.isArray(transactions) ? transactions : []).map((t) => {
                  const isDeposit = t.contribution_type.toLowerCase() === "deposit" || t.contribution_type.toLowerCase() === "contribution";
                  const isWithdrawal = t.contribution_type.toLowerCase() === "withdrawal";
                  const linkedTransfer = Boolean(t.transfer_id);
                  const legacyTransfer = !linkedTransfer && String(t.memo || "").startsWith("[Transfer ");

                  return (
                    <tr key={t.id}>
                      <td className="mono">{formatDate(t.contribution_date)}</td>
                      <td>
                        <strong>{t.account_name || "TFSA"}</strong>
                      </td>
                      <td>
                        <span
                          className={`status ${
                            isDeposit ? "positive" : isWithdrawal ? "warning" : "info"
                          }`}
                        >
                          {t.contribution_type.replace("_", " ")}
                        </span>
                      </td>
                      <td className="fine">{t.memo || "-"}</td>
                      <td
                        className={`num font-bold ${
                          isDeposit ? "text-positive" : isWithdrawal ? "text-negative" : ""
                        }`}
                      >
                        {formatMoney(t.amount)}
                      </td>
                      <td style={{ textAlign: "center" }}>
                        {(t.contribution_type === "Deposit" || t.contribution_type === "Withdrawal") && !linkedTransfer && !legacyTransfer && <button type="button" className="link" aria-label={`Edit transaction ${t.id}`} onClick={() => { setFormError(""); setEditingId(t.id); setDepositForm({ account_id: t.tfsa_account_id, contribution_date: t.contribution_date, amount: formatAmountInput(t.amount), contribution_type: t.contribution_type, memo: t.memo || "" }); setIsDepositModalOpen(true); }}>Edit</button>}
                        {!legacyTransfer && <button
                          type="button"
                          className="link destructive"
                          onClick={() => handleDeleteTx(t)}
                          title={linkedTransfer ? "Delete linked transfer" : "Delete record"}
                          aria-label={linkedTransfer ? "Delete linked transfer" : "Delete record"}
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

      {/* CRA Room Baseline Modal */}
      {isRoomModalOpen && (
        <div className="modal-overlay" onClick={() => setIsRoomModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">CRA BASELINE SETUP</p>
            <h2>Configure TFSA Contribution Room</h2>
            <p className="fine">
              Enter your TFSA contribution room as of January 1 of the selected year, before any contributions that year. This amount includes that year’s annual limit, unused room carried forward, and eligible withdrawals added back on January 1.
            </p>
            <p className="fine">
              FinGlass keeps your full transaction history. It uses the amount you enter as the starting balance, applies transactions from that date onward, and adds new annual limits starting the next year.
            </p>

            <form onSubmit={handleSaveRoom} className="stack">
              <label>
                Base Tax Year
                <input
                  type="number"
                  required
                  min="2009"
                  max="2035"
                  value={roomForm.base_year}
                  onChange={(e) => setRoomForm({ ...roomForm, base_year: e.target.value })}
                />
              </label>

              <label>
                Available Room on Jan 1 of Base Year (CAD)
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="e.g. 35000"
                  value={roomForm.amount}
                  onChange={(e) => setRoomForm({ ...roomForm, amount: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsRoomModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit">Save Baseline Room</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Deposit / Withdrawal Modal */}
      {isDepositModalOpen && (
        <div className="modal-overlay" onClick={() => setIsDepositModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">RECORD TRANSACTION</p>
            <h2>{editingId == null ? "Add TFSA Deposit or Withdrawal" : "Edit TFSA Transaction"}</h2>

            <form onSubmit={handleSaveDeposit} className="stack">
              {formError && <div className="error-banner" role="alert">{formError}</div>}
              <div className="form-grid-2">
                <label>
                  <span>Account</span>
                  <select
                    required
                    value={depositForm.account_id}
                    onChange={(e) => setDepositForm({ ...depositForm, account_id: e.target.value })}
                  >
                    <option value="">Select account...</option>
                    {(Array.isArray(accounts) ? accounts : []).map((a) => (
                      <option key={a.id} value={a.id}>{a.account_name}</option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Type</span>
                  <select
                    value={depositForm.contribution_type}
                    onChange={(e) => setDepositForm({ ...depositForm, contribution_type: e.target.value })}
                  >
                    <option value="Deposit">Deposit (Contribution)</option>
                    <option value="Withdrawal">Withdrawal</option>
                  </select>
                </label>
              </div>

              <div className="form-grid-2">
                <label>
                  <span>Amount (CAD)</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="0.00"
                    value={depositForm.amount}
                    onChange={(e) => setDepositForm({ ...depositForm, amount: e.target.value })}
                  />
                </label>

                <label>
                  <span>Date</span>
                  <input
                    type="date"
                    required
                    value={depositForm.contribution_date}
                    onChange={(e) => setDepositForm({ ...depositForm, contribution_date: e.target.value })}
                  />
                </label>
              </div>

              <label>
                <span>Memo / Note</span>
                <input
                  type="text"
                  placeholder="e.g. Monthly automated savings"
                  value={depositForm.memo}
                  onChange={(e) => setDepositForm({ ...depositForm, memo: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsDepositModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit">{editingId == null ? "Save Record" : "Save Changes"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <RegisteredTransferForm
        open={isTransferModalOpen}
        accountType="TFSA"
        accounts={accounts}
        description="Direct institution transfers do not affect your CRA contribution room."
        onClose={() => setIsTransferModalOpen(false)}
        onSave={handleSaveTransfer}
      />
      <RegisteredAccountForm
        open={isAccountModalOpen}
        accountType="TFSA"
        namePlaceholder="e.g. WealthSimple Trade TFSA"
        numberPlaceholder="e.g. ACT_TFSA_001"
        onClose={() => setIsAccountModalOpen(false)}
        onSave={handleSaveAccount}
      />
    </div>
  );
}
