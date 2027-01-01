# FinGlass Import Guide

Open **Import data** in the sidebar or use the import button on the account page. Choose the type of data you want to bring in. The wizard shows the document to download, the expected format, and where to get it.

| Import type | Source | File to use |
| --- | --- | --- |
| Chequing transactions | Wealthsimple | Custom activity statement CSV, typically `chequing-activities-*.csv` |
| Credit card transactions | Wealthsimple | Custom activity statement CSV, typically `card-activities-*.csv` |
| Credit card transactions | Rogers Bank Mastercard | Transaction history CSV |
| Holdings snapshot | Wealthsimple | Holdings report CSV |
| Capital gains & ACB | Wealthsimple Trade | Non-registered Custom activity statement CSV |
| Capital gains & ACB | Broker or fund issuer | PDF with return of capital or reinvested capital gains details for a single fund |
| Pay history | Government of Canada | Pay history Excel workbook (`.xlsx`) |
| Registered accounts → Wealthsimple | Wealthsimple | Custom activity statement CSV for one or more TFSA, RRSP or FHSA accounts |
| Registered accounts → Custom import | FinGlass | Download the template for your account type and fill it in by hand |

## Download your file

### Wealthsimple

Open [Wealthsimple Documents](https://my.wealthsimple.com/app/docs) in a browser and click **Generate document**. [Wealthsimple custom statement guide](https://help.wealthsimple.com/hc/en-ca/articles/35654428540571-Request-a-custom-statement)

- **Chequing, credit card or non-registered trades.** Choose **Custom activity statement**, set the date range, click **Next**, select the account or card, then choose **Download CSV**. Wealthsimple downloads separate files for chequing, card and investing activity. Import each type separately. If you reach Wealthsimple’s activity limit, download shorter date ranges.
- **Holdings.** Choose **Holdings report (CSV)**, set the as-of date, click **Next**, then select the accounts to include and download the CSV. Include every account you want in the replacement snapshot.
- **Registered accounts.** Choose **Custom activity statement**, set the date range, select any registered accounts you want, and choose **Download CSV**. Upload the original file under **Registered accounts → Wealthsimple**.

### Original purchase cost for ACB

Set the first investment activity export to start on or before your earliest purchase. In the **Capital gains & ACB** preview, look for **Buy** rows with the original quantity and purchase amount. The activity CSV supplies the trade history for ACB. The holdings report updates the portfolio snapshot.

If the purchase happened at a previous broker or falls outside the export, use the original trade confirmation. In **Capital Gains (ACB)**, choose **Record Trade**, select **Buy**, and enter the ticker, original trade date, shares, and total purchase amount in CAD before commission. Enter the commission in its own field.

### Rogers Bank Mastercard

Sign in to [Rogers Bank online](https://www.rogersbank.com/en/online_banking/). Under **I want to…**, choose **View transaction history**, open the transaction download menu, select **CSV**, then click **Download**. In FinGlass, select **Credit card transactions**. If the provider is not detected, choose **Rogers Bank** under **Card issuer**. Use a separate destination card label for each issuer. [Rogers Bank account help](https://www.rogersbank.com/en/help_centre_answers/managing_your_account/)

### Tax or distribution PDFs

Look in your broker’s tax documents or the fund issuer’s tax information page for a PDF that identifies return of capital or reinvested capital gains. Use a separate document for each fund and start the filename with its ticker, for example `SYMBOL-T3-2025.pdf`. Select **Capital gains & ACB** and verify the ticker, amounts and dates in the preview.

### Government of Canada pay history

Look for the Excel workbook in your federal payroll portal’s pay history. A supported sheet starts with these column headers: `Pay Date`, `Pay Week`, `Cheque Number`, `Pay Type`, `Pay Group`, `Department`, `Gross`, `Taxes`, `Deductions` and `Net`. Upload the `.xlsx` workbook as exported. Matching paycheques are skipped. Different details for the same pay date and cheque number block the import until you resolve the conflict.

### TFSA, RRSP and FHSA

Choose **Registered accounts → Wealthsimple** to import Wealthsimple activity for all supported registered accounts in the file. Upload separate statements one at a time. If the download includes taxable activity, use **Capital gains & ACB** to review those trades separately.

FinGlass adds recognizable CAD bank deposits and withdrawals to your existing history and skips trades, dividends, interest, fees and other activity that does not belong in the contribution ledger. Review transfers and unclassified cash movements separately. Classify imported FHSA withdrawals in FHSA and verify any RRSP deduction or refund details against your records. A date-range statement does not establish your opening room or complete history.

To create a FinGlass-format CSV yourself, choose **Registered accounts → Custom import**, then select **TFSA**, **RRSP** or **FHSA**. Download its template, then fill it in by hand using your institution’s transaction history. Confirming a template import replaces that account type’s history and setup.

## Upload and review

1. Select the import type and choose your file. Use **Auto-detect** if you already have a supported export and need FinGlass to identify it. If you select several files, keep them to one type. Holdings, TFSA, RRSP and FHSA accept one file at a time.
2. Review the parsed rows. Search or use the **Duplicates** filter to see what will be skipped and why. The staged **Capital gains & ACB** review also lets you remove rows before committing.
3. Choose **Confirm import** or **Commit to Ledger** to save. For holdings and legacy FinGlass-format registered CSVs, review the replacement warning and choose **Replace and import**. Choose **Cancel** to exit the preview.

**Already recorded** includes transactions you entered by hand. Wealthsimple buys, sales and registered deposits and withdrawals use the effective date first, then the settlement date if provided. A personal note can differ from the statement description. Each saved transaction covers one occurrence in the statement. Review matching amounts carefully if you made separate payments on those two dates.

When you add a matching ACB trade, registered deposit, withdrawal or transfer manually, FinGlass asks for confirmation. Confirm only if you made a separate transaction.

Banking imports match transactions within the destination account or card. Chequing uses the running balance when the file supplies one. Credit cards use provider references when available. For files without distinguishing details, FinGlass counts matching rows and imports additional occurrences. For matching entries without a source file, confirming an import can fill missing references, posting dates, card digits, balances or transaction codes. Preview leaves saved records untouched.

Holdings and custom registered replacement imports review the replacement file on its own. For holdings with the same account, date and symbol, the last row wins. TFSA and RRSP imports check for repeated transactions within the file. FHSA imports preserve repeated transactions.

If the preview has no rows, check that the export covers dates with activity and matches the document named in the wizard. If a tax PDF shows an unexpected ticker, check the start of the filename before confirming.

## Backup and restore

Open **Backups & exports** in the Import Wizard. Use **Download Full Archive (.ZIP)** to export your portfolio, paychecks, retirement plan, and registered contribution room settings. Use **Restore ZIP archive** to upload a previously exported archive. Restoring merges data into your account and may update matching records. Current ZIPs use stable references when merging banking transactions, so replaying a ZIP adds only missing records and preserves local edits. Older ZIPs match banking transactions by their recorded fields and occurrence counts. Current ZIPs preserve empty TFSA and RRSP accounts, account numbers, opening balances, and the account linked to each contribution. Older ZIPs match those contributions by account name and require the name to identify a single account. Current ZIPs preserve TFSA and RRSP transfer links. Older memo-only transfer records remain viewable and require reconciliation before removal.

For a whole-installation backup, superusers can download or restore a SQLite database from **Admin Control**. Restoring a SQLite snapshot replaces the active database, including user accounts and financial records.
