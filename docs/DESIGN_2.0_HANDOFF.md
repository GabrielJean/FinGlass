# FinGlass Design 2.0 handoff

The v1.40.6 release includes the Chequing dialog fix and frosted surfaces across the workspace. Read [the plan](DESIGN_2.0.md) and [repository guidelines](../AGENTS.md) before editing.

## Completed

Shared typography, spacing, light and dark themes, glass highlights and motion are in place. Previous phases covered the overview, chequing ledger, import review, holdings and credit cards.

The v1.36.0 pass covers the three registered trackers, retirement overview, sign-in, first-login tool selection, settings and FinGlass user administration. The financial services and API contracts are unchanged.

- `frontend/src/components/RegisteredSummary.jsx` separates the year and main measure from the calculation breakdown. TFSA opening room may be inferred. RRSP uses the signed deduction limit, including on the overview. The service’s `cushion_remaining` includes unused room before taxable excess and can be zero. FHSA keeps the uncertainty rules in `fhsaDisplay.js` and surfaces server warnings.
- Registered ledgers and the administrator account list adapt to narrow containers. `FormDialog.jsx` handles dialog naming, keyboard focus, Escape and focus restoration. Keep the linked transfer restrictions and destructive confirmations intact.
- `RetirementSummary.jsx` shows the base plan outcome, horizon and inflation. The first annual shortfall is in today’s dollars. The monthly comparison uses the first projected retirement year’s dollars. The scenario, optimizer and audit tools retain their existing calculations and controls.
- Settings uses the existing feature groups. Sign-in keeps the illustration on wide screens and the mark on phones. Django admin remains unchanged.

## Retirement analysis in v1.37.0

Scenario charts show the selected year’s differences from the base plan. The optimizer keeps search details in a disclosure and localizes the engine’s methodology. The RRSP strategy comparison shows the change from withdrawals as needed and suppresses outdated comparisons after edits. The income and market summaries separate dollar bases and distinguish missing figures from zero. The annual audit keeps the year visible, highlights the year selected on the chart and filters columns without changing the full CSV export. See [the retirement manual](RETIREMENT_ENGINE.md).

The frontend suite passed 82 tests and the Django retirement suite passed 37. Chromium checks used engine-generated example results in both languages and themes at the five planned widths, plus enlarged text. Focused checks covered strategy selection, optimizer details, chart selection and scrolling the audit. These checks used synthetic responses and did not exercise real user accounts.

## Paychecks in v1.38.0

The selected year uses the cheque’s pay date. Net pay comes directly from the imported records. The summary gives the count and date range, with percentages only for positive gross pay. Expand Monthly pay for exact amounts, including adjustments, and months without imports. Expand a cheque number for the source details and deletion. Import review and backup formats are unchanged.

All 84 frontend tests and five Django paycheck import tests passed. Chromium checks used synthetic responses in both languages and themes at the five planned widths and with enlarged text. Keyboard checks covered the disclosures and cancelling and confirming deletion of the last cheque in a year.

## Adjusted cost base in v1.39.0

The securities list and individual ledgers separate remaining ACB from realized gains and losses across all recorded years. The chart follows the balance after each trade. The ledger keeps the API’s trade date and ID order. Trade entry uses the server’s transaction types and labels the share field as a ratio for splits. The calculation service, imports and API contracts are unchanged.

All 85 frontend tests and the 30 tests in Django’s FinGlassComprehensiveTests class passed. Chromium checks used synthetic data in English and French, both themes, all five widths and enlarged text. They covered the list, ledger, expanded charts, Escape and focus restoration, and the split request payload.

## Net worth in v1.40.0

The last Phase 4 screen compares the latest two dated snapshots using the displayed CAD amounts rounded to cents. One snapshot has no comparison. A zero or negative prior balance gets a dollar change only. The chart spaces points by elapsed time and keeps the dates and values in the history below it. Duplicate-date feedback stays inside the form. The API and exports are unchanged.

All 86 frontend tests and 36 Django tests in the comprehensive and cross-app validation suites passed. Chromium checks with synthetic responses covered both languages and themes at the five planned widths, enlarged text and 200% browser zoom. They included long notes, large negative amounts, keyboard dismissal, focus restoration, duplicate-date correction and deletion.

## Next step — usability review

See the [pre-Phase 5 review](DESIGN_2.0_REVIEW.md) for the resolved keyboard finding, browser checks and participant record.

Use section 6 of the plan. Run the task review with someone unfamiliar with the app and synthetic data. Record misinterpretations and wrong turns before considering new filters, shortcuts or personalization. Check that a reader can explain an uncertain FHSA figure and find the affected records. Compare the annual and monthly retirement amounts and ask which year’s dollars each uses.

Use a disposable environment and the same synthetic records for both versions. Read one prompt at a time in the participant’s language. Keep the answer criteria in section 6 out of sight. For the first prompt, hide the overview after five seconds.

| English | Français |
| --- | --- |
| What did the main amount represent? What date did it cover? What was included? | Que représentait le montant principal? À quelle date s’appliquait-il? Que comprenait-il? |
| How would you explain the percentage beside book value? | Comment expliqueriez-vous le pourcentage à côté de la valeur comptable? |
| Find the payment to Sample Cafe, check its details and return to where you started. | Trouvez le paiement à Sample Cafe, vérifiez les détails et revenez à votre point de départ. |
| Review the 24 rows. What can you save now? Show what you would do next. | Examinez les 24 lignes. Que pouvez-vous enregistrer maintenant? Montrez ce que vous feriez ensuite. |
| How much room is available in this FHSA? What would you check? | Quels sont les droits de cotisation disponibles dans ce CELIAPP? Que vérifieriez-vous? |
| On the narrow French screen, enlarge the text. Which account and date are you looking at? Read the amount and show how to open the record. | Sur le petit écran en français, agrandissez le texte. De quel compte et de quelle date s’agit-il? Lisez le montant et montrez comment ouvrir la fiche. |

For each task, record the build, language, viewport, input method, first answer, wrong turns, elapsed time and any help needed. Keep participant identifiers and private data out of the repository. Repeat with keyboard alone and with colour removed.

Earlier Chromium checks with synthetic API responses covered English and Canadian French, light and dark, widths of 320, 390, 768, 1024 and 1440 CSS pixels, and enlarged text at 720 pixels. They included keyboard dismissal and focus restoration on registered and administration forms. Follow up with browser zoom on the earlier screens, assistive technology and actual usability sessions. No human task timings have been recorded.

Node 26 was available in `/tmp/node/bin` during this session. Temporary tools may disappear. Use a disposable database for manual checks.
