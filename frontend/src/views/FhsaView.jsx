import { SortHeader, useTableSort, CompactSort } from "../components/TableSort";
import { numeric } from "../utils/tableSort.js";
import { financialToday } from "../utils/financialCalendar.js";
import { FhsaSummary } from "../components/RegisteredSummary";
import { FormDialog } from "../components/FormDialog";
import { locale, translate } from "../i18n.js";
import React, { useEffect, useState } from "react";
import { ImportButton } from "../components/ImportButton";
import { EmptyState } from "../components/EmptyState";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api, request } from "../api";
import { formatMoney, formatDate } from "../utils/formatters";
import { buildFhsaContributionPayload, getFhsaEditForm, getFhsaTransactionDisplay } from "../utils/fhsaDisplay";
import { Plus, Trash2, Settings, ArrowRightLeft, Home } from "lucide-react";

export function FhsaView({ onImport }) {
  const sort = useTableSort();
  const sortLabels = [translate("Date"), translate("Account"), translate("Type"), translate("Classification and allocation"), translate("Memo"), translate("Amount (CAD)")];
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();
  const [warning, setWarning] = useState("");
  const [formError, setFormError] = useState("");
  const [editingId, setEditingId] = useState(null);

  const [summary, setSummary] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [openingBalance, setOpeningBalance] = useState(null);

  // Modals
  const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
  const [roomForm, setRoomForm] = useState({ base_year: "" });

  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [depositForm, setDepositForm] = useState({
    account_id: "",
    contribution_date: financialToday(),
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
    transfer_date: financialToday(),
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
          base_year: openRes.base_year ?? "",
        });
      }
    } catch (err) {
      setError(err.message || translate("Failed to load FHSA data."));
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
    if (openingBalance?.configured && Number(openingBalance.opening_balance) !== 0 &&
        !window.confirm(translate("Replace the old starting-room value with a calculation from your first opening year? Your transactions will not be changed. Continue only if you intend to reconstruct your history from that year."))) return;
    try {
      await api.fhsa.setOpeningBalance(0, Number(roomForm.base_year));
      setNotice(translate("FHSA settings saved."));
      setIsRoomModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(err.message || translate("Failed to update FHSA room."));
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
      setNotice(result?.unchanged ? translate("No changes to this transaction.") : (editingId == null ? translate("FHSA transaction recorded.") : translate("FHSA transaction updated.")), result?.unchanged ? "info" : "success");
      setWarning(result?.warning || "");
      setIsDepositModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(err.message || translate("Failed to save transaction."));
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
      setNotice(translate("FHSA transfer recorded."));
      setIsTransferModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(err.message || translate("Failed to record transfer."));
    }
  };

  const handleSaveAccount = async (e) => {
    e.preventDefault();
    setFormError("");
    try {
      await api.fhsa.createAccount(newAccountForm);
      setNotice(`${translate("Created account")} ${newAccountForm.account_name}.`);
      setIsAccountModalOpen(false);
      setNewAccountForm({ account_name: "", account_number: "", opening_balance: 0 });
      loadData();
    } catch (err) {
      setFormError(err.message || translate("Failed to create account."));
    }
  };

  const handleDeleteTx = async (t) => {
    const linked = Boolean(t.transfer_id);
    if (!window.confirm(linked
      ? translate("Delete this linked transfer? Both transfer records will be deleted if the server validates the pair.")
      : translate("Delete this FHSA record?"))) return;
    try {
      const result = await api.fhsa.deleteTransaction(t.id);
      setNotice(linked && result?.deleted === 2 ? translate("Both transfer records deleted.") : translate("Record deleted."));
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to delete."));
    }
  };

  const handleReset = async () => {
    if (!window.confirm(translate("WARNING: This will reset all FHSA records. Continue?"))) return;
    try {
      await api.fhsa.reset();
      setNotice(translate("FHSA records reset."));
      loadData();
    } catch (err) {
      setError(err.message || translate("Reset failed."));
    }
  };

  const isRoomConfigured = summary?.configured ?? summary?.opening_balance_configured ?? openingBalance?.configured ?? false;

  if (loading && !summary) {
    return <div className="loading">{translate("Loading FHSA details...")}</div>;
  }

  const money = (value) => value == null ? translate("Not available") : formatMoney(value);
  // Older servers silently ignore the new field. Do not let them misclassify withdrawals.
  const supportsClassifiedWithdrawals = summary != null && Object.prototype.hasOwnProperty.call(summary, "re_participation_room_remaining");

  return (
    <div className="registered-view">
      <div className="top-bar">
        <div>
          <h1>{translate("First Home Savings Account (FHSA)")}</h1>
        </div>

        <div className="page-actions">
          <ImportButton onClick={onImport} />
          <button
            type="button"
            className="secondary"
            onClick={() => { setFormError(""); setIsRoomModalOpen(true); }}
          >
            <Settings size={15} />
            {translate("FHSA settings")}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => { setFormError(""); setIsTransferModalOpen(true); }}
            disabled={accounts.length < 2}
          >
            <ArrowRightLeft size={15} />
            {translate("Transfer")}
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError("");
              setEditingId(null);
              setDepositForm({ account_id: accounts[0]?.id || "", contribution_date: financialToday(), amount: "", contribution_type: "Deposit", contribution_source: "", withdrawal_classification: "", designated_type: "", memo: "" });
              setIsDepositModalOpen(true);
            }}
          >
            <Plus size={15} />
            {translate("Add Transaction")}
          </button>
        </div>
      </div>

      {error && <div className="error-banner" role="alert">{error} <button className="link" type="button" onClick={loadData}>{translate("Try again")}</button></div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />
      {warning && <div className="notice" role="alert" style={{ marginBottom: "1rem", padding: "1rem", background: "var(--warning-bg)", border: "1px solid var(--warning-border)" }}>
        <strong>{translate("Warning:")} </strong>{warning} <button type="button" className="link" onClick={() => setWarning("")}>{translate("Dismiss")}</button>
      </div>}

      {summary && <FhsaSummary summary={summary} configured={isRoomConfigured} />}

      <section className="registered-ledger">
        <div className="registered-tools">
          <h2>{translate("Transactions")}</h2>
          <span>{translate("Accounts tracked: {count}", { count: accounts.length.toLocaleString(locale) })}</span>
          <button type="button" className="link" onClick={() => { setFormError(""); setIsAccountModalOpen(true); }}>
            {translate("Add institution")}
          </button>
        </div>

        {!summary && error ? null : loading ? (
          <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading records...")}</div>
        ) : transactions.length === 0 ? (
          <EmptyState icon={Home}>
            <h3>{translate("No FHSA transactions recorded")}</h3>
            <p>{translate("Add your FHSA deposits or import your statement CSV to track your first home savings.")}</p>
          </EmptyState>
        ) : (
          <div className="table-wrap table-scroll" style={{ border: "none" }} tabIndex={0} role="region" aria-label={translate("FHSA transactions")}>
            <CompactSort sort={sort} labels={sortLabels} />
            <table>
              <thead>
                <tr>
                  <SortHeader sort={sort} column={0}>{sortLabels[0]}</SortHeader>
                  <SortHeader sort={sort} column={1}>{sortLabels[1]}</SortHeader>
                  <SortHeader sort={sort} column={2}>{sortLabels[2]}</SortHeader>
                  <SortHeader sort={sort} column={3}>{sortLabels[3]}</SortHeader>
                  <SortHeader sort={sort} column={4}>{sortLabels[4]}</SortHeader>
                  <SortHeader sort={sort} column={5} className="num">{sortLabels[5]}</SortHeader>
                  <th style={{ textAlign: "center" }}>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {sort.ordered((Array.isArray(transactions) ? transactions : []), [
                  t => t.contribution_date, t => t.account_name || translate("FHSA"), t => translate(t.contribution_type.replaceAll("_", " ")),
                  t => t.contribution_source || t.withdrawal_classification || t.designated_type, t => t.memo, numeric("amount"),
                ]).map((t) => {
                  const details = getFhsaTransactionDisplay(t);
                  const linkedTransfer = Boolean(t.transfer_id);
                  const legacyTransfer = !linkedTransfer && String(t.memo || "").startsWith("[Transfer ");
                  const transferMarked = linkedTransfer || legacyTransfer;
                  return <tr key={t.id}>
                    <td className="registered-date">{formatDate(t.contribution_date)}</td>
                    <td><strong>{t.account_name || translate("FHSA")}</strong></td>
                    <td>
                      <span>
                        {(translate(t.contribution_type) || translate("Unknown")).replaceAll("_", " ")}
                      </span>
                    </td>
                    <td>
                      {linkedTransfer && <div>{translate("Linked transfer — pair must be validated by the server before deletion.")}</div>}
                      {legacyTransfer && <div className="notice">{translate("Legacy transfer marker — identity unknown. Reconcile with institution records; individual editing and deletion are unavailable.")}</div>}
                      {!transferMarked && details.classification && <strong>{details.classification}</strong>}
                      {t.contribution_type === "Deposit" && !transferMarked && <div>{translate("Source:")} {t.contribution_source === "rrsp" ? translate("RRSP transfer") : t.contribution_source === "contribution" ? translate("Contribution") : translate("Unknown — edit and classify using records")}</div>}
                      {t.contribution_type === "Withdrawal" && !transferMarked && !t.withdrawal_classification && !t.is_qualifying_withdrawal && <div>{translate("Withdrawal type unknown — edit and classify using records")}</div>}
                      {details.allocationUncertain && <div className="notice">{translate("Allocation uncertain — reconcile with CRA records.")}</div>}
                      {details.validationError && <div className="notice" role="alert">{translate("Validation:")} {details.validationError}</div>}
                      {details.contributionClassification && <div>{translate("Contribution:")} {translate(details.contributionClassification.replaceAll("_", " "))}</div>}
                      {details.regularAmount > 0 && <div>{translate("Regular room used:")} {money(details.regularAmount)}</div>}
                      {details.reParticipationAmount > 0 && <div>{translate("Re-participation room used:")} {money(details.reParticipationAmount)}</div>}
                      {details.excessAmount > 0 && <div>{translate("Excess:")} {money(details.excessAmount)}</div>}
                      {details.excessCorrectionAmount > 0 && <div>{translate("Excess corrected:")} {money(details.excessCorrectionAmount)}</div>}
                      {details.reParticipationRoomGenerated > 0 && <div>{translate("Re-participation room:")} {money(details.reParticipationRoomGenerated)}{details.reParticipationAvailableYear != null && ` ${translate("available in")} ${details.reParticipationAvailableYear}`}</div>}
                      {!transferMarked && !details.allocationUncertain && !details.validationError && t.contribution_type !== "Deposit" && !details.classification && !details.contributionClassification && details.regularAmount == null && details.reParticipationAmount == null && details.excessAmount == null && details.excessCorrectionAmount == null && details.taxableAmount == null && details.reParticipationRoomGenerated == null && details.contributionYear == null && "—"}
                    </td>
                    <td className="fine registered-memo">{t.memo || "—"}</td>
                    <td className="num font-bold">
                      {formatMoney(t.amount)}
                    </td>
                    <td className="registered-actions">
                      {(t.contribution_type === "Deposit" || t.contribution_type === "Withdrawal") && !transferMarked && <button type="button" className="link" onClick={() => {
                        setFormError("");
                        setEditingId(t.id);
                        setDepositForm(getFhsaEditForm(t));
                        setIsDepositModalOpen(true);
                      }} aria-label={`${translate("Edit transaction")} ${t.id}`}>{translate("Edit")}</button>}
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
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="registered-reset">
        <button type="button" className="link destructive" onClick={handleReset}>
          {translate("Reset FHSA")}
        </button>
      </div>

      {/* Baseline Room Modal */}
      {isRoomModalOpen && (
        <FormDialog onClose={() => setIsRoomModalOpen(false)} title={translate("FHSA settings")}>
          <p className="fine">{translate("Enter the year you first opened an FHSA. FinGlass automatically starts with $8,000 of participation room for that year; do not enter it as an account balance. Record and classify all FHSA activity from that year to calculate later years.")}</p>
          <form onSubmit={handleSaveRoom} className="stack">
            {formError && <div className="error-banner" role="alert">{formError}</div>}
            <label>
              {translate("First FHSA opening year (base tax year)")}
              <input
                type="number"
                required
                min="2023"
                max={Number(financialToday().slice(0, 4))}
                value={roomForm.base_year}
                onChange={(e) => setRoomForm({ ...roomForm, base_year: e.target.value })}
              />
            </label>

            {openingBalance?.configured && Number(openingBalance.opening_balance) !== 0 && (
              <p className="fine">{translate("Saving will replace your previously saved starting-room value with a calculation from the first opening year. Your transactions will not be changed.")}</p>
            )}

            <div className="modal-footer">
              <button type="button" className="secondary" onClick={() => setIsRoomModalOpen(false)}>
                {translate("Cancel")}
              </button>
              <button type="submit">{translate("Save Room")}</button>
            </div>
          </form>
        </FormDialog>
      )}

      {/* Add Transaction Modal */}
      {isDepositModalOpen && (
        <FormDialog onClose={() => setIsDepositModalOpen(false)} title={editingId == null ? translate("Add FHSA Transaction") : translate("Edit FHSA Transaction")}>
          <form onSubmit={handleSaveDeposit} className="stack">
            {formError && <div className="error-banner" role="alert">{formError}</div>}
            <div className="form-grid-2">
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

              <label>
                <span>{translate("Type")}</span>
                <select
                  value={depositForm.contribution_type}
                  onChange={(e) => setDepositForm({ ...depositForm, contribution_type: e.target.value, contribution_source: "", withdrawal_classification: "", designated_type: "" })}
                >
                  <option value="Deposit">{translate("Deposit / RRSP transfer in")}</option>
                  <option value="Withdrawal">{translate("Withdrawal / designated transfer out")}</option>
                </select>
              </label>
            </div>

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
                <span>{translate("Date")}</span>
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
                <span>{translate("Deposit source")}</span>
                <select required value={depositForm.contribution_source} onChange={(e) => setDepositForm({ ...depositForm, contribution_source: e.target.value })}>
                  <option value="">{translate("Select source from your records...")}</option>
                  <option value="contribution">{translate("Contribution")}</option>
                  <option value="rrsp" disabled={!supportsClassifiedWithdrawals}>{translate("Direct RRSP-to-FHSA transfer")}</option>
                </select>
              </label>
              {!supportsClassifiedWithdrawals && <p className="fine">{translate("This server does not report classification support. RRSP source is unavailable until it is updated.")}</p>}
            </>}
            {depositForm.contribution_type === "Withdrawal" && (
              <>
                <label>
                  <span>{translate("Withdrawal or designated transfer classification")}</span>
                  <select required value={depositForm.withdrawal_classification}
                    onChange={(e) => setDepositForm({ ...depositForm, withdrawal_classification: e.target.value })}>
                    <option value="">{translate("Select classification...")}</option>
                    <option value="taxable" disabled={!supportsClassifiedWithdrawals}>{translate("Taxable withdrawal")}</option>
                    <option value="qualifying">{translate("Qualifying home purchase withdrawal")}</option>
                    <option value="designated" disabled={!supportsClassifiedWithdrawals}>{translate("Designated withdrawal or transfer (RC727)")}</option>
                  </select>
                </label>
                <p className="fine">{translate("Choose designated only for an officially designated withdrawal or transfer on CRA form RC727. A non-qualifying withdrawal is not automatically designated. Validation may be rejected until history and opening room are reconciled.")}</p>
                {depositForm.withdrawal_classification === "designated" && <label>
                  <span>{translate("RC727 designation type")}</span>
                  <select required value={depositForm.designated_type} onChange={(e) => setDepositForm({ ...depositForm, designated_type: e.target.value })}>
                    <option value="">{translate("Select designation type...")}</option>
                    <option value="withdrawal">{translate("Designated withdrawal")}</option>
                    <option value="transfer">{translate("Designated transfer")}</option>
                  </select>
                </label>}
                {!supportsClassifiedWithdrawals && <p className="fine">{translate("This server does not report classified withdrawal support. Taxable and designated entries are unavailable until it is updated.")}</p>}
              </>
            )}

            {editingId == null && summary?.supports_historical_recording === true && <>
              <label className="checkbox-label">
                <input type="checkbox" checked={depositForm.record_historical === true}
                  onChange={(e) => setDepositForm({ ...depositForm, record_historical: e.target.checked })} />
                {translate("Record an existing past transaction as unverified history")}
              </label>
              <p className="fine">{translate("Only use for activity that already happened before today. This records history, not permission to contribute; it may include excess or a contribution after a qualifying withdrawal. Review your records and reconcile with CRA before relying on room estimates.")}</p>
            </>}

            <label>
              <span>{translate("Memo / Note")}</span>
              <input
                type="text"
                placeholder={translate("e.g. Monthly contribution")}
                value={depositForm.memo}
                onChange={(e) => setDepositForm({ ...depositForm, memo: e.target.value })}
              />
            </label>

            <div className="modal-footer">
              <button type="button" className="secondary" onClick={() => setIsDepositModalOpen(false)}>
                {translate("Cancel")}
              </button>
              <button type="submit">{editingId == null ? translate("Record Activity") : translate("Save Changes")}</button>
            </div>
          </form>
        </FormDialog>
      )}

      {/* Transfer Modal */}
      {isTransferModalOpen && (
        <FormDialog onClose={() => setIsTransferModalOpen(false)} title={translate("Direct FHSA-to-FHSA Transfer")}>
          <p className="fine">
            {translate("Direct institution transfers do not affect your FHSA lifetime contribution room.")}
          </p>

          <form onSubmit={handleSaveTransfer} className="stack">
            {formError && <div className="error-banner" role="alert">{formError}</div>}
            <div className="form-grid-2">
              <label>
                <span>{translate("From Account")}</span>
                <select
                  required
                  value={transferForm.from_account_id}
                  onChange={(e) => setTransferForm({ ...transferForm, from_account_id: e.target.value })}
                >
                  <option value="">{translate("Select source account...")}</option>
                  {(Array.isArray(accounts) ? accounts : []).map((a) => (
                    <option key={a.id} value={a.id}>{a.account_name}</option>
                  ))}
                </select>
              </label>

              <label>
                <span>{translate("To Account")}</span>
                <select
                  required
                  value={transferForm.to_account_id}
                  onChange={(e) => setTransferForm({ ...transferForm, to_account_id: e.target.value })}
                >
                  <option value="">{translate("Select destination account...")}</option>
                  {(Array.isArray(accounts) ? accounts : []).filter((a) => String(a.id) !== String(transferForm.from_account_id)).map((a) => (
                    <option key={a.id} value={a.id}>{a.account_name}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="form-grid-2">
              <label>
                <span>{translate("Amount (CAD)")}</span>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={transferForm.amount}
                  onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
                />
              </label>

              <label>
                <span>{translate("Transfer Date")}</span>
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
                {translate("Cancel")}
              </button>
              <button type="submit">{translate("Record Transfer")}</button>
            </div>
          </form>
        </FormDialog>
      )}

      {/* Account Modal */}
      {isAccountModalOpen && (
        <FormDialog onClose={() => setIsAccountModalOpen(false)} title={translate("Add FHSA Account")}>
          <form onSubmit={handleSaveAccount} className="stack">
            {formError && <div className="error-banner" role="alert">{formError}</div>}
            <label>
              <span>{translate("Account Name")}</span>
              <input
                type="text"
                required
                placeholder={translate("e.g. WealthSimple FHSA")}
                value={newAccountForm.account_name}
                onChange={(e) => setNewAccountForm({ ...newAccountForm, account_name: e.target.value })}
              />
            </label>

            <label>
              <span>{translate("Account Number (optional)")}</span>
              <input
                type="text"
                placeholder={translate("e.g. FHSA-54321")}
                value={newAccountForm.account_number}
                onChange={(e) => setNewAccountForm({ ...newAccountForm, account_number: e.target.value })}
              />
            </label>

            <div className="modal-footer">
              <button type="button" className="secondary" onClick={() => setIsAccountModalOpen(false)}>
                {translate("Cancel")}
              </button>
              <button type="submit">{translate("Create Account")}</button>
            </div>
          </form>
        </FormDialog>
      )}
    </div>
  );
}
