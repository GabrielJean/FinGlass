import React, { useEffect, useState } from "react";
import { ImportButton } from "../components/ImportButton";
import { api, request } from "../api";
import { formatMoney, formatDate } from "../utils/formatters";
import { buildFhsaContributionPayload, getFhsaEditForm, getFhsaSummaryDisplay, getFhsaTransactionDisplay } from "../utils/fhsaDisplay";
import { Plus, Trash2, Settings, ArrowRightLeft, AlertCircle } from "lucide-react";

export function FhsaView({ onImport }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [warning, setWarning] = useState("");
  const [formError, setFormError] = useState("");
  const [editingId, setEditingId] = useState(null);

  const [summary, setSummary] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [openingBalance, setOpeningBalance] = useState(null);

  // Modals
  const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
  const [roomForm, setRoomForm] = useState({ amount: "", base_year: "", history_complete: false });

  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [depositForm, setDepositForm] = useState({
    account_id: "",
    contribution_date: new Date().toISOString().split("T")[0],
    amount: "",
    contribution_type: "Deposit",
    contribution_source: "",
    withdrawal_classification: "",
    designated_type: "",
    memo: "",
  });

  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({
    from_account_id: "",
    to_account_id: "",
    transfer_date: new Date().toISOString().split("T")[0],
    amount: "",
    memo: "",
  });

  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [newAccountForm, setNewAccountForm] = useState({
    account_name: "",
    account_number: "",
    opening_balance: 0,
  });

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const [sumRes, accRes, txRes, openRes] = await Promise.all([
        api.fhsa.getSummary(),
        api.fhsa.getAccounts(),
        api.fhsa.getTransactions(),
        api.fhsa.getOpeningBalance(),
      ]);
      setSummary(sumRes);
      setAccounts(Array.isArray(accRes) ? accRes : (accRes?.accounts || []));
      setTransactions(Array.isArray(txRes) ? txRes : (txRes?.transactions || txRes?.rows || []));
      setOpeningBalance(openRes);
      if (openRes) {
        setRoomForm({
          amount: openRes.configured ? (openRes.opening_balance ?? "") : "",
          base_year: openRes.base_year ?? "",
          history_complete: false,
        });
      }
    } catch (err) {
      setSummary(null);
      setAccounts([]);
      setTransactions([]);
      setOpeningBalance(null);
      setRoomForm({ amount: "", base_year: "", history_complete: false });
      setError(err.message || "Failed to load FHSA data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveRoom = async (e) => {
    e.preventDefault();
    setFormError("");
    if (openingBalance?.configured && Number(openingBalance.opening_balance) !== 0 && Number(roomForm.amount) === 0 &&
        !window.confirm("Changing a nonzero baseline to zero will change the calculation. Only continue if your complete history starts with the first FHSA opening year and zero tracked opening balance. Do not use zero to bypass uncertainty.")) return;
    try {
      await api.fhsa.setOpeningBalance(Number(roomForm.amount), Number(roomForm.base_year), roomForm.history_complete === true && roomForm.amount !== "" && Number(roomForm.amount) === 0 && openingBalance?.history_complete_attested !== undefined);
      setNotice("FHSA settings saved. Reconcile your complete history with CRA and institution records before relying on any calculation.");
      setIsRoomModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(err.message || "Failed to update FHSA room.");
    }
  };

  const handleSaveDeposit = async (e) => {
    e.preventDefault();
    setFormError("");
    try {
      const payload = buildFhsaContributionPayload(depositForm);
      const result = editingId == null
        ? await api.fhsa.createContribution(payload)
        : await request(`/api/fhsa/transactions/${editingId}`, { method: "PUT", body: payload });
      setNotice(`${editingId == null ? "FHSA transaction recorded." : "FHSA transaction updated."} Ledger changes invalidate any prior history attestation. Review the ledger and re-attest in Reconcile FHSA settings.`);
      setWarning(result?.warning || "");
      setIsDepositModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(err.message || "Failed to save transaction.");
    }
  };

  const handleSaveTransfer = async (e) => {
    e.preventDefault();
    setFormError("");
    try {
      await api.fhsa.createTransfer({
        from_fhsa_account_id: Number(transferForm.from_account_id),
        to_fhsa_account_id: Number(transferForm.to_account_id),
        transfer_date: transferForm.transfer_date,
        amount: Number(transferForm.amount),
        memo: transferForm.memo,
      });
      setNotice("FHSA transfer recorded. Ledger changes invalidate any prior history attestation. Review the ledger and re-attest in Reconcile FHSA settings.");
      setIsTransferModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(err.message || "Failed to record transfer.");
    }
  };

  const handleSaveAccount = async (e) => {
    e.preventDefault();
    setFormError("");
    try {
      await api.fhsa.createAccount(newAccountForm);
      setNotice(`Created account ${newAccountForm.account_name}. Account changes invalidate any prior history attestation. Review the ledger and re-attest in Reconcile FHSA settings.`);
      setIsAccountModalOpen(false);
      setNewAccountForm({ account_name: "", account_number: "", opening_balance: 0 });
      loadData();
    } catch (err) {
      setFormError(err.message || "Failed to create account.");
    }
  };

  const handleDeleteTx = async (t) => {
    const linked = Boolean(t.transfer_id);
    if (!window.confirm(linked
      ? "Delete this linked transfer? Both transfer records will be deleted if the server validates the pair."
      : "Delete this FHSA record?")) return;
    try {
      const result = await api.fhsa.deleteTransaction(t.id);
      setNotice(`${linked && result?.deleted === 2 ? "Both transfer records deleted." : "Record deleted."} Ledger changes invalidate any prior history attestation. Review the ledger and re-attest in Reconcile FHSA settings.`);
      loadData();
    } catch (err) {
      setError(err.message || "Failed to delete.");
    }
  };

  const handleReset = async () => {
    if (!window.confirm("WARNING: This will reset all FHSA records. Continue?")) return;
    try {
      await api.fhsa.reset();
      setNotice("FHSA records reset.");
      loadData();
    } catch (err) {
      setError(err.message || "Reset failed.");
    }
  };

  const isRoomConfigured = Boolean(
    openingBalance?.configured ||
    summary?.configured ||
    summary?.opening_balance_configured
  );

  if (loading && !summary) {
    return <div className="loading">Loading FHSA details...</div>;
  }

  const room = getFhsaSummaryDisplay(summary);
  const money = (value) => value == null ? "Not available" : formatMoney(value);
  // Older servers silently ignore the new field. Do not let them misclassify withdrawals.
  const supportsClassifiedWithdrawals = summary != null && Object.prototype.hasOwnProperty.call(summary, "re_participation_room_remaining");

  return (
    <div>
      <div className="top-bar">
        <div>
          <p className="eyebrow">FIRST-TIME HOME BUYER SHELTER</p>
          <h1>First Home Savings Account (FHSA)</h1>
          <p>Track participation room, contributions, and withdrawals.</p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <ImportButton onClick={onImport} />
          <button
            type="button"
            className="secondary"
            onClick={() => { setFormError(""); setRoomForm(form => ({ ...form, history_complete: false })); setIsRoomModalOpen(true); }}
          >
            <Settings size={15} />
            Reconcile FHSA settings
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => { setFormError(""); setIsTransferModalOpen(true); }}
            disabled={accounts.length < 2}
          >
            <ArrowRightLeft size={15} />
            Transfer
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError("");
              setEditingId(null);
              setDepositForm({ account_id: accounts[0]?.id || "", contribution_date: new Date().toISOString().split("T")[0], amount: "", contribution_type: "Deposit", contribution_source: "", withdrawal_classification: "", designated_type: "", memo: "" });
              setIsDepositModalOpen(true);
            }}
          >
            <Plus size={15} />
            Add Transaction
          </button>
        </div>
      </div>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      {notice && (
        <div className="success-banner" style={{ marginBottom: "1rem", display: "flex", justifyContent: "space-between" }}>
          <span>{notice}</span>
          <button type="button" className="link" onClick={() => setNotice("")}>Dismiss</button>
        </div>
      )}
      {warning && <div className="notice" role="alert" style={{ marginBottom: "1rem", padding: "1rem", background: "var(--warning-bg)", border: "1px solid var(--warning-border)" }}>
        <strong>Warning: </strong>{warning} <button type="button" className="link" onClick={() => setWarning("")}>Dismiss</button>
      </div>}

      {!loading && !isRoomConfigured && (
        <div className="notice" style={{ marginBottom: "1.5rem", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <AlertCircle size={20} color="var(--warning-text)" />
            <span>
              FHSA settings are incomplete. Enter your first opening year and review your complete transaction history against CRA and institution records.
            </span>
          </div>
          <button type="button" onClick={() => { setFormError(""); setRoomForm(form => ({ ...form, history_complete: false })); setIsRoomModalOpen(true); }}>
            Review settings
          </button>
        </div>
      )}

      {summary?.room_calculation_uncertain && (
        <div className="notice" role="status" style={{ marginBottom: "1rem" }}>
          <strong>FHSA calculations are uncertain. Do not rely on these estimates.</strong>{" "}
          {summary.room_calculation_warning || "Reconcile the first opening year and complete transaction history with CRA and institution records."}
          <p>Review every deposit source, withdrawal classification and designation in the ledger. Transfer-marked records may also require reconciliation. Some records cannot currently be resolved in the app; consult CRA or a tax professional if needed.</p>
        </div>
      )}

      {summary?.room_is_conservative && !summary?.room_calculation_uncertain && (
        <div className="notice" role="status" style={{ marginBottom: "1rem" }}>
          {summary.room_calculation_warning}
        </div>
      )}

      <div className="notice" role="status" style={{ marginBottom: "1rem" }}>
        <strong>FHSA results are estimates, not CRA-confirmed room.</strong> Check CRA and institution records before contributing or relying on these figures.
        <p>The age 71 participation deadline is not checked by this app. Confirm your eligibility and closure deadline with CRA and your institution.</p>
        {openingBalance?.history_complete_attested === true ? <p>Your history completeness attestation is current for this ledger snapshot. It does not confirm CRA room.</p> : <p>No current history completeness attestation. Ledger or account changes invalidate a prior attestation; review your records and re-attest in Reconcile FHSA settings. A nonzero baseline cannot be attested as complete.</p>}
      </div>

      {/* Participation room guidance */}
      <div className="friendly-explainer">
        <div className="friendly-explainer-icon">🏡</div>
        <div>
          <h4 className="friendly-explainer-title">About Your First Home Savings Account</h4>
          <p className="friendly-explainer-text">
            Qualifying home purchase withdrawals are tax-free. Taxable withdrawals can generate re-participation room for a later year; amounts correcting excess do not. A designated withdrawal or transfer must be officially designated on CRA form RC727. Re-participation does not increase the lifetime deduction limit.
          </p>
        </div>
      </div>

      <section className="kpi-grid" aria-label="FHSA room and contributions">
        <div className="kpi-card">
          <span className="kpi-label">Regular room remaining</span>
          <span className="kpi-val">{money(room.regularRoomRemaining)}</span>
          <span className="kpi-sub">Recorded regular allocation: {money(room.regularContributions)}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Re-participation room remaining</span>
          <span className="kpi-val">{money(room.reParticipationRoomRemaining)}</span>
          <span className="kpi-sub">Recorded re-participation allocation: {money(room.reParticipationContributions)}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Lifetime contribution room remaining</span>
          <span className="kpi-val">{money(room.lifetimeRemaining)}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Excess contributions</span>
          <span className="kpi-val">{money(room.excess)}</span>
          <span className="kpi-sub">{accounts.length} FHSA accounts · <button type="button" className="link" onClick={() => { setFormError(""); setIsAccountModalOpen(true); }}>Add institution</button></span>
        </div>
      </section>

      {/* Transactions Ledger */}
      <section className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <div className="panel-header" style={{ padding: "1.25rem 1.5rem 0.75rem" }}>
          <h3>FHSA Ledger</h3>
          <button type="button" className="link destructive" onClick={handleReset}>
            Reset FHSA
          </button>
        </div>

        {loading ? (
          <div className="loading" style={{ minHeight: "200px" }}>Loading records...</div>
        ) : transactions.length === 0 ? (
          <div className="empty">
            <h3>No FHSA transactions recorded</h3>
            <p>Add your FHSA deposits or import your statement CSV to track your first home savings.</p>
          </div>
        ) : (
          <div className="table-wrap" style={{ border: "none" }}>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Account</th>
                  <th>Type</th>
                  <th>Classification and allocation</th>
                  <th>Memo</th>
                  <th className="num">Amount</th>
                  <th style={{ textAlign: "center" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(Array.isArray(transactions) ? transactions : []).map((t) => {
                  const details = getFhsaTransactionDisplay(t);
                  const linkedTransfer = Boolean(t.transfer_id);
                  const legacyTransfer = !linkedTransfer && String(t.memo || "").startsWith("[Transfer ");
                  const transferMarked = linkedTransfer || legacyTransfer;
                  return <tr key={t.id}>
                    <td className="mono">{formatDate(t.contribution_date)}</td>
                    <td><strong>{t.account_name || "FHSA"}</strong></td>
                    <td>
                      <span className="status info">
                        {(t.contribution_type || "Unknown").replaceAll("_", " ")}
                      </span>
                    </td>
                    <td>
                      {linkedTransfer && <div>Linked transfer — pair must be validated by the server before deletion.</div>}
                      {legacyTransfer && <div className="notice">Legacy transfer marker — identity unknown. Reconcile with institution records; individual editing and deletion are unavailable.</div>}
                      {!transferMarked && details.classification && <div>{details.classification}</div>}
                      {t.contribution_type === "Deposit" && !transferMarked && <div>Source: {t.contribution_source === "rrsp" ? "RRSP transfer" : t.contribution_source === "contribution" ? "Contribution" : "Unknown — classify using records"}</div>}
                      {details.allocationUncertain && <div className="notice">Allocation uncertain — reconcile with CRA records.</div>}
                      {details.validationError && <div className="notice" role="alert">Validation: {details.validationError}</div>}
                      {details.contributionClassification && <div>Contribution: {details.contributionClassification.replaceAll("_", " ")}</div>}
                      {details.contributionYear != null && <div>Contribution year: {details.contributionYear}</div>}
                      {details.regularAmount != null && <div>Regular: {money(details.regularAmount)}</div>}
                      {details.reParticipationAmount != null && <div>Re-participation: {money(details.reParticipationAmount)}</div>}
                      {details.excessAmount != null && <div>Excess: {money(details.excessAmount)}</div>}
                      {details.excessCorrectionAmount != null && <div>Excess corrected: {money(details.excessCorrectionAmount)}</div>}
                      {details.taxableAmount != null && <div>Taxable: {money(details.taxableAmount)}</div>}
                      {details.reParticipationRoomGenerated != null && <div>Re-participation generated: {money(details.reParticipationRoomGenerated)}{details.reParticipationAvailableYear != null && ` (available ${details.reParticipationAvailableYear})`}</div>}
                      {!details.classification && !details.contributionClassification && details.regularAmount == null && details.reParticipationAmount == null && details.excessAmount == null && details.excessCorrectionAmount == null && details.taxableAmount == null && details.reParticipationRoomGenerated == null && details.contributionYear == null && "—"}
                    </td>
                    <td className="fine">{t.memo || "-"}</td>
                    <td className="num font-bold text-positive">
                      {formatMoney(t.amount)}
                    </td>
                    <td style={{ textAlign: "center" }}>
                      {(t.contribution_type === "Deposit" || t.contribution_type === "Withdrawal") && !transferMarked && <button type="button" className="link" onClick={() => {
                        setFormError("");
                        setEditingId(t.id);
                        setDepositForm(getFhsaEditForm(t));
                        setIsDepositModalOpen(true);
                      }} aria-label={`Edit transaction ${t.id}`}>Edit</button>}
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
                  </tr>;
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
            <p className="eyebrow">FHSA BASELINE ROOM</p>
            <h2>Reconcile FHSA settings</h2>
            <p className="fine">Enter the year you first opened any FHSA, not the year of your first recorded transaction. Reconstruct and classify all FHSA activity from that year using CRA and institution records. A single opening-room amount does not capture earlier history.</p>
            <p className="fine">The current calculation cannot reliably use a nonzero tracked opening balance. Zero is appropriate only when it represents the start of a complete history in your first opening year. Do not enter zero merely to remove a warning; if history is missing, room remains unverified. Confirm your room with CRA before contributing.</p>
            <form onSubmit={handleSaveRoom} className="stack">
              {formError && <div className="error-banner" role="alert">{formError}</div>}
              <label>
                First FHSA opening year (base tax year)
                <input
                  type="number"
                  required
                  min="2023"
                  max={new Date().getFullYear()}
                  value={roomForm.base_year}
                  onChange={(e) => setRoomForm({ ...roomForm, base_year: e.target.value, history_complete: false })}
                />
              </label>

              <label>
                Tracked opening balance at start of first opening year (CAD)
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="Enter the tracked baseline"
                  value={roomForm.amount}
                  onChange={(e) => setRoomForm({ ...roomForm, amount: e.target.value, history_complete: false })}
                />
              </label>

              <label className="checkbox-label">
                <input type="checkbox" checked={roomForm.history_complete}
                  disabled={openingBalance?.history_complete_attested === undefined || roomForm.amount === "" || Number(roomForm.amount) !== 0 || !roomForm.base_year}
                  onChange={(e) => setRoomForm({ ...roomForm, history_complete: e.target.checked })} />
                I voluntarily attest that this is my first FHSA opening year, the tracked opening balance is zero, and all FHSA activity since then is recorded and classified. This does not confirm my CRA room.
              </label>
              <p className="fine">Optional: leave unchecked if your history is incomplete. Saving unchecked removes any prior attestation. New ledger or account changes invalidate this attestation; review and attest again. A nonzero baseline remains uncertain and cannot be attested.</p>
              {openingBalance?.history_complete_attested === undefined && <p className="fine">This server does not report attestation support. Update the server before attesting.</p>}

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsRoomModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit">Save Room</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Transaction Modal */}
      {isDepositModalOpen && (
        <div className="modal-overlay" onClick={() => setIsDepositModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">RECORD FHSA ACTIVITY</p>
            <h2>{editingId == null ? "Add FHSA Transaction" : "Edit FHSA Transaction"}</h2>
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
                    onChange={(e) => setDepositForm({ ...depositForm, contribution_type: e.target.value, contribution_source: "", withdrawal_classification: "", designated_type: "" })}
                  >
                    <option value="Deposit">Deposit / RRSP transfer in</option>
                    <option value="Withdrawal">Withdrawal / designated transfer out</option>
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

              {depositForm.contribution_type === "Deposit" && <>
                <label>
                  <span>Deposit source</span>
                  <select required value={depositForm.contribution_source} onChange={(e) => setDepositForm({ ...depositForm, contribution_source: e.target.value })}>
                    <option value="">Select source from your records...</option>
                    <option value="contribution">Contribution</option>
                    <option value="rrsp" disabled={!supportsClassifiedWithdrawals}>Direct RRSP-to-FHSA transfer</option>
                  </select>
                </label>
                {!supportsClassifiedWithdrawals && <p className="fine">This server does not report classification support. RRSP source is unavailable until it is updated.</p>}
              </>}
              {depositForm.contribution_type === "Withdrawal" && (
                <>
                  <label>
                    <span>Withdrawal or designated transfer classification</span>
                    <select required value={depositForm.withdrawal_classification}
                      onChange={(e) => setDepositForm({ ...depositForm, withdrawal_classification: e.target.value })}>
                      <option value="">Select classification...</option>
                      <option value="taxable" disabled={!supportsClassifiedWithdrawals}>Taxable withdrawal</option>
                      <option value="qualifying">Qualifying home purchase withdrawal</option>
                      <option value="designated" disabled={!supportsClassifiedWithdrawals}>Designated withdrawal or transfer (RC727)</option>
                    </select>
                  </label>
                  <p className="fine">Choose designated only for an officially designated withdrawal or transfer on CRA form RC727. A non-qualifying withdrawal is not automatically designated. Validation may be rejected until history and opening room are reconciled.</p>
                  {depositForm.withdrawal_classification === "designated" && <label>
                    <span>RC727 designation type</span>
                    <select required value={depositForm.designated_type} onChange={(e) => setDepositForm({ ...depositForm, designated_type: e.target.value })}>
                      <option value="">Select designation type...</option>
                      <option value="withdrawal">Designated withdrawal</option>
                      <option value="transfer">Designated transfer</option>
                    </select>
                  </label>}
                  {!supportsClassifiedWithdrawals && <p className="fine">This server does not report classified withdrawal support. Taxable and designated entries are unavailable until it is updated.</p>}
                </>
              )}

              {editingId == null && summary?.supports_historical_recording === true && <>
                <label className="checkbox-label">
                  <input type="checkbox" checked={depositForm.record_historical === true}
                    onChange={(e) => setDepositForm({ ...depositForm, record_historical: e.target.checked })} />
                  Record an existing past transaction as unverified history
                </label>
                <p className="fine">Only use for activity that already happened before today. This records history, not permission to contribute; it may include excess or a contribution after a qualifying withdrawal. Review your records and reconcile with CRA before relying on room estimates.</p>
              </>}

              <label>
                <span>Memo / Note</span>
                <input
                  type="text"
                  placeholder="e.g. Monthly contribution"
                  value={depositForm.memo}
                  onChange={(e) => setDepositForm({ ...depositForm, memo: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsDepositModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit">{editingId == null ? "Record Activity" : "Save Changes"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transfer Modal */}
      {isTransferModalOpen && (
        <div className="modal-overlay" onClick={() => setIsTransferModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">INSTITUTION TRANSFER</p>
            <h2>Direct FHSA-to-FHSA Transfer</h2>
            <p className="fine">
              Direct institution transfers do not affect your FHSA lifetime contribution room.
            </p>

            <form onSubmit={handleSaveTransfer} className="stack">
              {formError && <div className="error-banner" role="alert">{formError}</div>}
              <div className="form-grid-2">
                <label>
                  <span>From Account</span>
                  <select
                    required
                    value={transferForm.from_account_id}
                    onChange={(e) => setTransferForm({ ...transferForm, from_account_id: e.target.value })}
                  >
                    <option value="">Select source account...</option>
                    {(Array.isArray(accounts) ? accounts : []).map((a) => (
                      <option key={a.id} value={a.id}>{a.account_name}</option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>To Account</span>
                  <select
                    required
                    value={transferForm.to_account_id}
                    onChange={(e) => setTransferForm({ ...transferForm, to_account_id: e.target.value })}
                  >
                    <option value="">Select destination account...</option>
                    {(Array.isArray(accounts) ? accounts : []).filter((a) => String(a.id) !== String(transferForm.from_account_id)).map((a) => (
                      <option key={a.id} value={a.id}>{a.account_name}</option>
                    ))}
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
                    value={transferForm.amount}
                    onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
                  />
                </label>

                <label>
                  <span>Transfer Date</span>
                  <input
                    type="date"
                    required
                    value={transferForm.transfer_date}
                    onChange={(e) => setTransferForm({ ...transferForm, transfer_date: e.target.value })}
                  />
                </label>
              </div>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsTransferModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit">Record Transfer</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Account Modal */}
      {isAccountModalOpen && (
        <div className="modal-overlay" onClick={() => setIsAccountModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <p className="eyebrow">NEW FHSA ACCOUNT</p>
            <h2>Add FHSA Account</h2>
            <form onSubmit={handleSaveAccount} className="stack">
              {formError && <div className="error-banner" role="alert">{formError}</div>}
              <label>
                <span>Account Name</span>
                <input
                  type="text"
                  required
                  placeholder="e.g. WealthSimple FHSA"
                  value={newAccountForm.account_name}
                  onChange={(e) => setNewAccountForm({ ...newAccountForm, account_name: e.target.value })}
                />
              </label>

              <label>
                <span>Account Number (optional)</span>
                <input
                  type="text"
                  placeholder="e.g. FHSA-54321"
                  value={newAccountForm.account_number}
                  onChange={(e) => setNewAccountForm({ ...newAccountForm, account_number: e.target.value })}
                />
              </label>

              <div className="modal-footer">
                <button type="button" className="secondary" onClick={() => setIsAccountModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit">Create Account</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
