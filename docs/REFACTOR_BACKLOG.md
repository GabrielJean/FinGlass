# FinGlass refactor backlog

The items are ordered by their impact on privacy, data integrity, and maintenance. Each is scoped so it can be reviewed and verified on its own.

## 1. Scope banking caches to the signed-in session

**Completed in 1.19.6.** Chequing and credit cards keep data in their mounted views. The app remounts each view when the signed-in user changes. Filter changes and unmounts cancel pending reads, and responses are displayed only for the current filters. Both views use the same request and pagination logic.

The banking regression test delays responses across a user switch, two filter changes, and an interrupted pagination request.

[App session lifecycle](../frontend/src/App.jsx) · [Banking data hook](../frontend/src/utils/useBankingData.js) · [Banking session regression test](../frontend/src/utils/bankingSession.test.js)

## 2. Extract portfolio ZIP handling from the import views

`core/views/imports.py` contains broker parsers, staged review, CSV export, and the full ZIP restore. The restore repeats section discovery and uses one generic CSV importer for several different identity and merge rules.

Move portfolio ZIP handling to a dedicated service first. Give each section an explicit schema, account mapping, and merge or replacement behavior. Keep the transaction boundary around the entire restore and preserve the existing URLs and response format.

**Verify** legacy and current ZIPs, repeated restores, valid archives with missing sections, and rollback when a late section fails. Preserve legitimate repeated trades and FHSA transfer pairs. Use synthetic data and disposable databases.

[Import and backup implementation](../core/views/imports.py) · [Archive round-trip tests](../core/test_import_and_room_regressions.py) · [FHSA backup tests](../core/test_fhsa_backup.py)

## 3. Share trade normalization across direct and staged imports

The direct importer parses broker values, staging persists a subset of those values, and staged edits independently normalize dates, numbers, and transaction types. The recent memo-loss fix shows how easily a field can fall out of sync between these paths. The import module also defines the same CSV header helpers twice.

Start by consolidating the identical header helpers. Then use one trade-row representation for the parser, staged edits, and commit. Keep provider-specific parsing outside it and keep file provenance separate from trade identity.

**Verify** that importing the same synthetic statement by either route produces the same ledger, reimport is safe, and two distinct trades on the same day retain their order.

[Import paths](../core/views/imports.py) · [Manual transaction parsing](../core/services/transactions_service.py) · [Import regression tests](../core/test_import_and_room_regressions.py)

## 4. Separate FHSA participation dates from the room calculations

The FHSA summary calls both `calculate_fhsa_ledger` and `_simulate_fhsa_room`. The latter still supplies participation dates and a legacy summary field, while the ledger drives allocation and validation.

Extract the date calculations into a small function and give each summary field a single source. Trace consumers of the legacy annual-room field before changing it. Keep changes to tax rules in a separate patch.

**Verify** that qualifying withdrawal deadlines, same-day ordering, excess corrections, re-participation room, and uncertainty flags match the existing behavior.

[FHSA service](../core/services/fhsa_service.py) · [FHSA CRA regression cases](../core/test_fhsa_cra.py) · [Same-year cases](../core/test_fhsa_same_year_repro.py)

## 5. Make retirement plan defaults consistent across the editor and API

The React editor and Django parser both supply defaults and already differ for spouse balances, strategy mode, and cash reserves. When loading an older saved plan, the editor shallow-merges its defaults for display and sends the unmerged plan to the simulator.

Define a canonical normalization step for saved plans and simulation inputs. Keep user-entered zero, false, and null values where supported. After the input contract is stable, extract the editor's major tabs into components that receive the normalized plan and results.

**Verify** that a partial legacy plan displays and simulates the same assumptions and that its simulation and audit export agree.

[Retirement editor](../frontend/src/views/RetirementView.jsx) · [Retirement API](../core/views/retirement.py) · [Engine tests](../core/retirement/tests.py)

## 6. Avoid rebuilding full ledgers for the securities overview

The overview queries securities, then runs a separate transaction query and builds a complete ledger for each symbol. It only returns a final balance, realized gain, and count.

Read the user's trades in one ordered query and group by symbol. Keep `trade_date` and `id` ordering within each symbol. Reuse the existing cost-basis calculation and introduce a summary-only path only if profiling shows ledger row allocation is significant.

**Verify** with a query-count test across multiple symbols and compare the overview totals to the corresponding detailed ledgers.

[ACB endpoints](../core/views/transactions.py) · [Cost-basis calculation](../core/services/acb_service.py) · [ACB display test](../frontend/src/utils/acbLedger.test.js)

## 7. Reuse TFSA and RRSP form components

The TFSA and RRSP views each own similar opening-room, account, transaction, and transfer dialogs. The form markup and loading and error handling are largely repeated, while transaction rules differ.

Extract the common transfer and account form markup first. Let each view keep its API calls, payload mapping, and account-specific rules, including RRSP refunds and TFSA baseline semantics.

**Verify** create, edit, cancel, and validation behavior on both screens. Transfer legs should stay outside the ordinary transaction editor.

[TFSA view](../frontend/src/views/TfsaView.jsx) · [RRSP view](../frontend/src/views/RrspView.jsx) · [Registered-account edit test](../frontend/src/utils/registeredEdit.test.js)
