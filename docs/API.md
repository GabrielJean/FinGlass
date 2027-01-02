# FinGlass REST API Reference

All API endpoints return JSON responses. Protected endpoints return HTTP `401 Unauthorized` if no active session exists.

---

## 1. Authentication & System (`/api/auth`)

### `GET /api/auth/check-setup`
Checks whether the application has any registered superusers.
- **Response:**
  ```json
  { "needs_setup": false }
  ```

### `POST /api/auth/setup-superuser`
Initial setup endpoint to register the first superuser (disabled once users exist).
- **Body:** `{ "username": "admin", "password": "...", "confirm_password": "..." }`
- **Response:** `{ "ok": true, "user": { "id": 1, "username": "admin", "is_superuser": true } }`

### `POST /api/auth/login`
Authenticates a user and starts a session.
- **Body:** `{ "username": "user", "password": "..." }`
- **Response:** `{ "ok": true, "user": { "id": 1, "username": "user", "is_superuser": true } }`

### `POST /api/auth/logout`
Terminates the active session and clears session cookies.
- **Response:** `{ "ok": true }`

### `GET /api/auth/me`
Returns the currently authenticated user profile.
- **Response:**
  ```json
  {
    "id": 1,
    "username": "sample_user",
    "is_superuser": false,
    "needs_feature_setup": true
  }
  ```

### `GET /api/settings/features` and `PUT /api/settings/features`
The GET response contains the signed-in user’s `features` map. PUT accepts a `features` map and returns the saved preferences. First-login setup also sends `complete_onboarding: true` to save its selections and mark the dialog complete in one operation. Repeating a completion request after setup returns the current preferences.

### `GET`, `PUT` and `DELETE /api/settings/tips`
GET returns `{ "dismissed": [...] }` for the signed-in user. PUT accepts `{ "tip": "overview" }`, records that dismissal, and returns the updated list. DELETE clears that user’s dismissals and returns `{ "dismissed": [] }`.

---

## 2. Capital Gains & ACB Transactions (`/api/transactions`)

### `GET /api/transactions`
List transactions for the authenticated user.
- **Query Params:** `security` (optional filter, uppercase).
- **Response:**
  ```json
  [
    {
      "id": 101,
      "security": "VFV.TO",
      "trade_date": "2024-01-15",
      "transaction_type": "BUY",
      "shares": 50.0,
      "amount": 5500.0,
      "commission": 9.99
    }
  ]
  ```

Manual transaction creation and the TFSA, RRSP and FHSA contribution and transfer creation endpoints return HTTP 409 with `code` set to `duplicate_transaction` when a saved transaction matches. No row is written. After the user confirms a separate occurrence, retry the same request with the JSON boolean `"allow_duplicate": true`. This flag leaves all other validation in place.

### `POST /api/transactions`
Create a manual investment transaction.
- **Body:**
  ```json
  {
    "security": "XEQT.TO",
    "trade_date": "2024-03-01",
    "transaction_type": "BUY",
    "shares": 100,
    "amount": 3100.0,
    "commission": 0.0
  }
  ```

### `PUT /api/transactions/<id>`
Update an existing transaction.

### `DELETE /api/transactions/<id>`
Delete a single transaction.

### `POST /api/transactions/delete-many`
Bulk delete transactions by ID list: `{ "ids": [101, 102] }`.

### `DELETE /api/ledger`
Pass the required `security` query parameter and the quoted `snapshot` from the ledger review in the `If-Match` header. This permanently deletes all investment transactions for that security and signed-in user. A missing or stale snapshot returns HTTP 412 without deleting any trades.

### `GET /api/ledger`
Add `snapshot=1` to receive an object with `rows` and `snapshot` for deletion review. The default response is described below.

Returns the Adjusted Cost Base (ACB) ledger as an array in transaction order. Pass the required `security` query parameter. The `amount_per_share` field is null for entries without a trade price.

```json
[
  {
    "id": 101,
    "security": "TEST.TO",
    "trade_date": "2024-01-15",
    "transaction_type": "Buy",
    "shares": 10.0,
    "amount": 125.0,
    "amount_per_share": 12.5,
    "commission": 1.0,
    "share_balance": 10.0,
    "acb": 126.0,
    "acb_per_share": 12.6,
    "capital_gain": 0.0,
    "memo": "",
    "source": "manual"
  }
]
```

---

## 3. Holdings & Market Quotes (`/api/holdings`)

### `GET /api/holdings`
Retrieve current investment portfolio holdings positions.

### `POST /api/holdings`
Upsert a holding snapshot record.

### `GET /api/accounts/dashboard`
Aggregates holdings across accounts, asset classifications, and institutions. CAD totals and allocations exclude positions with a recorded foreign market value. The summary and each account report the number excluded in `positions_without_cad_value`. Legacy rows with a blank market value currency count as CAD.

