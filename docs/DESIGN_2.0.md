# FinGlass 2.0 design plan

**Design goal** — Make personal finances easy to read, compare and verify. The overview should feel as carefully composed as a financial report. The ledger should feel as efficient as a good spreadsheet. They should clearly belong to the same product.

This is a design brief based on 1.31.10. It sets priorities for future work. It does not change the application or its financial calculations.

## 1. What earns a place on screen

FinGlass should feel calm at rest and fluid in use. Take the visual cue from its own mark and sign-in illustration. The overlapping blue and mint panes, soft highlights and clean edges can connect the first screen to the everyday workspace. The strongest expression belongs on sign-in. On a busy ledger, a trace of the same material in the toolbar is enough.

Ask **what should the eye notice first, and what should happen when the user acts?** Give each screen a clear starting point. Let typography carry the information, glass separate layers and motion connect an action to its result. A moment of visual delight is worth keeping when the task remains just as clear.

| Decision | Direction for 2.0 |
| --- | --- |
| Keep | The FinGlass mark, light and dark themes, grouped desktop navigation, mobile drawer, bilingual interface and choice of enabled tools. |
| Simplify | Replace grids of equally prominent cards with a leading summary, aligned supporting values and plain sections. Use a divider or spacing wherever that is enough. |
| Bring forward | Sculpted glass on sign-in, a soft wash of light on the portfolio summary, translucent floating controls and smooth transitions between related states. |
| Avoid | Rainbow legends, glowing outlines, stacks of translucent cards, repeated metric icons, animated balances, idle effects and shadows on every surface. |
| Defer pending evidence of a problem | A second mobile navigation system, command palette, universal Add menu, dashboard rearrangement, density settings and personalized insights. |

A warning about an incomplete total earns its space. A decorative trend line, a badge saying everything is normal or a heading that repeats the page title does not. A useful exception can be visually quiet and still remain in view.

## 2. Establish a visual language

### Typography and numbers

Use one sans-serif family across navigation, forms, charts and tables. Start with the existing Manrope and compare it with Inter using identical screens. Decide by inspecting numerals, currency signs, French accents, long labels and dense tables at actual size. Use one family in the final interface. Serve the chosen font locally with its licence and a reliable system fallback.

| Role | Starting size / line height | Weight | Use |
| --- | --- | --- | --- |
| Primary amount | 36–48 / 40–54 px | 600 | One focal amount on a summary page |
| Page title | 26–32 / 32–40 px | 600 | Name the task or subject |
| Section title | 18–20 / 24–28 px | 600 | Separate meaningful groups |
| Body and controls | 16 / 24 px | 400–500 | Instructions, forms, primary labels |
| Ledger and supporting text | 14 / 20 px | 400–500 | Dense rows, dates, sources and qualifications |

Use relative units in production. A long amount can take the full row before its type gets smaller. Never truncate a monetary value or leave its minus sign, currency or decimal fraction on another line.

- Use tabular numerals, consistent precision within a column and right-aligned amounts. Align comparison values to a common baseline. Reserve monospace for codes and identifiers.
- Show the currency in the heading for a single-currency table. Identify the currency beside each amount when currencies differ. Keep percentage changes and percentage-point differences distinct.
- Prefer sentence case and short labels. Drop small uppercase headings that duplicate information, such as a banking category immediately above a chequing title.
- Show the source date beside the figure. Keep it readable when muted. Reserve bold emphasis within a paragraph for the part that changes a decision.

### Colour, space and depth

Use one interactive accent over neutral surfaces. Echo the mark’s mint in subtle reflections. Keep it distinct from the colours used for financial status. Reserve positive, negative and warning colours for information with a clear meaning. An expense can be routine, a withdrawal can be intentional and a rising debt balance can be undesirable. Use signs, words and position to carry meaning even in grayscale.

| Role | Light starting point | Dark starting point |
| --- | --- | --- |
| Canvas | `#F6F7F9` | `#101419` |
| Surface | `#FFFFFF` | `#191F26` |
| Main text | `#18212B` | `#F1F4F7` |
| Supporting text | `#526171` | `#AFBBC8` |
| Interactive blue | `#006897` | `#80CFFF` |

