# Design 2.0 usability review before Phase 5

**Decision — keep Phase 5 on hold.** The keyboard issue below was fixed and retested in v1.40.1. No participant has completed the [moderated tasks](DESIGN_2.0_HANDOFF.md#next-step--usability-review). The browser results cannot establish comprehension or justify new shortcuts.

## Resolved keyboard finding

In v1.40.0, open Chequing at 320 CSS pixels with 150% root text, reduced motion and grayscale. Focus **Add Account** or **Ajouter un compte** and press Enter. The form appears, but focus remains outside it. Chromium exposes no dialog role and Escape leaves the overlay open. This occurred in both languages.

In v1.40.1, the shared FormDialog exposes the localized title and takes focus on open. Chromium checks under the same conditions passed in both languages. Tab and Shift+Tab wrapped within the dialog. Escape, Cancel and successful creation restored focus to Add Account. Opening from Manage Accounts and pressing Escape also returned focus to the toolbar’s Add Account button because the original control had unmounted.

By comparison, Enter on a seeded debit opened transaction details with the signed amount, account and date. Escape restored focus to that row in both languages. The document stayed 320 pixels wide. This exercise did not test finding Sample Cafe among refunds.

## Evidence and limits

Compared the tracked frontend bundles from v1.31.10 (d2c9b03) and v1.40.0 (c1d2d86) against one disposable demo backend with all tools enabled. This isolates presentation changes. It does not compare historical backend calculations. The v1.40.0 suite passed 86 frontend tests.

- Both overviews showed CAD 305,268 on February 28, 2025 across three accounts and nine positions. Subtracting book value of 207,080 gives 98,188. Dividing by book value gives +47.42% rounded. The new English and French labels identify the basis and unrealized gain. The baseline English label “lifetime gain/loss” could suggest a period return. The partial subtotal and currency exclusions have bilingual component coverage. Five-second recognition is unmeasured.
- Chequing inflows of 77,463.09 less outflows of 25,183.20 reconcile to 52,279.89. The screen explains the transfer exclusion. The French debit retained its source description and displayed −248,28 $ and 27 févr. 2026.
- A temporary English variant of importReview.test.js used 24 simulated paycheck rows. Mark two as duplicates and give the last row the first cheque number with a different net amount and conflict reason. The wizard reported 21 ready, two duplicates and one conflict. Filtering to ready rows kept confirmation disabled. Showing the conflict cleared search and focused the results. No commit request occurred. This checks the review UI only.
- The current FHSA and CELIAPP screens withheld uncertain room and directed readers to reconcile institutional and government records. Check whether participants can locate the unclassified deposit. Retirement summary tests cover both languages. Ask participants to explain the dollar years independently.
- Chromium checked page width on Overview, Chequing and the import chooser at 320, 390, 768, 1024 and 1440 pixels in English and French. No page overflow was detected. This does not rule out clipped content inside controls. Repeat with 200% browser zoom, both themes, contrast checks, a screen reader and touch input before sign-off.

## Moderator record

Use the [handoff prompts](DESIGN_2.0_HANDOFF.md#next-step--usability-review) privately, one at a time. Prepare matching partial holdings, a Sample Cafe debit and refund, and the staged import exceptions separately. The standard demo captures alone cannot exercise these cases. Alternate build order across sessions. Keep [answer criteria](DESIGN_2.0.md#6-review-the-design-before-expanding-it) hidden. A mistaken subtotal blocks approval.

Add a retirement prompt in the participant’s language.

- Compare the annual and monthly figures. Which year’s dollars does each use?
- Comparez les montants annuels et mensuels. En dollars de quelle année chacun est-il exprimé?

Copy this row for each attempt. Record only anonymous observations about synthetic records.

| Task | Build | Language | Width and zoom | Theme and input | First answer | Wrong turns or guesses | Seconds | Help | Outcome |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | |
