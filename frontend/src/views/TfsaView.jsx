import { SortHeader, useTableSort, CompactSort } from "../components/TableSort";
import { numeric } from "../utils/tableSort.js";
import { financialToday } from "../utils/financialCalendar.js";
import { TfsaSummary } from "../components/RegisteredSummary";
import { FormDialog } from "../components/FormDialog";
import { locale, translate } from "../i18n.js";
import React, { useEffect, useState } from "react";
import { ImportButton } from "../components/ImportButton";
import { EmptyState } from "../components/EmptyState";
import { RegisteredAccountForm, RegisteredTransferForm } from "../components/RegisteredAccountForms";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { formatMoney, formatDate, formatAmountInput } from "../utils/formatters";
import { Plus, Trash2, Settings, ArrowRightLeft, ShieldCheck } from "lucide-react";

export function TfsaView({ onImport }) {
  const sort = useTableSort();
  const sortLabels = [translate("Date"), translate("Account"), translate("Type"), translate("Memo / Details"), translate("Amount (CAD)")];
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();

  const [summary, setSummary] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [transactions, setTransactions] = useState([]);

  // Modals
  const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
  const [roomForm, setRoomForm] = useState({ amount: "", base_year: Number(financialToday().slice(0, 4)) });

  const [isDepositModalOpen, setIsDepositModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formError, setFormError] = useState("");
  const [depositForm, setDepositForm] = useState({
    account_id: "",
    contribution_date: financialToday(),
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
      setError(err.message || translate("Failed to load TFSA details."));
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
      setNotice(translate("TFSA starting room saved."));
      setIsRoomModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(err.message || translate("Failed to update TFSA room."));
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
      setNotice(result?.warning || (editingId == null ? translate("TFSA {type} recorded.", { type: translate(depositForm.contribution_type).toLowerCase() }) : translate("TFSA transaction updated.")), result?.warning ? "warning" : "success");
      setIsDepositModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(err.message || translate("Failed to save transaction."));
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
    setNotice(translate("TFSA institution transfer recorded."));
    loadData();
  };

  const handleSaveAccount = async (account) => {
    await api.tfsa.createAccount({ ...account, opening_balance: 0 });
    setNotice(`${translate("Created account")} ${account.account_name}.`);
    loadData();
  };

  const handleDeleteTx = async (row) => {
    const confirmation = row.transfer_id ? translate("Delete both legs of this transfer?") : translate("Delete this TFSA record?");
    if (!window.confirm(confirmation)) return;
    try {
      const result = await api.tfsa.deleteTransaction(row.id);
      setNotice(result?.deleted === 2 ? translate("Transfer deleted.") : translate("Record deleted."));
      loadData();
    } catch (err) {
      setError(err.message || translate("Failed to delete."));
    }
  };

  const handleReset = async () => {
    if (!window.confirm(translate("WARNING: This will reset all TFSA contributions and room history. Continue?"))) return;
    try {
      await api.tfsa.reset();
      setNotice(translate("TFSA room and records have been reset."));
      loadData();
    } catch (err) {
      setError(err.message || translate("Reset failed."));
    }
  };

  if (loading && !summary) {
    return <div className="loading">{translate("Loading TFSA details...")}</div>;
  }

  return (
    <div className="registered-view">
      <div className="top-bar">
        <div>
          <h1>{translate("Tax-Free Savings Account (TFSA)")}</h1>
        </div>

        <div className="page-actions">
          <ImportButton onClick={onImport} />
          <button
            type="button"
            className="secondary"
            onClick={() => { setFormError(""); setIsRoomModalOpen(true); }}
          >
            <Settings size={15} />
            {translate("Set CRA Room")}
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
              setDepositForm({ account_id: accounts[0]?.id || "", contribution_date: financialToday(), amount: "", contribution_type: "Deposit", memo: "" });
              setIsDepositModalOpen(true);
            }}
          >
            <Plus size={15} />
            {translate("Add Deposit/Withdrawal")}
          </button>
        </div>
      </div>

      {error && <div className="error-banner" role="alert">{error} <button className="link" type="button" onClick={loadData}>{translate("Try again")}</button></div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {summary && <TfsaSummary summary={summary} />}

      <section className="registered-ledger">
        <div className="registered-tools">
          <h2>{translate("Transactions")}</h2>
          <span>{translate("Accounts tracked: {count}", { count: accounts.length.toLocaleString(locale) })}</span>
          <button type="button" className="link" onClick={() => { setFormError(""); setIsAccountModalOpen(true); }}>
            {translate("+ Add institution")}
          </button>
        </div>

        {!summary && error ? null : loading ? (
          <div className="loading" style={{ minHeight: "200px" }}>{translate("Loading records...")}</div>
        ) : transactions.length === 0 ? (
          <EmptyState icon={ShieldCheck}>
            <h3>{translate("No TFSA activity recorded")}</h3>
            <p>{translate("Log your contributions or import your statements to calculate your remaining CRA room.")}</p>
          </EmptyState>
        ) : (
          <div className="table-wrap table-scroll" style={{ border: "none" }} tabIndex={0} role="region" aria-label={translate("TFSA transactions")}>
            <CompactSort sort={sort} labels={sortLabels} />
            <table>
              <thead>
                <tr>
                  <SortHeader sort={sort} column={0}>{sortLabels[0]}</SortHeader>
                  <SortHeader sort={sort} column={1}>{sortLabels[1]}</SortHeader>
                  <SortHeader sort={sort} column={2}>{sortLabels[2]}</SortHeader>
                  <SortHeader sort={sort} column={3}>{sortLabels[3]}</SortHeader>
                  <SortHeader sort={sort} column={4} className="num">{sortLabels[4]}</SortHeader>
                  <th style={{ textAlign: "center" }}>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {sort.ordered((Array.isArray(transactions) ? transactions : []), [
                  t => t.contribution_date, t => t.account_name || translate("TFSA"), t => translate(t.contribution_type.replaceAll("_", " ")),
                  t => t.memo, numeric("amount"),
                ]).map((t) => {
                  const linkedTransfer = Boolean(t.transfer_id);
                  const legacyTransfer = !linkedTransfer && String(t.memo || "").startsWith("[Transfer ");

                  return (
                    <tr key={t.id}>
                      <td className="registered-date">{formatDate(t.contribution_date)}</td>
                      <td>
                        <strong>{t.account_name || translate("TFSA")}</strong>
                      </td>
                      <td>
                        <span>
                          {translate(t.contribution_type.replace("_", " "))}
                        </span>
                      </td>
                      <td className="fine registered-memo">{t.memo || "—"}</td>
                      <td className="num font-bold">
                        {formatMoney(t.amount)}
                      </td>
                      <td className="registered-actions">
                        {(t.contribution_type === "Deposit" || t.contribution_type === "Withdrawal") && !linkedTransfer && !legacyTransfer && <button type="button" className="link" aria-label={`${translate("Edit transaction")} ${t.id}`} onClick={() => { setFormError(""); setEditingId(t.id); setDepositForm({ account_id: t.tfsa_account_id, contribution_date: t.contribution_date, amount: formatAmountInput(t.amount), contribution_type: t.contribution_type, memo: t.memo || "" }); setIsDepositModalOpen(true); }}>{translate("Edit")}</button>}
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

      <div className="registered-reset">
        <button type="button" className="link destructive" onClick={handleReset}>
          {translate("Reset TFSA")}
        </button>
      </div>

      {/* CRA Room Baseline Modal */}
      {isRoomModalOpen && (
        <FormDialog onClose={() => setIsRoomModalOpen(false)} title={translate("Configure TFSA Contribution Room")}>
          <p className="fine">
            {translate("Enter your TFSA contribution room as of January 1 of the selected year, before any contributions that year. This amount includes that year’s annual limit, unused room carried forward, and eligible withdrawals added back on January 1.")}
          </p>
          <p className="fine">
            {translate("FinGlass keeps your full transaction history. It uses the amount you enter as the starting balance, applies transactions from that date onward, and adds new annual limits starting the next year.")}
          </p>

          <form onSubmit={handleSaveRoom} className="stack">
            {formError && <div className="error-banner" role="alert">{formError}</div>}
            <label>
              {translate("Base Tax Year")}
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
              {translate("Available Room on Jan 1 of Base Year (CAD)")}
              <input
                type="number"
                step="0.01"
                min="0"
                required
                placeholder={translate("e.g. 35000")}
                value={roomForm.amount}
                onChange={(e) => setRoomForm({ ...roomForm, amount: e.target.value })}
              />
            </label>

            <div className="modal-footer">
              <button type="button" className="secondary" onClick={() => setIsRoomModalOpen(false)}>
                {translate("Cancel")}
              </button>
              <button type="submit">{translate("Save Baseline Room")}</button>
            </div>
          </form>
        </FormDialog>
      )}

      {/* Deposit / Withdrawal Modal */}
      {isDepositModalOpen && (
        <FormDialog onClose={() => setIsDepositModalOpen(false)} title={editingId == null ? translate("Add TFSA Deposit or Withdrawal") : translate("Edit TFSA Transaction")}>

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
                  onChange={(e) => setDepositForm({ ...depositForm, contribution_type: e.target.value })}
                >
                  <option value="Deposit">{translate("Deposit (Contribution)")}</option>
                  <option value="Withdrawal">{translate("Withdrawal")}</option>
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
                  placeholder="0.00"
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

            <label>
              <span>{translate("Memo / Note")}</span>
              <input
                type="text"
                placeholder={translate("e.g. Monthly automated savings")}
                value={depositForm.memo}
                onChange={(e) => setDepositForm({ ...depositForm, memo: e.target.value })}
              />
            </label>

            <div className="modal-footer">
              <button type="button" className="secondary" onClick={() => setIsDepositModalOpen(false)}>
                {translate("Cancel")}
              </button>
              <button type="submit">{editingId == null ? translate("Save Record") : translate("Save Changes")}</button>
            </div>
          </form>
        </FormDialog>
      )}

      <RegisteredTransferForm
        open={isTransferModalOpen}
        accountType="TFSA"
        accounts={accounts}
        description={translate("Direct institution transfers do not affect your CRA contribution room.")}
        onClose={() => setIsTransferModalOpen(false)}
        onSave={handleSaveTransfer}
      />
      <RegisteredAccountForm
        open={isAccountModalOpen}
        accountType="TFSA"
        namePlaceholder={translate("e.g. WealthSimple Trade TFSA")}
        numberPlaceholder={translate("e.g. ACT_TFSA_001")}
        onClose={() => setIsAccountModalOpen(false)}
        onSave={handleSaveAccount}
      />
    </div>
  );
}
