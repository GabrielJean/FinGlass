export const featureGroups = [
  {
    label: "Data tools",
    features: [
      {
        key: "imports",
        label: "Import data",
        desc: "Bring statement and pay history into FinGlass for review before saving. You can also download or restore a portfolio backup.",
        effort: "When needed",
        inputs: "Use the CSV, XLSX, or other supported file for the tracker you are setting up.",
      },
    ],
  },
  {
    label: "Investing",
    features: [
      {
        key: "holdings_overview",
        label: "Holdings & Market Quotes",
        desc: "See what you own, what it’s worth today, and how it’s spread across investments and accounts.",
        effort: "One export or manual entry",
        inputs: "Use a Wealthsimple Holdings report CSV or enter your positions by hand.",
      },
      {
        key: "acb_tracker",
        label: "ACB & Capital Gains Tracker",
        desc: "Follow what you paid for investments in taxable accounts and calculate gains or losses when you sell.",
        effort: "Full trade history",
        inputs: "Use a Wealthsimple Custom activity statement CSV for taxable accounts from your earliest Buy. Use original trade confirmations to enter missing buys.",
      },
    ],
  },
  {
    label: "Banking & income",
    features: [
      {
        key: "chequing_tracker",
        label: "Chequing Cash Flow Tracker",
        desc: "Compare money coming in with money going out and see how much you keep each month.",
        effort: "One export",
        inputs: "Use a Wealthsimple Custom activity statement CSV for your chequing account.",
      },
      {
        key: "credit_card",
        label: "Credit Card Spending Tracker",
        desc: "See where your card spending goes by month, merchant and category, with cash back where available.",
        effort: "One export",
        inputs: "Use a Wealthsimple Custom activity statement CSV for your card or a Rogers Bank transaction CSV.",
      },
      {
        key: "paycheck_tracker",
        label: "Government of Canada Paychecks",
        desc: "Compare gross pay, deductions and take-home pay across pay periods and years.",
        effort: "One workbook",
        inputs: "Use the Government of Canada pay history XLSX workbook.",
      },
    ],
  },
  {
    label: "Registered accounts",
    features: [
      {
        key: "tfsa_tracker",
        label: "TFSA Contribution Room Tracker",
        desc: "See how much room remains to contribute and how withdrawals affect next year’s room.",
        effort: "Starting room and records",
        inputs: "Gather starting contribution room and relevant transaction records. Use the original Wealthsimple Custom activity statement CSV or fill in the TFSA template by hand.",
      },
      {
        key: "rrsp_tracker",
        label: "RRSP Deduction Limit Tracker",
        desc: "Keep track of remaining deduction room and contributions you haven’t claimed yet.",
        effort: "Starting room and records",
        inputs: "Gather starting deduction room and relevant contribution and deduction records. Use the original Wealthsimple Custom activity statement CSV or fill in the RRSP template by hand.",
      },
      {
        key: "fhsa_tracker",
        label: "FHSA Home Savings Tracker",
        desc: "See how much room remains toward a first home and track contributions, transfers and withdrawals.",
        effort: "Full account history",
        inputs: "Enter your first FHSA opening year and classify your complete transaction history. Use the original Wealthsimple Custom activity statement CSV or fill in the FHSA template by hand.",
      },
    ],
  },
  {
    label: "Planning",
    features: [
      {
        key: "retirement_planner",
        label: "Quebec Retirement Planning Engine",
        desc: "Compare retirement dates and withdrawal strategies to see how long your savings may last after taxes.",
        effort: "Household inputs",
        inputs: "Enter household ages, income, spending, assets, debts, and pensions. You can pull in available tracker values. No file needed.",
      },
      {
        key: "net_worth",
        label: "Historical Net Worth Tracker",
        desc: "See whether the difference between what you own and what you owe is growing over time.",
        effort: "Manual totals",
        inputs: "Enter your asset and debt totals for each snapshot.",
      },
    ],
  },
];

export const featureCatalog = featureGroups.flatMap(({ features }) => features);
