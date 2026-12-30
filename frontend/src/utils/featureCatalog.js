import { translate } from "../i18n.js";
export const featureGroups = [
  {
    label: translate("Data tools"),
    features: [
      {
        key: "imports",
        label: translate("Import data"),
        desc: translate("Bring statement and pay history into FinGlass for review before saving. You can also download or restore a portfolio backup."),
        effort: translate("When needed"),
        inputs: translate("Use the CSV, XLSX, or other supported file for the tracker you are setting up."),
      },
    ],
  },
  {
    label: translate("Investing"),
    features: [
      {
        key: "holdings_overview",
        label: translate("Holdings & Market Quotes"),
        desc: translate("See what you own, what it’s worth today, and how it’s spread across investments and accounts."),
        effort: translate("One export or manual entry"),
        inputs: translate("Use a Wealthsimple Holdings report CSV or enter your positions by hand."),
      },
      {
        key: "acb_tracker",
        label: translate("ACB & Capital Gains Tracker"),
        desc: translate("Follow what you paid for investments in taxable accounts and calculate gains or losses when you sell."),
        effort: translate("Full trade history"),
        inputs: translate("Use a Wealthsimple Custom activity statement CSV for taxable accounts from your earliest Buy. Use original trade confirmations to enter missing buys."),
      },
    ],
  },
  {
    label: translate("Banking & income"),
    features: [
      {
        key: "chequing_tracker",
        label: translate("Chequing Cash Flow Tracker"),
        desc: translate("Compare money coming in with money going out and see how much you keep each month."),
        effort: translate("One export"),
        inputs: translate("Use a Wealthsimple Custom activity statement CSV for your chequing account."),
      },
      {
        key: "credit_card",
        label: translate("Credit Card Spending Tracker"),
        desc: translate("See where your card spending goes by month, merchant and category, with cash back where available."),
        effort: translate("One export"),
        inputs: translate("Use a Wealthsimple Custom activity statement CSV for your card or a Rogers Bank transaction CSV."),
      },
      {
        key: "paycheck_tracker",
        label: translate("Government of Canada Paychecks"),
        desc: translate("Compare gross pay, deductions and take-home pay across pay periods and years."),
        effort: translate("One workbook"),
        inputs: translate("Use the Government of Canada pay history XLSX workbook."),
      },
    ],
  },
  {
    label: translate("Registered accounts"),
    features: [
      {
        key: "tfsa_tracker",
        label: translate("TFSA Contribution Room Tracker"),
        desc: translate("See how much room remains to contribute and how withdrawals affect next year’s room."),
        effort: translate("Starting room and records"),
        inputs: translate("Gather starting contribution room and relevant transaction records. Use the original Wealthsimple Custom activity statement CSV or fill in the TFSA template by hand."),
      },
      {
        key: "rrsp_tracker",
        label: translate("RRSP Deduction Limit Tracker"),
        desc: translate("Keep track of remaining deduction room and contributions you haven’t claimed yet."),
        effort: translate("Starting room and records"),
        inputs: translate("Gather starting deduction room and relevant contribution and deduction records. Use the original Wealthsimple Custom activity statement CSV or fill in the RRSP template by hand."),
      },
      {
        key: "fhsa_tracker",
        label: translate("FHSA Home Savings Tracker"),
        desc: translate("See how much room remains toward a first home and track contributions, transfers and withdrawals."),
        effort: translate("Full account history"),
        inputs: translate("Enter your first FHSA opening year and classify your complete transaction history. Use the original Wealthsimple Custom activity statement CSV or fill in the FHSA template by hand."),
      },
    ],
  },
  {
    label: translate("Planning"),
    features: [
      {
        key: "retirement_planner",
        label: translate("Quebec Retirement Planning Engine"),
        desc: translate("Compare retirement dates and withdrawal strategies to see how long your savings may last after taxes."),
        effort: translate("Household inputs"),
        inputs: translate("Enter household ages, income, spending, assets, debts, and pensions. You can pull in available tracker values. No file needed."),
      },
      {
        key: "net_worth",
        label: translate("Historical Net Worth Tracker"),
        desc: translate("See whether the difference between what you own and what you owe is growing over time."),
        effort: translate("Manual totals"),
        inputs: translate("Enter your asset and debt totals for each snapshot."),
      },
    ],
  },
];

export const featureCatalog = featureGroups.flatMap(({ features }) => features);
