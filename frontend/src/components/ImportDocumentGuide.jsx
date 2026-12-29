import React from "react";
import { Download, ExternalLink } from "lucide-react";

const wealthsimpleDocuments = "https://my.wealthsimple.com/app/docs";
const rogersOnlineBanking = "https://www.rogersbank.com/en/online_banking/";

export const importSources = {
  holdings: "Wealthsimple",
  acb: "Wealthsimple / fund issuer",
  chequing: "Wealthsimple",
  credit: "Wealthsimple / Rogers Bank",
  paychecks: "Government of Canada",
  "registered-wealthsimple": "Wealthsimple or FinGlass template",
};

function SourceLink({ href, children }) {
  return (
    <a className="import-guide-link" href={href} target="_blank" rel="noopener noreferrer">
      {children} <ExternalLink size={14} aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function WealthsimpleExport({ documentType, selection, filename }) {
  return (
    <>
      <ol>
        <li>Open <SourceLink href={wealthsimpleDocuments}>Wealthsimple Documents</SourceLink> and click <strong>Generate document</strong>.</li>
        <li>Choose <strong>{documentType}</strong>.</li>
        <li>{selection} Select <strong>Download CSV</strong>.</li>
      </ol>
      {filename && <p>Look for <code>{filename}</code> in your downloads.</p>}
    </>
  );
}

const customActivity = "Custom activity statement";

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
    <DocumentCard source="Wealthsimple" title={customActivity} format="CSV">
      <WealthsimpleExport
        documentType={customActivity}
        selection="Choose the date range, click Next, then select your TFSA, RRSP or FHSA accounts."
        filename="activities-export-*.csv"
      />
      <p>Upload the original CSV to add eligible activity from the selected TFSA, RRSP and FHSA accounts in one import. To import taxable activity from the same file, select <strong>Capital gains &amp; ACB</strong> separately.</p>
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
        Already have a supported file? FinGlass uses the filename and contents to pick an import type.
        For download instructions or to choose a destination account, select its import type above.
        If you upload several files, choose one type at a time.
      </p>
    );
  }

  if (category === "chequing") {
    return (
      <DocumentCard source={importSources.chequing} title={customActivity} format="CSV">
        <WealthsimpleExport documentType={customActivity} selection="Choose the date range, click Next, then select your chequing account." filename="chequing-activities-*.csv" />
      </DocumentCard>
    );
  }

  if (category === "credit") {
    return (
      <div className="import-documents">
        {creditProvider !== "rogers" && (
          <DocumentCard source="Wealthsimple Credit Card" title={customActivity} format="CSV">
            <WealthsimpleExport documentType={customActivity} selection="Choose the date range, click Next, then select your credit card." filename="card-activities-*.csv" />
          </DocumentCard>
        )}
        {creditProvider !== "wealthsimple" && (
          <DocumentCard source="Rogers Bank Mastercard" title="Transaction history export" format="CSV">
            <ol>
              <li>Sign in to <SourceLink href={rogersOnlineBanking}>Rogers Bank online</SourceLink>.</li>
              <li>Under <strong>I want to…</strong>, choose <strong>View transaction history</strong>.</li>
              <li>Open the transaction download menu, choose <strong>CSV</strong>, then click <strong>Download</strong>.</li>
            </ol>
          </DocumentCard>
        )}
      </div>
    );
  }

  if (category === "holdings") {
    return (
      <DocumentCard source={importSources.holdings} title="Holdings report" format="CSV">
        <WealthsimpleExport documentType="Holdings report (CSV)" selection="Choose an as-of date, click Next, then select every account you want in the snapshot." filename="holdings-*.csv" />
        <p className="import-replacement-note">Confirming replaces your entire current holdings snapshot.</p>
      </DocumentCard>
    );
  }

  if (category === "acb") {
    return (
      <div className="import-documents">
        <DocumentCard source="Wealthsimple Trade" title="Non-registered trading activity" format="CSV">
          <WealthsimpleExport documentType={customActivity} selection="Choose the date range, click Next, then select your taxable (non-registered) trading accounts." filename="activities-export-*.csv" />
          <p>For your first import, start the date range on or before your earliest purchase. FinGlass reads the <strong>Buy</strong> rows in the activity CSV to build the starting cost.</p>
          <p>If a purchase is missing, find the original trade confirmation from the broker where you bought it. In <strong>Capital Gains (ACB)</strong>, choose <strong>Record Trade</strong> and enter the original Buy. Enter the quantity, trade date, total purchase amount in CAD before commission, and the commission separately.</p>
        </DocumentCard>
        <DocumentCard source="Broker or fund issuer" title="Tax or distribution document" format="PDF">
          <p>In your broker’s tax documents or on the fund issuer’s tax information page, look for a PDF showing return of capital or reinvested capital gains.</p>
          <p>Use a document for one fund and start the filename with its ticker, for example <code>SYMBOL-T3-2025.pdf</code>. Verify the amounts in the preview.</p>
        </DocumentCard>
      </div>
    );
  }

  if (category === "paychecks") {
    return (
      <DocumentCard source={importSources.paychecks} title="Pay history workbook" format="XLSX">
        <p>Look in your federal payroll portal’s pay history for the Excel export. The workbook should list paycheques in rows with columns such as <strong>Pay Date</strong>, <strong>Cheque Number</strong>, <strong>Gross</strong> and <strong>Net</strong>.</p>
        <p>Upload the workbook as exported. FinGlass skips paycheques already in your history.</p>
        <details>
          <summary>See all required columns</summary>
          <p>Pay Date, Pay Week, Cheque Number, Pay Type, Pay Group, Department, Gross, Taxes, Deductions and Net.</p>
        </details>
      </DocumentCard>
    );
  }

  if (category === "registered-wealthsimple") return <RegisteredWealthsimpleGuide />;

  const accountType = category.toUpperCase();
  const template = `date,account,type,amount,year,${registeredColumns[category]}\r\n`;
  return (
    <DocumentCard source="FinGlass template" title={`Create your ${accountType} CSV by hand`} format="CSV">
      <p>Download the template and fill it in yourself using your institution’s transaction history. For an original Wealthsimple Custom activity statement, choose <strong>Wealthsimple</strong> as the import source.</p>
      <a className="import-guide-link" href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`} download={`finglass-${category}-template.csv`}>
        <Download size={15} aria-hidden="true" /> Download {accountType} CSV template
      </a>
      <p>Use one row per transaction. Enter a date as <code>YYYY-MM-DD</code>, an account name, a type (<code>Deposit</code>, <code>Withdrawal</code> or <code>Transfer</code>) and a positive amount. For transfers between accounts of this type, also enter the destination account.</p>
      <details>
        <summary>Include existing setup</summary>
        <p>To carry over an opening balance, add an <code>OpeningBalance</code> row with the <code>amount</code> and <code>year</code>.
          {category !== "fhsa" && <> Add any annual limit overrides as <code>AnnualLimit</code> rows with the amount and year.</>}
        </p>
      </details>
      <p className="import-replacement-note">Confirming a template import replaces all your {accountType} accounts, history and opening balance settings. Include everything you want to keep.</p>
    </DocumentCard>
  );
}
