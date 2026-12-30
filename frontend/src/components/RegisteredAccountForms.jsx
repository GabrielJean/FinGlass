import { translate } from "../i18n.js";
import React, { useId, useState } from "react";

function RegisteredFormDialog({ eyebrow, title, description, submitLabel, failureMessage, onClose, onSave, children }) {
  const titleId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const handleClose = () => {
    if (!saving) onClose();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave();
      onClose();
    } catch (err) {
      setError(err.message || failureMessage);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={handleClose}>
      <div
        className="modal-dialog"
        role="dialog"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <p className="eyebrow">{eyebrow}</p>
        <h2 id={titleId}>{title}</h2>
        {description && <p className="fine">{description}</p>}

        <form onSubmit={handleSubmit} className="stack" aria-busy={saving}>
          {error && <div className="error-banner" role="alert">{error}</div>}
          {children}
          <div className="modal-footer">
            <button type="button" className="secondary" onClick={handleClose} disabled={saving}>{translate("Cancel")}</button>
            <button type="submit" disabled={saving}>{submitLabel}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

const emptyAccount = { account_name: "", account_number: "" };

export function RegisteredAccountForm({ open, accountType, namePlaceholder, numberPlaceholder, onClose, onSave }) {
  const [account, setAccount] = useState(emptyAccount);
  if (!open) return null;

  const saveAccount = async () => {
    await onSave(account);
    setAccount(emptyAccount);
  };

  return (
    <RegisteredFormDialog
      eyebrow={translate("NEW {account} ACCOUNT", { account: translate(accountType) })}
      title={translate("Add {account} Account", { account: translate(accountType) })}
      submitLabel={translate("Create Account")}
      failureMessage={translate("Failed to create account.")}
      onClose={onClose}
      onSave={saveAccount}
    >
      <label>
        <span>{translate("Account Name")}</span>
        <input
          type="text"
          required
          placeholder={namePlaceholder}
          value={account.account_name}
          onChange={(event) => setAccount({ ...account, account_name: event.target.value })}
        />
      </label>
      <label>
        <span>{translate("Account Number (optional)")}</span>
        <input
          type="text"
          placeholder={numberPlaceholder}
          value={account.account_number}
          onChange={(event) => setAccount({ ...account, account_number: event.target.value })}
        />
      </label>
    </RegisteredFormDialog>
  );
}

export function RegisteredTransferForm({ open, accountType, accounts, description, onClose, onSave }) {
  const [transfer, setTransfer] = useState(() => ({
    from_account_id: "",
    to_account_id: "",
    transfer_date: new Date().toISOString().split("T")[0],
    amount: "",
  }));
  if (!open) return null;

  const destinations = accounts.filter((account) => String(account.id) !== transfer.from_account_id);
  const setSource = (source) => {
    setTransfer({
      ...transfer,
      from_account_id: source,
      to_account_id: source === transfer.to_account_id ? "" : transfer.to_account_id,
    });
  };

  return (
    <RegisteredFormDialog
      eyebrow={translate("INSTITUTION TRANSFER")}
      title={translate("Direct {account}-to-{account} Transfer", { account: translate(accountType) })}
      description={description}
      submitLabel={translate("Record Transfer")}
      failureMessage={translate("Failed to record transfer.")}
      onClose={onClose}
      onSave={() => onSave(transfer)}
    >
      <div className="form-grid-2">
        <label>
          <span>{translate("From Account")}</span>
          <select required value={transfer.from_account_id} onChange={(event) => setSource(event.target.value)}>
            <option value="">{translate("Select source account...")}</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>{account.account_name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>{translate("To Account")}</span>
          <select
            required
            value={transfer.to_account_id}
            onChange={(event) => setTransfer({ ...transfer, to_account_id: event.target.value })}
          >
            <option value="">{translate("Select destination account...")}</option>
            {destinations.map((account) => (
              <option key={account.id} value={account.id}>{account.account_name}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="form-grid-2">
        <label>
          <span>{translate("Amount (CAD)")}</span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            required
            value={transfer.amount}
            onChange={(event) => setTransfer({ ...transfer, amount: event.target.value })}
          />
        </label>
        <label>
          <span>{translate("Transfer Date")}</span>
          <input
            type="date"
            required
            value={transfer.transfer_date}
            onChange={(event) => setTransfer({ ...transfer, transfer_date: event.target.value })}
          />
        </label>
      </div>
    </RegisteredFormDialog>
  );
}
