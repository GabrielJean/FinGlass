# FinGlass refactor backlog

The items are ordered by their impact on privacy, data integrity, and maintenance. Each is scoped so it can be reviewed and verified on its own.

## 1. Scope banking caches to the signed-in session

**Completed in 1.19.6.** Chequing and credit cards keep data in their mounted views. The app remounts each view when the signed-in user changes. Filter changes and unmounts cancel pending reads, and responses are displayed only for the current filters. Both views use the same request and pagination logic.

The banking regression test delays responses across a user switch, two filter changes, and an interrupted pagination request.

[App session lifecycle](../frontend/src/App.jsx) · [Banking data hook](../frontend/src/utils/useBankingData.js) · [Banking session regression test](../frontend/src/utils/bankingSession.test.js)

## 2. Extract portfolio ZIP handling from the import views

**Completed in 1.19.7.** The portfolio backup service shares a CSV schema between export and restore for each section. Restore discovers sections once and applies their account mapping and merge rules within one transaction. Replacement applies only to sections represented in the archive.

Regression tests cover legacy and current ZIPs, partial archives, repeated restores, and rollback across sections. Repeated portfolio trades and FHSA transfer pairs retain their multiplicity. Banking transactions still append in merge mode.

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
