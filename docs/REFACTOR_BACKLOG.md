# FinGlass refactor backlog

The items are ordered by their impact on privacy, data integrity, and maintenance. Each is scoped so it can be reviewed and verified on its own.

## 1. Scope banking caches to the signed-in session

**Completed in 1.19.6.** Chequing and credit cards keep data in their mounted views. The app remounts each view when the signed-in user changes. Filter changes and unmounts cancel pending reads, and responses are displayed only for the current filters. Both views use the same request and pagination logic.

The banking regression test delays responses across a user switch, two filter changes, and an interrupted pagination request.

[App session lifecycle](../frontend/src/App.jsx) · [Banking data hook](../frontend/src/utils/useBankingData.js) · [Banking session regression test](../frontend/src/utils/bankingSession.test.js)

## 2. Extract portfolio ZIP handling from the import views

**Completed in 1.19.7.** The portfolio backup service shares a CSV schema between export and restore for each section. Restore discovers sections once and applies their account mapping and merge rules within one transaction. Replacement applies only to sections represented in the archive.

Regression tests cover legacy and current ZIPs, partial archives, repeated restores, and rollback across sections. Repeated portfolio trades and FHSA transfer pairs retain their multiplicity.

[Portfolio backup service](../core/services/portfolio_backup_service.py) · [Archive round-trip tests](../core/test_import_and_room_regressions.py) · [FHSA backup tests](../core/test_fhsa_backup.py)

## 3. Share trade normalization across direct and staged imports

**Completed in 1.19.8.** The activity CSV and tax PDF parsers produce the same trade representation used for staged edits and commits. Both CSV import routes use the same decimal precision, transaction types, and duplicate rules. File names and row numbers remain outside the trade identity, and CSV parsers share the header helpers.

Regression coverage compares the ordered ACB ledger from direct and staged imports, including an edited row and a second file with an overlapping trade.

[Trade import service](../core/services/trade_import_service.py) · [Import paths](../core/views/imports.py) · [Import regression tests](../core/test_import_and_room_regressions.py)

## 4. Separate FHSA participation dates from the room calculations

**Completed in 1.19.9.** Participation and withdrawal dates are calculated separately from room. The summary uses the ledger for allocation and keeps the same values and uncertainty handling for the legacy `annual_room_added_since_base` API field. The frontend and other backend callers have no dependency on that field.

Regression coverage verifies qualifying withdrawal deadlines and contribution locks, including when uncertain history suppresses the room estimate.

[FHSA service](../core/services/fhsa_service.py) · [Deadline and lock tests](../core/test_fhsa_release_blockers.py) · [FHSA CRA regression cases](../core/test_fhsa_cra.py)

## 5. Make retirement plan defaults consistent across the editor and API

**Completed in 1.19.10.** The retirement API fills missing assumptions for the editor, simulator, and audit CSV. Partial plans inherit the existing engine defaults, and supported zero, false, and null values survive loading and saving. The editor renders its main tabs as separate components and exports the plan used for the last calculation.

Backend and browser regression tests cover a partial legacy plan, explicit zero and null values, and matching simulation and audit inputs.

[Plan normalization](../core/retirement/plan.py) · [Retirement editor](../frontend/src/views/RetirementView.jsx) · [Engine tests](../core/retirement/tests.py)

## 6. Avoid rebuilding full ledgers for the securities overview

**Completed in 1.19.11.** The overview reads the signed-in user's trades in one query and groups them by symbol. Each group feeds the existing cost-basis calculation in trade date and ID order.

The regression test checks the query count across multiple symbols and compares each overview total with its detailed ledger.

[ACB endpoints](../core/views/transactions.py) · [Cost-basis calculation](../core/services/acb_service.py) · [Overview regression test](../core/test_import_and_room_regressions.py)

## 7. Reuse TFSA and RRSP form components

**Completed in 1.19.12.** The TFSA and RRSP views share account and transfer dialogs with the same validation and submission feedback. Each view maps form values to its own API, including the account ID fields required to record a transfer.

Regression tests cover account and transfer creation, cancellation, validation, and editing ordinary transactions. Transfer legs stay out of the transaction editor and do not affect contribution room.

