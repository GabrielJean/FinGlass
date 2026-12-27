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
    "username": "gabriel",
    "email": "",
    "is_staff": true,
    "is_superuser": true
  }
  ```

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

### `GET /api/ledger`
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
Returns spending, rewards, monthly totals, and category and merchant breakdowns. By default, the response also includes up to 80 recent purchases. Pass `include_recent=false` to omit the `recent` field.

### `GET /api/credit-card/transactions`
List credit card transactions with support for category filters, hide/unhide flags, and exclusion from burn rate calculations.

Both banking transaction lists accept `before_date` and `before_id` together. Pass the final row's `transaction_date` and `id` with the same filters and limit to fetch older rows. Responses remain arrays ordered by transaction date and ID, newest first.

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

---

## 6. Quebec Statutory Retirement & Estate Engine (`/api/retirement`)

### `GET /api/retirement/plan`
Loads the authenticated user's saved retirement plan parameters.

### `POST /api/retirement/plan`
Saves or updates retirement plan parameters.

### `POST /api/retirement/simulate`
Executes the full multi-year deterministic simulation and Monte Carlo sequence of returns stress test.
- **Body:** Complete `HouseholdProfile`, `AssetAllocation`, `MacroAssumptions`, `StrategyConfig`.
- **Response:**
  ```json
  {
    "executive_scorecard": {
      "solvency_status": "SOLVENT",
      "portfolio_depletion_age": null,
      "avg_monthly_after_tax_income": 6158.30,
      "lifetime_tax_and_clawback_paid": 348145.53,
      "net_terminal_estate": 1945992.70,
      "total_terminal_taxes": 2380.12
    },
    "strategy_comparison": {
      "lifetime_tax_savings": 15956.94,
      "estate_preservation_delta": 42100.00,
      "oas_clawback_avoided": 8200.00
    },
    "audit_rows": [ ... ],
    "monte_carlo": {
      "probability_of_success": 96.4,
      "median_terminal_wealth": 1980000.0,
      "percentile_trajectories": { "p10": [ ... ], "p50": [ ... ], "p90": [ ... ] }
    }
  }
  ```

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

