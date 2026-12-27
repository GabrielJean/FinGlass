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
            <button type="button" className="secondary" onClick={handleClose} disabled={saving}>Cancel</button>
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
      eyebrow={`NEW ${accountType} ACCOUNT`}
      title={`Add ${accountType} Account`}
      submitLabel="Create Account"
      failureMessage="Failed to create account."
      onClose={onClose}
      onSave={saveAccount}
    >
      <label>
        <span>Account Name</span>
        <input
          type="text"
          required
          placeholder={namePlaceholder}
          value={account.account_name}
          onChange={(event) => setAccount({ ...account, account_name: event.target.value })}
        />
      </label>
      <label>
        <span>Account Number (optional)</span>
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
      eyebrow="INSTITUTION TRANSFER"
      title={`Direct ${accountType}-to-${accountType} Transfer`}
      description={description}
      submitLabel="Record Transfer"
      failureMessage="Failed to record transfer."
      onClose={onClose}
      onSave={() => onSave(transfer)}
    >
      <div className="form-grid-2">
        <label>
          <span>From Account</span>
          <select required value={transfer.from_account_id} onChange={(event) => setSource(event.target.value)}>
            <option value="">Select source account...</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>{account.account_name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>To Account</span>
          <select
            required
            value={transfer.to_account_id}
            onChange={(event) => setTransfer({ ...transfer, to_account_id: event.target.value })}
          >
            <option value="">Select destination account...</option>
            {destinations.map((account) => (
              <option key={account.id} value={account.id}>{account.account_name}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="form-grid-2">
        <label>
          <span>Amount (CAD)</span>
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
          <span>Transfer Date</span>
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