For the solid colours above, the lowest calculated contrast across main text, supporting text and interactive blue against both backgrounds is 5.72:1 in light mode and 8.51:1 in dark mode. Use white text on a filled light-theme blue button and dark canvas text on a filled dark-theme blue button. Verify actual rendered states separately, including charts, selection, hover, disabled controls and keyboard focus.

- Use a 4 px spacing base. Start with 4–8 px between a label and its value, 12–16 px within groups, 24–32 px between sections and 16 px phone gutters. Let proximity show relationships.
- Align page titles, section headings, filters and the first table column to the same left edge. Align the amount column with the summary total where practical.
- Use a solid reading surface for figures and controls that require precision. Group related content with spacing first. Start with 8 px control corners and 12 px panels. Use a soft shadow where a layer floats above another.
- Keep the existing Lucide icons where they help recognition. Give unfamiliar actions visible text. Use one clear selection treatment in navigation. Avoid combining a coloured icon, rail, badge and heavy background for the same state.

### A glass treatment specific to FinGlass

Use the curve of the existing glass illustration as a recurring detail. A pale edge catches light at the top, a cooler tint gathers at the far corner and the area beneath text stays even. In light mode, aim for a porcelain surface with a clear blue edge. In dark mode, use a deep, lightly tinted surface with a fine highlight. Test both independently.

| Location | Visual treatment | What stays clear |
| --- | --- | --- |
| Sign-in | Let the existing sculpted glass illustration carry the strongest colour and depth. Echo its edge light along the form panel. | Keep fields opaque and the submit action prominent. On phones, retain the mark and a slim highlight when the illustration no longer fits. |
| Portfolio overview | Let a shallow arc of blue-to-mint light enter the far edge of the summary. Use a static gradient over a solid base so the design works without background blur. | Keep the value, date and coverage on an even field. The arc stays outside chart axes and never resembles a performance curve. |
| Mobile toolbar | As content scrolls beneath it, let the toolbar pick up a faint tint and a fine bottom edge. Start with a surface around 90% opaque and a modest blur. | Scrolling text should disappear beneath the toolbar. Its controls should stay legible over the busiest table or chart. |
| Popovers and drawers | Give the floating frame a fine highlight and a soft, short shadow. Let the underlying page remain recognizable through the surrounding dimmed area. | Use solid interiors for long menus, transaction details, forms and confirmations. |
| Ledgers and import review | Carry the same proportions and edge shapes into solid panels. Use the selected row and focus ring to show where the user is working. | Keep columns, exception text, sticky table headers and financial values free of blur. |

Build the opaque appearance first. Add translucency to small, bounded surfaces where supported. Avoid stacking blur layers or animating the blur radius. Fall back to solid colours for reduced transparency, forced colours or unsupported effects. Verify text and icons over real scrolling backgrounds. The solid palette calculations above cover only flat colours.

### Motion that makes the interface feel connected

Start with these timing ranges, then tune them on a phone and with a mouse and keyboard. A control should acknowledge input immediately. The next action should work even while a transition is finishing.

| Interaction | Proposed movement | Starting duration |
| --- | --- | --- |
| Press a button or select a tool | Change the surface tint and ease the checkmark into place. Keep the label and adjacent items stationary. | 100–150 ms |
| Change a chart period | Slide the selection indicator to the chosen range. Once the new series is ready, replace the dated values together. | 160–200 ms |
| Open a menu | Fade in from the trigger with a few pixels of travel. Keep keyboard focus visible from the first frame. | 140–180 ms |
| Inspect a transaction | Bring the details panel in from the side on desktop or the lower edge on a phone. Close it toward the same edge and return focus to the row. | 220–280 ms in, 160–200 ms out |
| Save an edit | Let the action settle into a brief saved state in the same space without moving nearby controls. | 120–180 ms |

Use a gentle ease-out for entrances and a shorter exit. Reverse an interrupted transition from its current position. Prefer opacity and transforms so surrounding content stays stable. Avoid bounce, staggered card entrances, continuously moving reflections and numerical count-ups. Never interpolate financial values or morph one data series into another. Under reduced motion, remove travel and keep the final selection, focus and feedback immediately apparent.

**Review one complete interaction.** On a phone, scroll the ledger under the toolbar, open the Sample Cafe payment, then close it halfway through the entrance. The toolbar should retain contrast as rows pass beneath it. The panel should reverse cleanly, returning to the same payment without a scroll jump. Repeat with reduced motion and an opaque toolbar. The user should end up in exactly the same place.

## 3. Design the overview around one question

**What is included in the value I see?** Within five seconds, a returning user should be able to name the figure, its date and any material limitation. The next glance should reveal the most useful comparison.

### Example reading order

The following sample uses invented values. It describes information placement, not a finished visual design.

| Order | Example content | Reason for placement |
| --- | --- | --- |
| 1. Context | Portfolio · Holdings snapshot dated June 30, 2026 | Establish scope and time before interpreting the number. |
| 2. Primary value | **Portfolio value in CAD · $125,000.00** | Give the amount the strongest visual weight. Keep net worth separate. |
| 3. Coverage, only when needed | Excludes one position without a CAD value. **Review position** | Put the limitation and a way to investigate directly beneath the amount. In this state, label the value “Portfolio subtotal in CAD.” |
| 4. Comparison | Book value $100,000.00 · Unrealized gain +$25,000.00 (+25.00%) | Make the comparison basis explicit. Only compare the same set of valued positions. |
| 5. Supporting detail | Holdings by account, followed by registered-account information for enabled tools | Let the user verify what makes up the total and then move to another task. |

**Desktop.** Put the primary amount and its context on the left. Align book value and unrealized gain on the right in the same section. Keep quote refresh near its status as a secondary action. Use a full-width account breakdown below. Position count belongs with holdings.

**Phone.** Read down the same sequence. Put the date and coverage directly beside or below the figure, followed by two compact comparison rows. Move secondary actions below the figures when space is tight. Keep the amount, scope and limitation together at large text sizes, even if less fits on the first screen.

**When holdings are disabled.** Lead with the most relevant enabled task or a direct route to it. A user tracking chequing alone should not encounter an empty portfolio. If no tools are enabled, offer one clear way to choose them. A new user with tools enabled but no records should see an appropriate starting action.

### Fix ambiguous financial language before restyling it

In `frontend/src/views/OverviewView.jsx`, the percentage next to “Unrealized Return” currently divides unrealized gain or loss by book value and calls it “lifetime gain/loss.” A reader could mistake this for historical portfolio performance. Use the comparison basis in the label. If the denominator is missing or unsuitable, omit the percentage and explain why. A zero percentage represents a measured result.

| English candidate | Canadian French candidate |
| --- | --- |
| Portfolio subtotal in CAD | Sous-total du portefeuille en dollars canadiens |
| Unrealized gain relative to book value | Gain non réalisé par rapport à la valeur comptable |
| Unrealized loss relative to book value | Perte non réalisée par rapport à la valeur comptable |
| One position is excluded because its CAD value is unavailable. | Une position est exclue parce que sa valeur en dollars canadiens est inconnue. |
| Review position | Vérifier la position |

Use neutral wording for a zero result. Treat these as copy for review. Verify the underlying data and terminology before shipping. Distinguish the holdings snapshot date, quote refresh time and time the user opened the page. If the source provides only a snapshot date, show only that date.

## 4. Make each screen serve its task

