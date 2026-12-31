import { translate } from "../i18n.js";
import React, { useEffect, useRef, useState } from "react";
import { featureCatalog } from "../utils/featureCatalog";
import "./FeatureSetupDialog.css";

import { FileUp, ChartPie, TrendingUp, ArrowLeftRight, CreditCard, ReceiptText, PiggyBank, Landmark, House, CalendarDays, Scale } from "lucide-react";

const tools = {
  imports: { Icon: FileUp, title: translate("Import data"), summary: translate("Review statements and restore backups.") },
  holdings_overview: { Icon: ChartPie, title: translate("Holdings"), summary: translate("See market prices and portfolio value.") },
  acb_tracker: { Icon: TrendingUp, title: translate("Capital gains"), summary: translate("Track adjusted cost base and gains on sales.") },
  chequing_tracker: { Icon: ArrowLeftRight, title: translate("Cash flow"), summary: translate("Compare deposits and spending each month.") },
  credit_card: { Icon: CreditCard, title: translate("Credit card"), summary: translate("Break down spending by store and category.") },
  paycheck_tracker: { Icon: ReceiptText, title: translate("Paychecks"), summary: translate("Review federal government pay and deductions.") },
  tfsa_tracker: { Icon: PiggyBank, title: translate("TFSA"), summary: translate("Track contributions and available room.") },
  rrsp_tracker: { Icon: Landmark, title: translate("RRSP"), summary: translate("Check deduction limits and unused contributions.") },
  fhsa_tracker: { Icon: House, title: translate("FHSA"), summary: translate("Follow your savings for a first home.") },
  retirement_planner: { Icon: CalendarDays, title: translate("Retirement planning"), summary: translate("Compare retirement scenarios in Quebec.") },
  net_worth: { Icon: Scale, title: translate("Net worth"), summary: translate("See how assets and debts change over time.") },
};

export function FeatureSetupDialog({ features, onComplete }) {
  const dialogRef = useRef(null);
  const headingRef = useRef(null);
  const [selected, setSelected] = useState(() => Object.fromEntries(
    featureCatalog.map(({ key }) => [key, key === "imports"]),
  ));
  const [showDetails, setShowDetails] = useState(false);
  const count = Object.values(selected).filter(Boolean).length;
  const allSelected = count === featureCatalog.length;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    headingRef.current.focus();
    return () => dialog.close();
  }, []);

  async function save(selection) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onComplete(selection);
    } catch (err) {
      setError(err?.message || translate("Couldn’t save your feature preferences. Try again."));
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="feature-setup"
      aria-labelledby="feature-setup-title"
      aria-describedby="feature-setup-intro"
      onCancel={(event) => event.preventDefault()}
    >
      <form onSubmit={(event) => { event.preventDefault(); save(selected); }}>
        <header className="feature-setup-heading">
          <span>{translate("Welcome to FinGlass")}</span>
          <h2 id="feature-setup-title" ref={headingRef} tabIndex={-1}>{translate("Choose your tools")}</h2>
          <p id="feature-setup-intro">
            {translate("You can change these choices in Settings & Features anytime. No files needed now.")}
          </p>
        </header>

        <div className="feature-setup-toolbar">
          <label>
            <input type="checkbox" checked={showDetails} onChange={() => setShowDetails(!showDetails)} />
            {translate("Show setup details")}
          </label>
          <button type="button" disabled={saving} onClick={() => {
            setSelected(Object.fromEntries(featureCatalog.map(({ key }) => [key, !allSelected])));
          }}>
            {allSelected ? translate("Clear all") : translate("Select all")}
          </button>
        </div>

        <div className="feature-setup-options">
          {featureCatalog.map(({ key, desc, effort, inputs }) => {
            const { Icon, title, summary } = tools[key];
            return (
              <label className="feature-setup-option" key={key}>
                <Icon size={21} aria-hidden="true" />
                <strong id={`tool-${key}`}>{title}</strong>
                <input
                  type="checkbox"
                  checked={selected[key]}
                  disabled={saving}
                  aria-labelledby={`tool-${key}`}
                  aria-describedby={`description-${key}`}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setSelected((current) => ({ ...current, [key]: checked }));
                  }}
                />
                <span id={`description-${key}`}>
                  {showDetails ? desc : summary}
                  {showDetails && <span><b>{effort}.</b> {inputs}</span>}
                </span>
              </label>
            );
          })}
        </div>

        <footer className="feature-setup-footer">
          {error && <p className="error-banner" role="alert">{error}</p>}
          <output>{translate("{count} of {total} selected", { count, total: featureCatalog.length })}</output>
          <button type="button" className="secondary" disabled={saving} onClick={() => save(features)}>
            {translate("Keep current settings")}
          </button>
          <button type="submit" disabled={saving}>{saving ? translate("Saving…") : translate("Continue")}</button>
        </footer>
      </form>
    </dialog>
  );
}
