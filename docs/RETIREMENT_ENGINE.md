# Quebec Statutory Retirement & Estate Planning Engine

FinGlass includes a calculation engine tailored to the statutory tax, pension, and estate rules of **Quebec, Canada** (Base Year: **2026**).

## Live FinGlass data

Open **Retirement planner → Data sources** and choose **Live financial data**. Review the current and suggested values, including each source and its date, then apply the selected values to recalculate. **Save Plan** keeps the reviewed values and their sources. **Refresh from FinGlass** retrieves a new set of suggestions for review. Switching to **Manual assumptions** restores the previous value of each applied field and preserves edits made since applying it.

- **Holdings** supplies classified CAD investment balances from the latest snapshot. The non-registered market and book values apply together. Verify that book value reflects your adjusted cost base and check whether the snapshot covers all your accounts.
- **Paychecks** and **banking** estimate annual gross pay and spending from up to 12 recent months, with at least three consecutive completed months of activity. Spending excludes identified transfers and card payments and populates the before-age-75 spending assumption. Review the estimate for missing transactions and for retirement expenses that differ from current spending.
- **TFSA and RRSP trackers** supply available starting room for the primary person. Check the dates and opening figures in the trackers. Enter a dated **Property and mortgage record** using figures from your statements or valuations. The mortgage rate, payment and property cost basis remain editable under detailed assumptions.
- A full year of recurring tracked deposits can suggest a contribution amount. Review the amount under **Detailed assumptions → Employment, pensions, and benefits**. The annual investment cap applies to surplus cash while working. The primary RRSP target is part of that cap and uses known starting room carried forward until used, before the model starts RRIF withdrawals. The projection does not estimate new RRSP room from future employment.

---

## 1. Engine Modules Architecture