| Screen | Lead with | Keep close | Move into details |
| --- | --- | --- | --- |
| Sign-in | Sign-in form and clear field labels | Language, theme, recovery or setup actions where available | Long product descriptions. Omit decorative artwork when it pushes the form down. |
| First login | A short choice of tools with a clear selected state | What each tool does, how to continue and where to change it later | File requirements and setup instructions |
| Holdings | Account scope, valuation date and included value | Missing quotes, currency and positions | Quote metadata and individual transaction history |
| Chequing and credit cards | Account, period and matching transactions | Search, active filters and amounts | Full merchant descriptions and less-used actions |
| Registered accounts | Account type, applicable year and precisely named amount | Estimate status, incomplete history and opening figures | Calculation breakdown and source records |
| Retirement | Scenario, time horizon and whether values use current or future dollars | Assumptions that materially affect the comparison | Advanced inputs, methodology and audit detail |
| Import review | What will be saved, skipped or requires attention | Affected rows, reasons and the consequence of confirmation | Raw fields that do not affect the decision |
| Settings | Groups named for the task, with current values | Saved state and inline errors | Rare operations. Separate destructive actions from routine changes. |

### Ledger example

A user needs to find a payment, inspect it and return to the same place. Keep the active account and date range visible. Show the matching count next to the results. Keep frequently used filters visible and summarize others only while they affect the list.

| Date | Description | Category | Amount (CAD) |
| --- | --- | --- | ---:|
| Jun 30, 2026 | Sample Cafe | Dining | −$14.25 |
| Jun 29, 2026 | City Parking Meter | Transportation | −$6.00 |
| Jun 28, 2026 | Sample refund | Refund | +$14.25 |

Use a quiet header, aligned figures and subtle row separators. On a phone, keep the description and amount on the first line, with date and category below. Let long descriptions wrap before shrinking the amount. Opening and closing details should preserve filters, sort order, scroll position and keyboard focus. Keep a horizontally scrollable table when side-by-side comparison is essential.

### Charts should answer a stated question

| Question | Preferred presentation | Guardrail |
| --- | --- | --- |
| What is the recorded value over time? | A single line with dated observations | Show missing periods. With one observation, show the dated value. Never invent a trend. |
| Which holdings account for most of the total? | Ranked horizontal bars with direct labels and amounts | Use one hue and a common zero baseline. Provide the full list and explain exclusions. |
| How do two scenarios differ? | Two aligned series or adjacent columns with the difference stated in text | Keep the same axis, units, years and purchasing-power basis. Distinguish series with line styles as well as colour. |
| What is the exact amount on a date? | A table or direct value | Access to the answer must work without hover. |

Use an accent for the selected series and neutrals for context. When a chart needs a rainbow legend to be readable, split the comparison, sort it or use a table. Offer date ranges only when the data supports the comparison. Balance changes can include deposits and withdrawals. Label performance only when the calculation supports it.

## 5. Design for imperfect information

| State | What the user should see |
| --- | --- |
| Confirmed zero | A formatted zero, with the same unit and precision as other values. |
| No records | The reason the section is empty and one relevant way to start. |
| Loading | Stable section dimensions and a short status when needed. Avoid placeholder zeroes. |
| Refresh failed | The last known value with its original date, a visible failure message and a retry action. Never carry it into another account or period. |
| Partial valuation | A clearly named subtotal, the excluded count and a route to the affected records. If nothing can be valued, show unavailable. |
| Estimate | The estimate label beside the number and the assumption that makes it uncertain. |
| Unavailable calculation | A short reason and the next useful check. No empty progress bar implying zero usage. |
| Save failed | Keep edits intact and direct attention to the field or action that needs correction. |
| Saved | Show the new state in place. Use an additional confirmation only if the outcome would otherwise be unclear. |

Keep TFSA contribution room, RRSP deduction limits and FHSA participation room distinct. Show the relevant year and the exact measure supplied by each service. Avoid a shared progress meter when the denominators mean different things. Follow the [registered-account guide](TAX_SHELTERS.md) and preserve any reconciliation warnings.

### Import review example

Retain the [review-before-commit flow](IMPORT_GUIDE.md). In a synthetic 24-row import with one conflict, the most important information is why saving is blocked. A single summary and a direct route to the conflict can replace several competing status panels.

| English candidate | Canadian French candidate |
| --- | --- |
| Resolve one conflict before importing. | Réglez un conflit avant d’importer les données. |
| 24 rows · 21 ready · 2 duplicates · 1 conflict | 24 lignes · 21 prêtes · 2 doublons · 1 conflit |
| Show conflict | Afficher le conflit |