[Shared forms](../frontend/src/components/RegisteredAccountForms.jsx) · [TFSA view](../frontend/src/views/TfsaView.jsx) · [RRSP view](../frontend/src/views/RrspView.jsx) · [Registered-account form tests](../frontend/src/utils/registeredEdit.test.js)

## 8. Preserve account identity and replay banking backups safely

**Completed in 1.19.13.** Portfolio ZIPs include TFSA and RRSP account metadata and stable references that distinguish accounts with identical names and metadata. Older ZIPs remain readable by account name where it identifies a single account.

Current ZIPs use stable references for chequing and credit card transactions, so replaying a ZIP preserves identical purchases and local edits. Older ZIPs match banking rows by transaction fields and occurrence counts.

[Portfolio backup service](../core/services/portfolio_backup_service.py) · [Archive regression tests](../core/test_import_and_room_regressions.py)

## 9. Link TFSA and RRSP transfer legs

**Completed in 1.19.14.** New TFSA and RRSP transfers share an identifier across their two legs, including transfers created from CSV imports. Deleting either leg deletes the validated pair in one transaction. Account deletion requires removing or reconciling its transfers first.

Portfolio archives preserve linked pairs and reject incomplete pairs. Older memo-only transfer records remain readable and continue to be excluded from room calculations. Legacy rows require reconciliation before removal.

[Transfer service](../core/services/registered_transfers.py) · [Transfer regression tests](../core/test_import_and_room_regressions.py)

## 10. Make committed import reviews read-only

**Completed in 1.19.15.** Edits, deletions, and commits acquire the same batch lock before reading its status. Closed reviews remain available for inspection. Retrying a successful commit adds zero trades.

The Import Wizard removes draft rows through the batch-scoped endpoint. Django admin displays the review and its rows without exposing controls to override the import workflow.

[Import review service](../core/services/trade_import_service.py) · [Review regression tests](../core/test_import_and_room_regressions.py)

## 11. Keep holdings valuations in CAD

**Completed in 1.19.16.** Quote refresh stores the native quote and converts the position value to CAD before calculating gain or loss. Positions keep their saved values when a quote or conversion is unavailable. Holdings and Overview identify positions excluded from CAD totals because their saved values are in another currency.

[Valuation service](../core/services/holdings_valuation.py) · [Valuation regression tests](../core/test_holdings_valuation.py)

## 12. Preserve repeated purchases when importing bank statements

**Completed in 1.19.17.** Chequing imports match the running balance as part of each row. Credit card imports use provider references when present and count repeated rows per file when references are absent. Each upload writes its statements together and matches against the signed-in user's ledger.

[Statement import service](../core/services/bank_statement_import.py) · [Statement replay tests](../core/test_bank_statement_import.py)

## 13. Rename and delete bank accounts atomically

**Completed in 1.19.18.** Chequing and credit card renames, merges, and deletes update account metadata and transaction assignments in one database transaction. Credit card management includes older transactions with blank labels under their provider and counts all cards in one grouped transaction query.

[Bank account service](../core/services/bank_accounts.py) · [Account mutation tests](../core/test_bank_accounts.py)

## 14. Keep banking filters and transaction limits consistent

**Completed in 1.19.19.** The chequing dashboard and transaction table share filters for current and legacy categories. The table uses a count that excludes hidden or zero-amount rows when those filters apply. Both banking lists apply their row limits in the database after filtering, including when credit card filters match legacy categories.

[Banking filter tests](../core/test_banking_filters.py) · [Banking browser tests](../frontend/src/utils/bankingSession.test.js)

## 15. Load banking history one page at a time

**Completed in 1.19.20.** Chequing and credit card lists fetch up to 100 older rows on each Load More request and keep previous pages visible. The last row's date and ID set the page boundary, including when that row has since been deleted. Changing filters starts at the newest page, and a failed page can be retried without losing the rows already loaded.

[Banking pagination service](../core/services/banking_queries.py) · [Banking browser tests](../frontend/src/utils/bankingSession.test.js)

## 16. Stream banking dashboard summaries

**Completed in 1.19.21.** Chequing builds cash flow totals, categories, and insights in one pass over the fields it needs. Credit card dashboards stream expense metrics and the web app skips the recent-transactions payload. API callers can still get the latest 80 matching purchases with the default dashboard request.

[Banking dashboard tests](../core/test_banking_dashboards.py)

