# FinGlass 2.0 design proposal

This proposal starts from FinGlass 1.31.10. It describes a direction for the product and a sequence for testing it. The proposed features are not release commitments.

## What should feel different

Opening FinGlass should feel like looking at a carefully prepared personal financial report. Within five seconds, a returning user should be able to identify the main figure, the date it represents and anything that needs attention. A first-time user should see a natural next step even when every account is empty.

Take inspiration from the care Apple puts into typography and the consistency Google brings to everyday controls. Keep a distinct FinGlass identity through the glass mark, restrained blue and mint palette, and a strong emphasis on financial figures. Reserve the most expressive treatment for one focal point per screen.

## 1. Establish the visual identity

Start with sign-in, the portfolio overview and the chequing ledger. Together they test the brand, a summary dashboard and a dense working screen. Review them side by side before applying the treatment across the app.

| Element | Proposed treatment | Why it matters |
| --- | --- | --- |
| Typography | Try locally hosted Inter Variable for interface text and figures. Keep Manrope for the wordmark and large headings. Compare with a single-family version. | Clear numerals and dependable rendering on a self-hosted installation |
| Type scale | Start with 14–16 px body text, 13–14 px supporting labels, 18–20 px section headings, 28–34 px page titles and a responsive 32–52 px primary value. Implement in relative units. | A clear reading order without making dense screens feel crowded |
| Numbers | Use tabular numerals for changing values and right-align numeric table columns. Keep signs, currency and decimals together. Reserve monospace for identifiers. | Easier comparisons across rows and refreshes |
| Colour | Midnight navy and porcelain foundations, glacier blue for actions and selection, mint for brand accents. Give gains, losses, warnings and uncertainty distinct text and symbols. | Colour reinforces meaning without carrying it alone |
| Spacing | Use a 4 px base with 8, 12, 16, 24, 32 and 48 px steps. Keep related controls close and leave more space between sections. | Clear grouping with fewer borders |
| Surfaces | Use a quiet canvas, solid panels and a single blue-to-mint wash for the primary summary. Try subtle translucency only on floating navigation with an opaque fallback. | Preserve contrast behind charts, forms and tables |
| Shape and depth | Start with 8 px control corners, 16 px panels and 20 px dialogs. Use a faint border for ordinary panels and stronger shadows for overlays. | Make the active layer obvious |
| Icons | Use the existing Lucide set at consistent sizes and stroke weights. Pair unfamiliar actions with visible labels. | Familiar controls across screens |
| Motion | Use 120–180 ms for state changes and up to 240 ms for drawers. Respect reduced motion. Keep displayed balances stable while loading. | Feedback without delaying work or implying financial activity |

### Starting palette

These are candidates for review in both themes. Check the actual foreground and background combinations, including hover, focus, selected and disabled states.

| Role | Light | Dark |
| --- | --- | --- |
| Canvas | `#F3F6FB` | `#0C131D` |
| Panel | `#FFFFFF` | `#151F2D` |
| Primary text | `#17283F` | `#EFF6FF` |
| Supporting text | `#52647A` | `#B1C0D2` |
| Action | `#006A98` | `#7CD5FC` |
| Brand accent | `#186757` | `#71E2C3` |

Keep the existing CSS variables in `frontend/src/style.css` as the starting point. Add shared typography, spacing and motion values there. Align `frontend/src/components/charts/chartSetup.js` with the same choices. If local fonts win the comparison, include their licences, verify French glyphs, remove duplicate remote font requests and check both the Vite build and Django-served assets.

### First design review

1. **Sign-in** — Keep the existing glass illustration and give the form a clear visual centre. On a phone, bring the first field into view quickly. Make language and theme easy to find.
2. **Overview** — Give the primary value the strongest weight. Place the valuation date beside it. Group return and position count nearby, then show registered-account room. Reduce the visual weight of secondary controls.
3. **Chequing** — Test the same typography on a long description, a negative amount, a category filter and a full month of rows. Make the account and date range easy to scan before the table.

Choose the variant that makes these tasks fastest and clearest in both languages. Capture comparable screenshots using the same synthetic data, viewport and theme.

## 2. Make the overview answer useful questions

| User question | Proposed answer |
| --- | --- |
| What do I own today? | Show portfolio value in CAD, the valuation date, included accounts and any excluded positions. Keep portfolio value distinct from net worth. |
| What changed? | Offer one month, three months, year to date, one year and all available history. Clearly distinguish balance change from investment performance when deposits or withdrawals affect the result. |
| How much room do I have? | Give TFSA, RRSP and FHSA their own concise summaries with the relevant year, uncertainty and a route to the calculation. Preserve the distinction between contribution room and deduction limits. |
| What needs attention? | Prioritize incomplete imports, missing valuations and reconciliation issues. Link each message to the relevant task. |
| Where should I start? | For an empty workspace, offer a relevant import or manual-entry action based on enabled tools. Show how to enable tools when none are selected. |