The engine is located in [`core/retirement/`](file:///home/gabriel/FinGlass/core/retirement/) and implements 11 specialized modules:

```mermaid
flowchart TD
    M1["Mod 1: Household Profile & Macro Assumptions"] --> M2["Mod 2: Statutory Accounts (RRSP, TFSA, Non-Reg)"]
    M1 --> M3["Mod 3: Statutory Pensions (QPP/RRQ, OAS, GIS)"]
    M2 & M3 --> M4["Mod 4: Dual CRA + RQ Progressive Tax Engine"]
    M4 --> M5["Mod 5: Annual Cash Flow & Decumulation Solver"]
    M5 --> M6["Mod 6: RRSP Meltdown Optimizer vs. Baseline"]
    M5 --> M8["Mod 8: Deterministic Multi-Year Audit"]
    M8 --> M9["Mod 9: Monte Carlo Sequence-of-Returns Simulator"]
    M8 --> M11["Mod 11: Terminal Estate, Rollovers & Deemed Disposition"]
```

---

## 2. Statutory Pensions (Module 3)

### Quebec Pension Plan (QPP / RRQ)
- **Normal Retirement Age:** 65.
- **Early Withdrawal (Age 60 to 64):** Reduced by **0.6% per month** (7.2%/year) prior to age 65 (up to -36% at age 60).
- **Postponed Withdrawal (Age 66 to 72):** Increased by **0.7% per month** (8.4%/year) after age 65 (up to +58.8% at age 72).
- **Work-Retirement Benefit:** Earned income while receiving QPP accrues additional retirement pensions.

### Old Age Security (OAS / SV)
- **Start Age:** 65 to 70 (+0.6%/month enhancement for each month delayed past 65).
- **Residency Requirement:** Scaled by $\min(1.0, \text{YearsInCanada} / 40)$.
- **OAS Pension Recovery Tax (Clawback):**
  - Clawback threshold: **\$90,997** (2026 base, indexed annually by inflation $i$).
  - 15% recovery tax on Net World Income exceeding the threshold.

### Guaranteed Income Supplement (GIS / SRG)
- Nontaxable monthly benefit for low-income seniors.
- Fully phased out as family net income increases.

---

## 3. Dual-Tax Engine: CRA & Revenu Québec (Module 4)

Federal and Quebec provincial tax calculations are evaluated simultaneously:

```
Total World Income
  - RRSP / Deductions
= Net World Income (Used for OAS Clawback)
  - Non-Capital Losses / Capital Gains Exemption
= Taxable Income
```

### Statutory Brackets & Rates (2026 Base)

| Federal Brackets (Indexed) | Rate | Quebec Brackets (Indexed) | Rate |
| :--- | :--- | :--- | :--- |
| Up to \$55,867 | 15.0% | Up to \$51,780 | 14.0% |
| \$55,867 – \$111,733 | 20.5% | \$51,780 – \$103,545 | 19.0% |
| \$111,733 – \$173,205 | 26.0% | \$103,545 – \$126,000 | 24.0% |
| \$173,205 – \$246,752 | 29.0% | Over \$126,000 | 25.75% |
| Over \$246,752 | 33.0% | — | — |

### Key Credits & Adjustments
- **Federal Quebec Abatement:** 16.5% reduction of Basic Federal Tax for Quebec residents.
- **Age Credit (Federal & Quebec):** Indexed credit for individuals aged 65+, clawed back above threshold.
- **Pension Income Tax Credit:** Up to \$2,000 federal (15%) and \$3,071 Quebec (14%) on eligible pension income.
- **RAMQ Prescription Drug Insurance:** Mandatory provincial premium for individuals without private employment drug insurance.
- **Quebec Home-Support Tax Credit:** 35% refundable credit for seniors aged 70+ living independently.
- **Pension Income Splitting:** Up to 50% of eligible pension income transferred between spouses to equalize marginal brackets (Form T1032 / Schedule Q).

---

## 4. Accounts & Decumulation Ordering (Module 5 & 6)

### Conversion to RRIF & LIF
- At age 71, RRSPs must convert to a Registered Retirement Income Fund (RRIF / FERR).
- LIRAs convert to a Life Income Fund (LIF / FRV), subject to mandatory annual minimums and provincial maximum caps.

### Optimal Withdrawal Ordering
1. **Mandatory Inflows First:** Employment, QPP, OAS, DB Pension, RRIF/LIF minimums.
2. **Tax-Efficient Filling:** Withdraw from Non-Registered accounts up to lower bracket limits.
3. **RRSP Meltdown:** Systematically melt down RRSP/RRIF balances prior to age 71 to prevent massive tax spikes and OAS clawbacks at age 72+.
4. **TFSA Last:** Preserved for tax-free compounding and unexpected liquidity shocks.

---

## 5. Monte Carlo Sequence-of-Returns Simulator (Module 9)

The engine projects 1,000 seeded market paths. Each year starts from that path’s account balances and carries forward contribution room, taxable cost basis, and household changes. The solver recalculates withdrawals, after-tax cash, OAS recovery tax, and estimated GIS using that year’s income and withdrawals. Taxes and benefits use the planner’s existing Québec model. GIS uses a simplified current-year income test, with combined income for couples and a linear reduction based on whether the partner receives OAS. [Service Canada January–March 2026 benefit amounts](https://www.canada.ca/en/employment-social-development/programs/pensions/pension/statistics/2026-quarterly-january-march.html)

- **Returns and inflation.** Cash, bonds, and Canadian, US and international equities share equity and inflation shocks, plus an independent shock for each asset class. The model uses illustrative correlations and draws fresh shocks each year. Accumulated inflation indexes spending, pensions where applicable, and tax parameters. The real-dollar chart deflates each path before calculating the 10th, 50th, and 90th percentiles.
- **Investments and pay.** Set a default investment mix and optionally override it for each RRSP, LIF, TFSA, and non-registered account. The engine applies each account’s net return after cash flows. Non-registered interest and dividends are included in taxable cash flows and deducted from total return when computing price growth in every projection. Before retirement, wages grow at the assumed nominal rate. Optional investment contribution caps limit the part of available surplus attributable to each working person's earnings, with deposits to their TFSA up to its room and then to non-registered investments. With both caps blank, surplus continues to be saved automatically.
- **Spending flexibility.** The selected reduction applies to regular retirement spending in the year after a negative portfolio return. Scheduled expenses and the private seniors’ residence rent floor remain payable.
- **Success and depletion.** A path succeeds when it covers every year’s permitted after-tax spending within $1 in today’s dollars. The depletion count shows how many paths reach a zero year-end liquid balance. For paths with any shortfall, the report gives the median first year and age, first-year shortfall in today’s dollars, years in the first consecutive shortfall, and total years affected. Each statistic is calculated across paths with a shortfall.
- **Historical replays.** The dot-com bust (2000–2002) and global financial crisis (2008–2010) sequences begin in the first projected retirement year. The replays use reported S&P 500 total returns for all equity allocations, US Treasury bond and bill returns, and US inflation. They use US series as proxies without currency conversion, then use the plan’s long-run returns and inflation outside the chosen window. The cash reserve comparison uses the financial crisis replay with part of each allocation shifted to cash. The shift targets the selected years of initial retirement spending, capped at 15% of starting liquid investments. [NYU Stern historical returns and inflation](https://pages.stern.nyu.edu/adamodar/New_Home_Page/datafile/histret.html)

---

## 6. Senior & Retiree Mode ("Brain-Dead Easy")

FinGlass provides a toggleable **Senior Mode** designed specifically for users who want answers without financial jargon:
1. **Plain-English Health Banner:**
   - 🟢 "Safe until Age 95+ (Fully Funded Plan)"
   - 🟡 "Attention: Deficit may appear around Age 86"
   - 🔴 "Shortfall Warning: Capital depleted before life expectancy"
2. **Key Metric Tiles:**
   - "Your Monthly Spending Money" (Net of all taxes)
   - "Lifetime Taxes & Government Clawbacks"
   - "Leftover for Family / Estate"
3. **Plain-English Action Checklist:** 3 high-impact recommendations (e.g. "Delay QPP to Age 68 to gain \$312/mo permanently", "Melt down \$14,000/yr from RRSP now to protect OAS").


## Comparing scenarios

Open **Retirement Plan → Scenarios**. Use **Scenario to edit** to choose which alternative the sliders and export button apply to. Use **Compare scenarios** to select the alternatives plotted alongside the dashed base plan. Each chart view compares the same headline measure across the selected plans, such as total withdrawals or after-tax inheritance. Select a year on the chart or use the year menu to inspect all visible plans for that year. Each alternative shows its signed difference from the base plan when both values are available for the selected year.

The table highlights changed assumptions and groups deterministic outcomes separately from Monte Carlo results. Monthly spending is the pre-age-75 assumption in today’s dollars. The dollar toggle changes the basis used for the chart, lifetime taxes and after-tax estate. Each deterministic projection uses its own inflation assumption when converting to today’s dollars. Simulated balances use inflation from each individual trial, and all scenarios use the same seeded market shocks. CSV exports use the original annual amounts.

**Save Plan** stores named alternatives and their changed assumptions. Later base edits flow through to each alternative’s unchanged assumptions. **Use as base plan** applies the scenario you are editing to the draft. Save again to keep the new base.


## Interactive projection charts

Under **Details & analysis**, choose a projection measure to inspect income, spending, net worth, account balances, taxes, withdrawals, Monte Carlo outcomes or estate value. Hover over the graph for values. Click the graph or use the keyboard-accessible **Projection year** menu to set the age cursor. The cursor follows you across views, including Scenarios and Market scenarios. Use **Zoom in**, **Zoom out** or **Reset zoom** to change the range. Use the legend buttons to show or hide individual series.

Account balances and withdrawals combine both partners’ accounts. The chart labels each person’s modeled RRSP as a RRIF from age 71, when the engine starts applying its RRIF minimum withdrawal rule. Net worth subtracts the full mortgage balance from assets. The effective tax rate divides net federal and Québec taxes plus OAS clawbacks by reportable household income and keeps the same value under either dollar basis. The estate chart estimates the gross estate, terminal taxes and after-tax inheritance under the planner’s estate assumptions at the end of each projection year.


## Annual audit and withdrawal comparisons

Open **Details & analysis → Year-by-Year Audit** to check the annual records behind a projection. **Show columns** narrows the table to income, withdrawals, taxes, spending or year-end balances. The year stays visible as you scroll across the table. A positive value in **Target minus cash** means the spending target exceeds available after-tax cash. The audit and CSV use each year’s Canadian dollars. The chart’s dollar setting and the audit column filter do not change the export.

**RRSP meltdown** compares earlier withdrawals with withdrawals as needed. The changes use earlier withdrawals minus withdrawals as needed. A negative tax change means the earlier strategy projects lower lifetime taxes and OAS recovery. The estate change uses the final projected year’s after-tax amount. Recalculate after editing assumptions to refresh the comparison.

## Retirement optimizer

Open **Retirement planner → Optimizer** to test one goal against your current draft. Select a success target of 80%, 90%, 95%, or 99%. Success means the plan funds each year’s permitted spending within $1 in today’s dollars.

| Goal | What the optimizer changes |
| --- | --- |
| Earliest retirement age | Primary retirement age. A retirement already in progress keeps its recorded start age. |
| Highest monthly spending | The regular monthly target in the first projected retirement phase. The same dollar change applies to all three phases with a zero floor. |
| Additional savings needed | Up to $5 million in one additional upfront deposit to the non-registered account. The deposit increases market value and adjusted cost base equally. |
| QPP and OAS start ages | Primary benefit start ages. Choose highest simulation success, largest after-tax estate, or lowest lifetime taxes. Benefits that have started keep their recorded start ages. |
| Withdrawal strategy | Standard and RRSP meltdown modes, including the withdrawal order and the meltdown ceiling. The optimizer ranks qualifying options by projected lifetime taxes and OAS clawbacks. |

Options share the same seeded market paths. The search screens candidates with 40 trials and confirms the current draft and a shortlist with 1,000 trials each. The age, spending and savings searches may confirm more options around the estimated boundary. The withdrawal search confirms every option it screens. Results describe the best confirmed candidate within the displayed search range. If all confirmed candidates miss the target, the optimizer shows the highest confirmed success rate and the gap in percentage points. Taxes and after-tax estate are deterministic estimates in today’s dollars.

Expand **Search range and assumptions** to review how the optimizer selected and confirmed candidates. Use **Inspect as scenario** to add a result to the draft scenario library and compare it with the base plan. **Use as base plan** applies the scenario to the draft. **Save Plan** saves the draft and its named alternatives.
