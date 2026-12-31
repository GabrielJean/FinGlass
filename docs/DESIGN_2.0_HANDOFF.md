# FinGlass Design 2.0 handoff

Continue on `design/finGlass-2.0` at v1.36.0. Keep changes local. The user is handling GitHub later. Read [the plan](DESIGN_2.0.md) and [repository guidelines](../AGENTS.md) before editing.

## Completed

Shared typography, spacing, light and dark themes, glass highlights and motion are in place. Previous phases covered the overview, chequing ledger, import review, holdings and credit cards.

The v1.36.0 pass covers the three registered trackers, retirement overview, sign-in, first-login tool selection, settings and FinGlass user administration. The financial services and API contracts are unchanged.

- `frontend/src/components/RegisteredSummary.jsx` separates the year and main measure from the calculation breakdown. TFSA opening room may be inferred. RRSP uses the signed deduction limit, including on the overview. The service’s `cushion_remaining` includes unused room before taxable excess and can be zero. FHSA keeps the uncertainty rules in `fhsaDisplay.js` and surfaces server warnings.
- Registered ledgers and the administrator account list adapt to narrow containers. `FormDialog.jsx` handles dialog naming, keyboard focus, Escape and focus restoration. Keep the linked transfer restrictions and destructive confirmations intact.
- `RetirementSummary.jsx` shows the base plan outcome, horizon and inflation. The first annual shortfall is in today’s dollars. The monthly comparison uses the first projected retirement year’s dollars. The scenario, optimizer and audit tools retain their existing calculations and controls.
- Settings uses the existing feature groups. Sign-in keeps the illustration on wide screens and the mark on phones. Django admin remains unchanged.

## Resume with evaluation

Use section 6 of the plan. Run the task review with someone unfamiliar with the app and synthetic data. Record misinterpretations and wrong turns before considering new filters, shortcuts or personalization. Check that a reader can explain an uncertain FHSA figure and find the affected records. Compare the annual and monthly retirement amounts and ask which year’s dollars each uses.

Chromium checks with synthetic API responses covered English and Canadian French, light and dark, widths of 320, 390, 768, 1024 and 1440 CSS pixels, and enlarged text at 720 pixels. They included keyboard dismissal and focus restoration on registered and administration forms. Follow up with browser zoom, assistive technology and actual usability sessions. No human task timings have been recorded.

Review the remaining detailed planning screens, paychecks, ACB and net worth against the plan before expanding their designs. Keep glass on key surfaces and controls, solid backgrounds for financial data and warnings close to the amounts they qualify.

Node 26 was available in `/tmp/node/bin` during this session. Temporary tools may disappear. Use a disposable database for manual checks.
