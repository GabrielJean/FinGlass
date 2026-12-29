# Retirement planner roadmap

The planner should help people answer one question quickly. **What happens if I change my retirement plans?**

Keep the graph at the centre of the workspace, with adjustable assumptions alongside it and outcomes underneath. When an assumption changes, update the graph and the figures together. Keep the base plan visible for comparison.

This roadmap tracks improvements to the retirement planner. See the [retirement engine manual](RETIREMENT_ENGINE.md) for current behaviour. The comparison figures and stress test settings below are synthetic examples.

## Recommended implementation order

| Priority | Improvement | What it helps users understand |
| --- | --- | --- |
| 1 | [Simulation accuracy](#1-simulation-accuracy) | How taxes, withdrawals and returns interact over time |
| 2 | [Multi-scenario comparison](#2-multi-scenario-comparison) | What changes when retirement starts earlier or later |
| 3 | [Interactive graphs](#3-interactive-graphs) | Which accounts fund spending each year |
| 4 | [Retirement optimizer](#4-retirement-optimizer) | Which choices meet a spending goal at a chosen risk threshold |
| 5 | [Live FinGlass data](#5-live-finglass-data) | How the plan compares with actual income, spending and savings |
| 6 | [Stress testing](#6-stress-testing) | How the plan responds to financial shocks |
| 7 | [Life-event timeline](#7-life-event-timeline) | How changing the timing of major events affects the plan |
| 8 | [Retirement readiness dashboard](#8-retirement-readiness-dashboard) | Whether the plan meets its goals and where gaps appear |

## 1. Simulation accuracy

Implemented in 1.22.0. Each simulated path recalculates annual cash flow from the prior year’s balances and household circumstances.

- Adjust withdrawals to the balances remaining in each account.
- Recalculate annual taxes, benefit reductions and available after-tax cash.
- Model correlated investment returns, variable inflation and separate allocations by account.
- Include salary progression and future contributions before retirement.
- Allow users to specify how much spending can fall during a downturn.
- Replay historical market sequences alongside randomized trials.

The planner measures success by whether the path covers every year’s permitted spending within $1 in today’s dollars. It reports portfolio depletion separately and shows the timing, first-year amount, and duration of spending shortfalls. See the [simulation manual](RETIREMENT_ENGINE.md#5-monte-carlo-sequence-of-returns-simulator-module-9) for the historical replay inputs and assumptions.

## 2. Multi-scenario comparison

Implemented in 1.23.0. Select several named scenarios to overlay them on the same graph. The base plan stays visible, and each scenario uses the same colour and line style in the chart, legend and comparison table. The table highlights the assumptions that differ from the base plan.

### Illustrative comparison

| Metric | Base plan | Retire at 55 | Retire at 60 |
| --- | ---: | ---: | ---: |
| Monthly spending | $5,000 | $5,000 | $5,000 |
| Simulation success rate | 96% | 72% | 89% |
| Lifetime taxes | $410,000 | $325,000 | $370,000 |
| After-tax estate | $1,200,000 | $280,000 | $810,000 |
| First depletion of savings | None in projection | Age 88 | None in projection |

Simulations use the same market draws and the selected dollar basis across the comparison. The table labels deterministic and simulated results separately.

## 3. Interactive graphs

Implemented in 1.24.0. Use the projection selector to switch views while keeping the same year selected.

| View | Show |
| --- | --- |
| Income | Stacked income sources, gross inflows and taxes |
| Spending | Target spending, available after-tax cash and shortfalls |
| Net worth | Assets, liabilities and total net worth |
| Account balances | TFSA, RRSP, RRIF, LIF and non-registered investments |
| Taxes | Federal and Quebec taxes, effective tax rate and OAS clawbacks |
| Withdrawals | Amount drawn from each account each year |
| Monte Carlo | Percentile bands for favourable, median and adverse market paths |
| Estate | Gross estate, terminal taxes and after-tax inheritance |

Zoom around the selected age, hover for values, and use the legend to show or hide a series. The year menu and dollar toggle work across views. See the [chart guide](RETIREMENT_ENGINE.md#interactive-projection-charts) for the tax, balance and estate definitions.

## 4. Retirement optimizer

Implemented in 1.25.0. Select a target simulation success threshold of 80%, 90%, 95% or 99% and explore one question at a time.

- What is the earliest retirement age that meets my target?
- How much could I spend each month?
- How much more would I need to save?
- Which QPP and OAS start ages work best for my chosen goal?
- Which withdrawal strategy minimizes projected lifetime taxes while meeting my spending target?

The optimizer reports its search range, assumptions, and trade-offs. If the confirmed options fall short, it reports the gap in percentage points. Inspect the result as a scenario before applying it to the base plan. See the [optimizer guide](RETIREMENT_ENGINE.md#retirement-optimizer) for how each goal is tested.

## 5. Live FinGlass data

Implemented in 1.26.0. In **Data sources**, switch between **Live financial data** and **Manual assumptions**.

- Populate investment balances from holdings.
- Estimate employment income from paychecks.
- Estimate spending from banking and credit card transactions, excluding transfers and duplicate card payments.
- Incorporate TFSA and RRSP contribution room.
- Include mortgage balances and property values.
- Project planned contributions until retirement.

Each suggested value shows its source and date. Select and apply the values you want to use, then save the plan. See the [data sources guide](RETIREMENT_ENGINE.md#live-finglass-data) for coverage and contribution assumptions.

## 6. Stress testing

Provide one-click presets with editable severity, timing and duration. Overlay each result on the base plan and show changes in spending shortfalls, portfolio depletion and final estate.

| Preset | Example assumption |
| --- | --- |
| Market crash | Investments decline 30% at retirement |
| High inflation | Inflation reaches 5% for five years |
| Lost decade | Investments earn 0% for ten years |
| Longevity | Extend the projection to age 105 |
| Unexpected expense | Pay a one-time $100,000 emergency expense |
| Early retirement | Stop working five years earlier |
| Survivor | Model the death of a spouse and changes to household income |
| Healthcare | Increase late-life care expenses |

## 7. Life-event timeline

Place major events on a shared age and calendar-year axis. Let users drag an event or enter its age directly, then update the projection and show the change against the base plan.

Example events include retirement, QPP and OAS start dates, RRIF conversion, a home sale and a move into assisted living. For couples, identify whose age each event uses.

## 8. Retirement readiness dashboard

Place a compact summary below the graph. Keep the key outcomes visible as users change assumptions or switch scenarios.

### Illustrative summary

| Retirement age | Plan funded | Simulation success rate | Monthly spending |
| ---: | ---: | ---: | ---: |
| 60 | 112% | 94% | $5,200 |

| Lifetime taxes | After-tax estate | First spending shortfall | Savings required |
| ---: | ---: | ---: | ---: |
| $384,000 | $920,000 | None in projection | $1,400,000 |

Explain how each metric is calculated, especially the funding ratio and simulation success rate. Show the dollar basis, projection horizon and change from the base plan.
