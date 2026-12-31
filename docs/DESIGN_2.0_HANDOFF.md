# FinGlass Design 2.0 handoff

Continue on `design/finGlass-2.0`. The last implementation commit is `caa08ec` (v1.35.0). Changes are local. The user is handling GitHub later. Read [the plan](DESIGN_2.0.md) and [repository guidelines](../AGENTS.md) first.

## Completed

Shared typography, spacing, light and dark themes, restrained glass highlights and motion are in place. The overview, chequing ledger, import review, holdings and credit card screens have been redesigned. The latest phase passed 75 frontend tests and 27 Django banking tests. Browser checks covered English and French, mobile and desktop, including keyboard focus restoration.

Keep the visual direction quiet and polished. Use glass on key surfaces and controls, solid backgrounds for financial data, clear labels and subtle motion. Avoid rainbow charts and decorative clutter.

## Resume with registered accounts

Only source inspection has been done for this phase. No tracker changes were made. Work on `TfsaView.jsx`, `RrspView.jsx` and `FhsaView.jsx` under `frontend/src/views/`. Compare the room cards in `OverviewView.jsx` with the summary fields in `core/services/{tfsa,rrsp,fhsa}_service.py` and [the tax shelter guide](TAX_SHELTERS.md).

- Lead with the applicable year and a precise label for each measure. Move supporting figures into a breakdown. Keep estimates, missing setup, excess amounts and reconciliation warnings visible. Avoid using one progress meter for all three measures.
- TFSA needs contribution room, opening balance confirmation, annual limits and the distinction between eligible and pending withdrawals.
- RRSP needs deduction limit and unused contributions kept separate. The current cushion fallback uses `|| 2000`, which can overwrite a real zero. Check missing and unconfigured values.
- FHSA needs separate regular, re-participation and lifetime amounts. Preserve uncertainty handling in `frontend/src/utils/fhsaDisplay.js` and show the server warning when reconciliation is needed.
- Make transaction history easy to scan on phones. Keep account creation, editing, linked transfer safeguards and reset confirmations intact. Separate reset from everyday actions.
- Check existing `registeredEdit` and `fhsa*` tests. Add bilingual regressions for zero, missing data and warnings. Verify both themes and narrow layouts with synthetic data. Follow AGENTS.md for versioning, rebuilding tracked bundles and auditing before committing.

The previous session used Node 26 in `/tmp/node/bin` and a disposable Django preview in `/tmp/fg-design`. Check availability before reuse. Temporary tools may disappear between sessions.