On desktop, place the main summary beside supporting figures. On phones, stack the value, date and trend above secondary metrics. Keep the same reading order for keyboard and screen-reader users. When history is sparse, show the available observations and explain gaps.

## 3. Make navigation predictable

- Retain grouped desktop navigation and test a collapsible rail with labelled tooltips. Keep the current page identifiable when collapsed.
- Compare the existing mobile drawer with a bottom bar for frequent destinations and a More menu. Test with different feature selections before choosing permanent shortcuts.
- Offer a keyboard-accessible search and command menu through a visible button and Ctrl+K or Command+K. Start with navigation and common actions. Respect enabled features and account permissions.
- Try one contextual Add menu for frequent tasks. Keep review and confirmation in the existing flows.
- Use breadcrumbs for nested detail pages and restore filters, selection and scroll position on return.

## 4. Improve charts and financial tables

**Charts.** Use the same colour for an account or series across views. Show dates, units and exact values on focus or tap. Make legends interactive and offer a larger chart view with a text or table equivalent. Keep missing observations visible as gaps. Avoid smoothing that invents peaks or troughs.

**Tables.** Prioritize sticky headers, aligned amounts, clear sort states and removable filter chips. Offer comfortable and compact spacing. On small screens, prioritize the date, description and amount, with a detail view for remaining fields. Preserve horizontal scrolling for comparisons that depend on multiple columns.

**Transaction details.** Explore a side panel that retains the user's place in the ledger. Make its heading, close action and keyboard focus clear. Return focus to the originating row when it closes.

## 5. Polish everyday interactions

- Give each screen deliberate loading, empty, partial, error and success states. Preserve existing data during refresh and clearly flag stale values.
- Put validation near the relevant field and keep entered values after failed requests. Use short confirmations for routine saves and persistent messages for unresolved errors.
- Offer undo only where the underlying operation can actually be reversed. Preserve import review, duplicate handling and explicit confirmation for destructive actions.
- Keep onboarding concise. Show setup requirements on demand and reuse the same names, icons and feature descriptions in Settings.
- Make source, last update and calculation assumptions accessible beside important values. Identify estimates, projections and recorded amounts explicitly.

## 6. Personalization and privacy

After the default experience works well, test reordering and hiding dashboard sections, saved filters and a reset-to-defaults action. Keep preferences scoped to the signed-in user. Explain the source and time range behind any personalized insight.

Prototype a privacy control for screen sharing. Cover figures in summaries, tables, charts, tooltips and accessible labels. Explain the scope clearly, including whether exports still contain values. This is a display preference and provides no access control.

## Delivery sequence

| Phase | Deliverable | Review question |
| --- | --- | --- |
| 1 | Shared visual identity and three representative screens | Can users quickly read amounts and find the primary action in both themes? |
| 2 | Overview and navigation | Can users find the valuation date, identify missing data and reach a tracker without assistance? |
| 3 | Charts and historical comparisons | Can users distinguish a cash movement from a gain and identify missing history? |
| 4 | Ledgers, filters, forms and details | Can users inspect a transaction and return without losing context? |
| 5 | Interaction states and motion | Are slow responses, errors and successful saves understandable? |
| 6 | Personalization and privacy | Can users customize and reset the dashboard, and tell exactly what is hidden? |
| 7 | Cross-app review and release checks | Do all enabled-feature combinations have a usable path forward? |

## Definition of done for each phase

- Review English and Canadian French in both themes. Use locale-aware dates, money and percentages. Check long French labels, negative amounts, large balances, zeroes and unavailable values.
- Check at 320, 390, 768, 1024 and 1440 CSS pixels, plus 200% zoom. Keep actions reachable and avoid page-level horizontal scrolling.
- Exercise keyboard navigation, visible focus, Escape, focus restoration, screen-reader names and reduced motion. Target WCAG 2.2 AA contrast and generous touch targets.
- Use synthetic data for screenshots and tests. Exercise an empty account, a partially configured account and a populated account.
- Verify that presentation changes preserve calculated amounts, permissions, user scoping, import review and backup compatibility.
- Add regression coverage, run the relevant suites and rebuild tracked bundles for code changes following [the repository guidelines](../AGENTS.md).