`portfolio_history` contains up to 18 recorded snapshot dates with CAD holdings, ordered from oldest to newest. Each point has an `as_of` date and a `market_value` total in Canadian dollars.

### `POST /api/accounts/cash`
Set or update synthetic cash account balances (`__CASH__`).

### `GET /api/market-data/quote?symbol=VFV.TO`
Fetch live market quotes with automatic Canadian `.TO` symbol resolution.
- **Response:**
  ```json
  {
    "symbol": "VFV.TO",
    "price": 142.50,
    "currency": "CAD",
    "as_of": "2026-10-29T21:00:00Z"
  }
  ```

### `POST /api/holdings/refresh-market-values`
Refreshes quoted positions in the latest holdings snapshot or the snapshot selected by `as_of`. The original quote price and currency are stored alongside the CAD market value and gain or loss. Non-CAD quotes use the latest published [Bank of Canada daily exchange rates](https://www.bankofcanada.ca/rates/exchange/daily-exchange-rates/).

Positions with an unavailable quote or conversion keep their saved values. The response includes `rows_updated`, `rows_skipped`, `fx_as_of` when rates were obtained, and per-symbol errors.

---

## 4. Banking & Cash Flow (`/api/chequing` & `/api/credit-card`)

### `GET /api/chequing/dashboard`
Returns cash inflows and outflows, monthly cash flow, categories, and cash flow insights.
The summary includes `listed_transactions`, the count of matching transaction rows before the list limit. Zero-amount rows count toward that field only with `include_zero=true`.

### `GET /api/chequing/transactions`
Search and filter chequing transactions by account, category, date range, or search string.

### `GET /api/credit-card/dashboard`
Returns spending, rewards, monthly totals, and category and merchant breakdowns. By default, the response also includes up to 80 recent purchases. Pass `include_recent=false` to omit the `recent` field. With `include_payments=1`, `summary.listed_transactions` counts all matching entries, including payments, refunds and zero amounts. Spending, rewards and `summary.transactions` still cover positive charges only.

### `GET /api/credit-card/transactions`
List credit card charges with category, card, merchant, date and visibility filters. Pass `include_payments=1` to include nonpositive entries as well.

Both banking lists accept `sort` values `date`, `amount`, `description` (merchant for cards), `category`, or `account`. Prefix with `-` for descending order. The default is `-date`. Ties use the transaction ID in the same direction. To fetch the next page, pass the final row's `transaction_date` and `id` as `before_date` and `before_id` with the same sort and filters.

### `POST /api/chequing/transactions/recategorize` and `POST /api/credit-card/transactions/recategorize`

Send `ids` or `transaction_ids` with a non-empty selection and the target `category` for chequing or `merchant_category` for credit cards. The response includes the saved category and the number of matching rows updated in the signed-in user's ledger. An empty request or empty JSON object runs automatic recategorization across that ledger. Invalid selections return HTTP 400.

---

## 5. CRA Tax Shelters (`/api/tfsa`, `/api/rrsp`, `/api/fhsa`)

### `GET /api/tfsa/summary`
Returns calculated TFSA room, cumulative contributions, withdrawals, and the year-by-year room schedule. When `opening_balance_confirmed` is false, the room and excess amounts are estimates until the user sets their January 1 opening room.

### `GET /api/rrsp/summary`
Returns CRA deduction limit, unused contributions, earned income generation, and tax-refund projections.

### `GET /api/fhsa/summary`
Returns First Home Savings Account lifetime limit ($40,000 ceiling), annual limit ($8,000/year), and unused carry-forward room.

### `POST /api/import/wealthsimple-registered`
Upload one Wealthsimple Custom activity statement CSV in the multipart `file` field. The endpoint handles any combination of TFSA, RRSP and FHSA accounts. Send `preview_only=true` for a read-only review. The response includes `rows`, `import_mode=append`, duplicate flags and counts for omitted activity. To confirm, send the same file with `overwrite_mode=append`. Confirmation adds eligible cash deposits and withdrawals to the existing ledger.

The individual `POST /api/{tfsa,rrsp,fhsa}/import-csv` endpoints also accept this statement and limit processing to the selected account type. They continue to support legacy FinGlass-format CSVs with `overwrite_mode=replace_all` and `overwrite_confirm=REPLACE`.

---

## 6. Quebec Statutory Retirement & Estate Engine (`/api/retirement`)

### `GET /api/retirement/plan`
Loads the authenticated user's saved retirement plan parameters.

### `PUT /api/retirement/plan`
Saves or updates retirement plan parameters.

### `GET /api/retirement/live-data`

Returns `suggestions`, `housing`, and `notes` for the authenticated user. Each suggestion includes a dot-separated plan `path`, numeric CAD `value`, `source`, `as_of` date, and explanatory `detail`. Request a fresh review after source records change. The request leaves the saved plan intact.

### `PUT /api/retirement/housing`

Replaces the user's housing record with an `as_of` date and any of `primary_residence_value`, `mortgage_balance`, and `secondary_property_value` in CAD. A null amount omits that field. Submit all three amounts as null to delete the record. The endpoint returns the resulting `housing` record for review.

### `POST /api/retirement/simulate`
Accepts the saved plan shape in `plan_data`, with optional `include_comparison` and `include_monte_carlo` booleans (both default to true). The response includes `scorecard`, `comparison`, `cash_flow_series`, `audit_table`, `projection_details`, and `monte_carlo`.

- `scorecard.plan_success` indicates whether the deterministic projection funds every year’s spending within $1 in today’s dollars. `shortfall_age` and `shortfall` describe missed spending. `first_depletion_year` and `first_depletion_age` show the first year-end with a zero liquid balance.
- `projection_details` is keyed by the `year` field and provides household assets and mortgage liabilities, account balances and withdrawals, and gross estate, terminal taxes and after-tax inheritance at each projected year-end. Monetary fields are nominal dollars, and `effective_tax_rate` is a ratio or null when there is no reportable income.
- `monte_carlo.probability_of_success` is the percentage of trials funding every year’s permitted spending within that same tolerance. `successful_trials`, `total_trials`, and `depleted_trials` give the counts. `percentiles` and `percentiles_real` are indexed by `years` and keyed by `10th`, `50th`, and `90th`.
- A `shortfall` is null or has `first_year`, `first_age`, `first_amount` (today’s dollars), `years_affected`, and `first_episode_years`. The randomized summary gives medians among paths with a shortfall. `historical_replays` contains each replay’s source, name, years replayed, success, shortfall, first depletion and nominal ending liquid balance.

See the [retirement engine manual](RETIREMENT_ENGINE.md#5-monte-carlo-sequence-of-returns-simulator-module-9) for assumptions and replay data.

### `POST /api/retirement/optimize`
Evaluates an unsaved `plan_data` draft. Set `goal` to `retirement_age`, `spending`, `savings`, `benefits`, or `withdrawals`, and `target` to 80, 90, 95, or 99. For benefits, `benefit_objective` selects `success` (default), `estate`, or `taxes`.

Returns `baseline` and `result` metrics, the result’s scenario `changes`, search assumptions and range, screen and confirmation counts, `meets_target`, and `gap_percentage_points`. Success rates are percentages and taxes and estate values use today’s dollars. The endpoint does not save or apply a plan. [Optimizer guide](RETIREMENT_ENGINE.md#retirement-optimizer)

### `POST /api/retirement/export-csv`
Generates a downloadable, CPA-ready year-by-year audit CSV containing over 40 statutory accounting columns.

---

## 7. Data Import & Backup (`/api/import`)

### `POST /api/import/review`
Uploads a CSV or PDF file and creates a staged review batch.

### `GET /api/import/review/<batch_id>`
Inspects staged rows and validation warnings before committing to the live database.

### `PUT /api/import/review/<batch_id>/rows/<row_id>` and `DELETE /api/import/review/<batch_id>/rows/<row_id>`
Updates or removes a trade in a staged review. For an existing row in a closed review, both return HTTP `409 Conflict`.

### `POST /api/import/review/<batch_id>/commit`
Writes the staged trades into the ACB ledger and makes the review read-only. A retry of a successful commit returns `already_committed: true` and inserts zero trades.

### `GET /api/export/all`
Downloads a ZIP of CSV files for the signed-in user’s portfolio, including paychecks, retirement plan, and TFSA and RRSP room settings.

### `POST /api/import/full-backup`
Accepts the exported ZIP as a multipart `file` upload. By default, the restore merges data into the signed-in account and may update matching records.

### `GET /api/auth/admin/database` and `POST /api/auth/admin/database`
Superusers can download a full SQLite snapshot with GET or restore one with POST. A restore replaces the installation’s active database.


## 8. Net worth snapshots (`/api/net-worth`)

`GET /api/net-worth` returns the signed-in user's snapshots in date order. Use `POST /api/net-worth` to record a snapshot with an `entry_date`, an optional `note`, and either a CAD `amount` or a `breakdown`.

```json
{
  "entry_date": "2026-01-01",
  "breakdown": [
    {"kind": "asset", "name": "Sample vehicle", "amount": "8000.00"},
    {"kind": "debt", "name": "Sample loan", "amount": "2500.00"}
  ]
}
```

A nonempty breakdown determines the total, even if the request also supplies an amount. The example records CAD 5,500.00. Each value is non-negative with up to two decimal places. Names must be distinct within each kind, ignoring case. Reusing the same kind and name on later dates tracks that item over time.

Use `PATCH /api/net-worth/<id>` with a `breakdown` list to replace the items and recalculate the total. An empty list removes the items and keeps the last total. `PUT` updates the snapshot and preserves existing items when the list is omitted. `DELETE` removes the snapshot. CSV exports and portfolio backups include the list as JSON in the optional `Breakdown` column.
