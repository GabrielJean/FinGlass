export const featureTips = {
  overview: {
    title: "Cross-check a taxable position",
    text: "With Holdings and ACB enabled, click a ticker in Top Holdings to open its trade ledger. For a security held only in taxable accounts, compare the share counts as of the same date to spot a missing trade.",
  },
  holdings: {
    title: "Check the share count after a trade",
    text: "If you bought 10 more shares after your last export, enter the new quantity or import a newer snapshot. Refresh Quotes reprices the quantity already on file.",
  },
  acb: {
    title: "See how a second purchase changes your cost",
    text: "Buy 10 shares at $10 and another 10 at $20, and FinGlass shows $15 ACB per share before fees. Selling 5 shares then removes $75 from the running cost of the position.",
  },
  chequing: {
    title: "Fix a recurring category in one pass",
    text: "If several utility bills landed in the wrong category, search for the payee in the description, select the matching transactions and use Apply Category.",
  },
  "credit-card": {
    title: "Correct a merchant category before the next import",
    text: "If a regular merchant keeps landing in the wrong category, update its past charges. FinGlass uses your most common past category when it recognizes that merchant in a new Wealthsimple export.",
  },
  paychecks: {
    title: "Look at the pay date around New Year’s",
    text: "If a cheque for December work was issued in January, look for it under January’s pay year. FinGlass groups cheques by Pay Date, so check the pay period in the row to reconcile it.",
  },
  tfsa: {
    title: "Record a direct transfer only once",
    text: "If both brokers show a $500 direct transfer between two tracked TFSAs, use one Transfer entry. FinGlass creates the linked withdrawal and deposit together, so check for those two entries before adding either side again.",
  },
  rrsp: {
    title: "Update the original contribution when you claim it",
    text: "If an earlier contribution was marked unused and you later claim it, edit that same deposit. Clear Mark as Unused Contribution and enter the year in Deducted in Tax Year.",
  },
  fhsa: {
    title: "Check the source of money arriving in your FHSA",
    text: "A direct move from an RRSP can look like a cash deposit in your records. When recording it in FinGlass, choose Direct RRSP-to-FHSA transfer under Deposit source so it’s tracked separately from cash contributions.",
  },
  "net-worth": {
    title: "Leave yourself a note about large changes",
    text: "If a new property valuation makes your next snapshot jump, put that reason in Milestone Note. It will appear beside the recorded amount when you review the timeline later.",
  },
  retirement: {
    title: "Change one assumption per scenario",
    text: "To see what retiring two years later does, make a scenario that changes only the retirement date. Compare it with the base plan before trying a separate change to spending or withdrawals.",
  },
  import: {
    title: "Choose the destination before uploading",
    text: "If your chequing or card export should go into an existing tracker with your own label, choose Chequing transactions or Credit card transactions before you upload. That shows the destination picker.",
  },
  backup: {
    title: "Put a date in the archive filename",
    text: "The download uses the same filename each time. Add the date and keep a copy outside the FinGlass host so you can find the right archive if you ever need it.",
  },
  settings: {
    title: "Keep only the tools you need right now",
    text: "If you enter everything by hand, you can hide Import data and keep your trackers available. Turn Import data back on when you need to upload a statement or download a portfolio archive.",
  },
  admin: {
    title: "Pause access while keeping the account",
    text: "If someone temporarily needs to stop signing in, use Deactivate. Their records stay in place and you can use Activate to restore access later.",
  },
};
