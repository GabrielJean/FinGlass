import { translate } from "../i18n.js";
import React from "react";
import { Download, ExternalLink } from "lucide-react";

const wealthsimpleDocuments = "https://my.wealthsimple.com/app/docs";
const rogersOnlineBanking = "https://www.rogersbank.com/en/online_banking/";

export const importSources = {
  holdings: "Wealthsimple",
  acb: translate("Wealthsimple / fund issuer"),
  chequing: "Wealthsimple",
  credit: translate("Wealthsimple / Rogers Bank"),
  paychecks: translate("Government of Canada"),
  "registered-wealthsimple": translate("Wealthsimple or FinGlass template"),
};

function SourceLink({ href, children }) {
  return (
    <a className="import-guide-link" href={href} target="_blank" rel="noopener noreferrer">
      {children} <ExternalLink size={14} aria-hidden="true" />
      <span className="sr-only"> {translate("(opens in a new tab)")}</span>
    </a>
  );
}

function WealthsimpleExport({ documentType, selection, filename }) {
  return (
    <>
      <ol>
        <li>{translate("Open")} <SourceLink href={wealthsimpleDocuments}>{translate("Wealthsimple Documents")}</SourceLink> {translate("and click")} <strong>{translate("Generate document")}</strong>.</li>
        <li>{translate("Choose")} <strong>{documentType}</strong>.</li>
        <li>{selection} {translate("Select")} <strong>{translate("Download CSV")}</strong>.</li>
      </ol>
      {filename && <p>{translate("Look for")} <code>{filename}</code> {translate("in your downloads.")}</p>}
    </>
  );
}

const customActivity = translate("Custom activity statement");

function DocumentCard({ source, title, format, children }) {
  return (
    <article className="import-document">
      <div className="import-document-meta">
        <span>{source}</span>
        <span className="import-format">{format}</span>
      </div>
      <h3>{title}</h3>
      {children}
    </article>
  );
}

function RegisteredWealthsimpleGuide() {
  return (
    <DocumentCard source={translate("Wealthsimple")} title={customActivity} format="CSV">
      <WealthsimpleExport
        documentType={customActivity}
        selection={translate("Choose the date range, click Next, then select your TFSA, RRSP or FHSA accounts.")}
        filename="activities-export-*.csv"
      />
      <p>{translate("Upload the original CSV to add eligible activity from the selected TFSA, RRSP and FHSA accounts in one import. To import taxable activity from the same file, select")} <strong>{translate("Capital gains & ACB")}</strong> {translate("separately.")}</p>
    </DocumentCard>
  );
}

const registeredColumns = {
  tfsa: "destination_account,memo",
  rrsp: "destination_account,memo,is_unused,deducted_tax_year,is_unused_refund",
  fhsa: "destination_account,memo,contribution_source,withdrawal_classification,designated_type",
};

export function ImportDocumentGuide({ category, creditProvider }) {
  if (category === "auto") {
    return (
      <p className="import-auto-guide">
        {translate("Already have a supported file? FinGlass uses the filename and contents to pick an import type. For download instructions or to choose a destination account, select its import type above. If you upload several files, choose one type at a time.")}
      </p>
    );
  }

  if (category === "chequing") {
    return (
      <DocumentCard source={importSources.chequing} title={customActivity} format="CSV">
        <WealthsimpleExport documentType={customActivity} selection={translate("Choose the date range, click Next, then select your chequing account.")} filename="chequing-activities-*.csv" />
      </DocumentCard>
    );
  }

  if (category === "credit") {
    return (
      <div className="import-documents">
        {creditProvider !== "rogers" && (
          <DocumentCard source={translate("Wealthsimple Credit Card")} title={customActivity} format="CSV">
            <WealthsimpleExport documentType={customActivity} selection={translate("Choose the date range, click Next, then select your credit card.")} filename="card-activities-*.csv" />
          </DocumentCard>
        )}
        {creditProvider !== "wealthsimple" && (
          <DocumentCard source={translate("Rogers Bank Mastercard")} title={translate("Transaction history export")} format="CSV">
            <ol>
              <li>{translate("Sign in to")} <SourceLink href={rogersOnlineBanking}>{translate("Rogers Bank online")}</SourceLink>.</li>
              <li>{translate("Under")} <strong>{translate("I want to…")}</strong>{translate(", choose")} <strong>{translate("View transaction history")}</strong>.</li>
              <li>{translate("Open the transaction download menu, choose")} <strong>{translate("CSV")}</strong>{translate(", then click")} <strong>{translate("Download")}</strong>.</li>
            </ol>
          </DocumentCard>
        )}
      </div>
    );
  }

  if (category === "holdings") {
    return (
      <DocumentCard source={importSources.holdings} title={translate("Holdings report")} format="CSV">
        <WealthsimpleExport documentType={translate("Holdings report (CSV)")} selection={translate("Choose an as-of date, click Next, then select every account you want in the snapshot.")} filename="holdings-*.csv" />
        <p className="import-replacement-note">{translate("Confirming replaces your entire current holdings snapshot.")}</p>
      </DocumentCard>
    );
  }

  if (category === "acb") {
    return (
      <div className="import-documents">
        <DocumentCard source={translate("Wealthsimple Trade")} title={translate("Non-registered trading activity")} format="CSV">
          <WealthsimpleExport documentType={customActivity} selection={translate("Choose the date range, click Next, then select your taxable (non-registered) trading accounts.")} filename="activities-export-*.csv" />
          <p>{translate("For your first import, start the date range on or before your earliest purchase. FinGlass reads the")} <strong>{translate("Buy")}</strong> {translate("rows in the activity CSV to build the starting cost.")}</p>
          <p>{translate("If a purchase is missing, find the original trade confirmation from the broker where you bought it. In")} <strong>{translate("Capital Gains (ACB)")}</strong>{translate(", choose")} <strong>{translate("Record Trade")}</strong> {translate("and enter the original Buy. Enter the quantity, trade date, total purchase amount in CAD before commission, and the commission separately.")}</p>
        </DocumentCard>
        <DocumentCard source={translate("Broker or fund issuer")} title={translate("Tax or distribution document")} format="PDF">
          <p>{translate("In your broker’s tax documents or on the fund issuer’s tax information page, look for a PDF showing return of capital or reinvested capital gains.")}</p>
          <p>{translate("Use a document for one fund and start the filename with its ticker, for example")} <code>SYMBOL-T3-2025.pdf</code>{translate(". Verify the amounts in the preview.")}</p>
        </DocumentCard>
      </div>
    );
  }

  if (category === "paychecks") {
    return (
      <DocumentCard source={importSources.paychecks} title={translate("Pay history workbook")} format="XLSX">
        <p>{translate("Look in your federal payroll portal’s pay history for the Excel export. The workbook should list paycheques in rows with columns such as")} <strong>{translate("Pay Date")}</strong>, <strong>{translate("Cheque Number")}</strong>, <strong>{translate("Gross")}</strong> {translate("and")} <strong>{translate("Net")}</strong>.</p>
        <p>{translate("Upload the workbook as exported. FinGlass skips paycheques already in your history.")}</p>
        <details>
          <summary>{translate("See all required columns")}</summary>
          <p>{translate("Pay Date, Pay Week, Cheque Number, Pay Type, Pay Group, Department, Gross, Taxes, Deductions and Net.")}</p>
        </details>
      </DocumentCard>
    );
  }

  if (category === "registered-wealthsimple") return <RegisteredWealthsimpleGuide />;

  const accountType = translate(category.toUpperCase());
  const template = `date,account,type,amount,year,${registeredColumns[category]}\r\n`;
  return (
    <DocumentCard source={translate("FinGlass template")} title={translate("Create your {account} CSV by hand", { account: accountType })} format="CSV">
      <p>{translate("Download the template and fill it in yourself using your institution’s transaction history. For an original Wealthsimple Custom activity statement, choose")} <strong>{translate("Wealthsimple")}</strong> {translate("as the import source.")}</p>
      <a className="import-guide-link" href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`} download={`finglass-${category}-template.csv`}>
        <Download size={15} aria-hidden="true" /> {translate("Download {account} CSV template", { account: accountType })}
      </a>
      <p>{translate("Use one row per transaction. Enter a date as")} <code>YYYY-MM-DD</code>{translate(", an account name, a type (")}<code>Deposit</code>, <code>Withdrawal</code> {translate("or")} <code>Transfer</code>{translate(") and a positive amount. For transfers between accounts of this type, also enter the destination account.")}</p>
      <details>
        <summary>{translate("Include existing setup")}</summary>
        <p>{translate("To carry over an opening balance, add an")} <code>OpeningBalance</code> {translate("row with the")} <code>amount</code> {translate("and")} <code>year</code>.
          {category !== "fhsa" && <> {translate("Add any annual limit overrides as")} <code>AnnualLimit</code> {translate("rows with the amount and year.")}</>}
        </p>
      </details>
      <p className="import-replacement-note">{translate("Confirming a template import replaces all your {account} accounts, history and opening balance settings. Include everything you want to keep.", { account: accountType })}</p>
    </DocumentCard>
  );
}