## 17. Apply banking category edits to the selected transactions

**Completed in 1.19.22.** Both banking endpoints validate selected transaction IDs before updating categories, and chequing applies the category chosen in the table. The screens report how many transactions the server updated. The existing empty-request operation still runs automatic recategorization.

[Recategorization tests](../core/test_bank_recategorization.py)

## 18. Validate selections before bulk banking actions

**Completed in 1.19.23.** Bulk hide, delete, edit, and recategorize share ID validation. Invalid IDs and conflicting selection fields return HTTP 400 before any writes. Credit card batch edits save transaction changes and new card labels together.

[Bulk action tests](../core/test_bank_bulk_actions.py)

## 19. Validate and save credit card edits together

**Completed in 1.19.24.** Single and batch credit card edits use the same amount validation. Single edits update only submitted fields and save the transaction and any new card label together. Entering zero as a numeric amount is supported.

[Credit card edit tests](../core/test_bank_bulk_actions.py)

## 20. Validate bank statement amounts before preview or import

**Completed in 1.19.25.** Chequing and credit card CSVs require a valid amount for each imported transaction. Invalid amounts, balances, or rewards report the file number, CSV row, and field before any statements in the upload are written. Zero amounts and optional blank balances and rewards are supported.

[Bank statement tests](../core/test_bank_statement_import.py)

## 21. Keep credit card provider selection consistent

**Completed in 1.19.26.** Auto-detection uses recognizable headers. An explicit provider conflict produces an error, and a parse failure does not trigger a second provider's parser.

## 22. Validate bank statement dates before preview

**Completed in 1.19.26.** Missing or invalid transaction dates and invalid supplied posting dates identify the affected row. Posting dates remain optional.

## 23. Handle bank statement encodings explicitly

**Completed in 1.19.26.** Bank statements accept UTF-8 and UTF-16 with a byte-order mark. Unsupported encodings produce a file-specific upload error.

## 24. Reject malformed bank statement CSVs

**Completed in 1.19.26.** Bank imports check required columns, duplicate headers, surplus values, and invalid quoting before preview or commit.

## 25. Keep credit card statement providers consistent with card labels

**Completed in 1.19.26.** Preview and commit validate provider assignments against the selected card. A single upload cannot assign statements from different providers to the same card label.

[Bank statement tests](../core/test_bank_statement_import.py)

## 26–35. Validate and coordinate updates across FinGlass

**Completed in 1.19.27.**

26. Validate manual trade symbols, dates, and decimal fields before creating or editing ACB entries.
27. Reject malformed or conflicting transaction selections before bulk trade deletion.
28. Parse net worth snapshot amounts as decimals on both create and update.
29. Return a clear date-conflict message when a net worth snapshot already exists for that day.
30. Validate TFSA and RRSP contributions against the ledger's amount precision before calculating room.
31. Serialize manual TFSA and RRSP mutations before reading room or changing transfer-linked accounts.
32. Reject malformed retirement plan sections before saving, simulating, or exporting.
33. Validate whole-number retirement inputs and interpret explicit false simulation flags correctly.
34. Reject out-of-range amounts and overlong text during portfolio restore. Coordinate restore writes with ledger mutations.
35. Cancel net worth history requests when leaving the screen or starting a newer load.

[Cross-app API tests](../core/test_cross_app_validation.py) · [Net worth browser test](../frontend/src/utils/netWorthHistory.test.js)

## 36. Keep retirement calculations tied to the current draft

**Completed in 1.19.28.** Editing assumptions cancels the pending calculation, and a save response cannot replace newer edits or start a calculation for an older draft. The editor identifies when the displayed results and CSV export still use the last calculated assumptions.

[Retirement browser test](../frontend/src/utils/retirementPlan.test.js)

## 37. Guide first-time retirement planning and show an RRSP meltdown plan

**Completed in 1.19.29.** The retirement planner identifies example data, guides users through household details, spending, savings, and pension income, and explains the first projected retirement year's cash flow. Detailed assumptions, market scenarios, and the audit remain available. The RRSP meltdown section compares withdrawals as needed with earlier withdrawals, shows the selected income target and annual schedule, and lets the user apply either approach.

[Retirement browser test](../frontend/src/utils/retirementPlan.test.js) · [Retirement engine tests](../core/retirement/tests.py)