Keep the summary visible when filtering. Show the reason beside the affected row. The current preview blocks confirmation while a conflict remains, even if the filter hides that row. After any change, refresh the counts and explain the result of the proposed import. For replacement imports, keep the scope of replacement, potential removals and explicit acknowledgment immediately above confirmation.

## 6. Review the design before expanding it

Start with **the overview, the chequing ledger and an import review with exceptions**. These test three different skills — understanding a total, scanning a dense list and making a consequential decision. They expose weaknesses that a polished sign-in screen alone would miss.

### Compare against the current app

Capture the current and proposed screens with the same synthetic data, viewport, language and theme. Change one major variable at a time. Ask someone unfamiliar with the design to perform the following tasks without coaching. Record the first answer, wrong turns, completion time and any point where the person had to guess.

| Task | Evidence that the design works |
| --- | --- |
| Look at a partial portfolio for five seconds, then describe it. | The person identifies the measured amount, date and exclusion. A wrong interpretation of the subtotal blocks approval. |
| Explain the percentage beside book value. | The person identifies unrealized gain or loss and the comparison basis without confusing it with a time-period return. |
| Find the Sample Cafe debit, inspect it and return. | The person distinguishes debit from refund and returns to the same filtered row. |
| Review the 24-row import. | The person identifies the two duplicates, finds the conflict and understands that none of the 21 ready rows can be imported while it remains. |
| Inspect a registered account with missing history. | The person can explain why a figure is uncertain and where to investigate. |
| Switch to a narrow French layout and increase text size. | The person can still read full amounts, reach actions and identify the current account and date. |

The five-second check is a proposed test, not a measured result. Prioritize correct interpretation over speed. When task results are equal, compare which version feels more coherent, comfortable and distinctly FinGlass. Keep the richer treatment if it adds polish without slowing interaction or weakening legibility. Recheck the same tasks with colour removed and with keyboard navigation alone.

### Delivery sequence

1. **Inventory and baseline.** Capture the three reference flows and record contradictory labels, duplicate actions and missing states. Verify the meaning and availability of each displayed field with the relevant service.
2. **Shared foundations.** Define type, spacing, colour, focus, number formatting, surface and motion rules in `frontend/src/style.css`. Align chart defaults in `frontend/src/components/charts/chartSetup.js`. Test a dense table alongside the headline amount before selecting the typeface.
3. **Reference screens.** Review the three flows with realistic edge cases. Compare a still of each screen with the same flow in motion. Use the sign-in illustration as a reference for the glass treatment. Resolve misleading labels and lost context before extending the design.
4. **Rollout.** Apply proven patterns to account trackers, planning, sign-in, onboarding, settings and administration. Keep existing navigation unless task testing reveals a problem.
5. **Evaluate follow-up features.** Revisit saved filters, shortcuts or personalization only when a repeated task would clearly improve. Treat screen-sharing privacy as a separate design review covering charts, tooltips, accessible text and exports.

### Acceptance checklist for each implementation

- [ ] Check English and Canadian French in light and dark themes. Format amounts, dates and percentages in the active locale. Preserve user-entered text.
- [ ] Inspect 320, 390, 768, 1024 and 1440 CSS pixels and 200% zoom. Test long French labels, large negative amounts, missing data and a single enabled tool. Keep page-level horizontal scrolling out of the flow.
- [ ] Check visible focus, logical tab order, Escape, focus restoration, screen-reader names, touch targets and reduced motion. Target WCAG 2.2 AA contrast. Keep critical context available without hover or colour.
- [ ] Test glass over light and dark content in motion, then disable transparency. Interrupt a drawer transition, change selections rapidly and repeat with reduced motion. Check for dropped input, jumping amounts, background text showing through and lost focus.
- [ ] Compare the new view with the same underlying records in the baseline. Investigate any change in totals, signs, precision, coverage or dates. Preserve permissions, account isolation, import review, duplicate handling and backup compatibility.
- [ ] Use synthetic data in every review artifact. Follow the [repository guidelines](../AGENTS.md) for translation, tests, versioning and tracked bundles when implementation begins.
