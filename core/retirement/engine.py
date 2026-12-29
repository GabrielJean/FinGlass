import csv
import io
from dataclasses import asdict, replace
from typing import Dict, List, Tuple

from .config import load_raw_tax_constants, TaxConstantsIndexed
from .models import (
    ExecutiveScorecard,
    INVESTMENT_ACCOUNTS,
    HouseholdProfile,
    ProjectionDetail,
    SimulationParameters,
    SimulationResult,
    YearlyAuditRow,
)
from .accounts import (
    StatutoryAccountState,
    process_real_estate_year,
)
from .pensions import (
    calculate_qpp_annual,
    calculate_oas_gross_annual,
    calculate_db_pension_annual,
)
from .cashflow import solve_annual_cash_flow
from .estate import (
    TerminalEstateResult,
    compute_terminal_estate,
    execute_spousal_rollover_first_death,
)
from .market import MarketYear, PathYear, account_return_rates, first_depletion, summarize_shortfall


def run_deterministic_projection(
    params: SimulationParameters,
    raw_constants: dict,
) -> Tuple[List[YearlyAuditRow], ExecutiveScorecard]:
    projection = _run_projection(params, raw_constants)
    return projection.yearly_rows, projection.scorecard


def _build_projection_detail(row: YearlyAuditRow, estate: TerminalEstateResult) -> ProjectionDetail:
    # RRSP and RRIF share one modeled account per person. The RRIF minimum
    # rule starts at age 71 in this engine, so report it as a RRIF from then on.
    primary_rrif = row.age_primary >= 71
    spouse_rrif = row.age_spouse is not None and row.age_spouse >= 71
    rrsp_balance = (0.0 if primary_rrif else row.rrsp_balance_primary) + (
        0.0 if spouse_rrif else row.rrsp_balance_spouse
    )
    rrif_balance = (row.rrsp_balance_primary if primary_rrif else 0.0) + (
        row.rrsp_balance_spouse if spouse_rrif else 0.0
    )
    rrsp_withdrawals = (0.0 if primary_rrif else row.rrsp_withdrawal_primary) + (
        0.0 if spouse_rrif else row.rrsp_withdrawal_spouse
    )
    rrif_withdrawals = (row.rrsp_withdrawal_primary if primary_rrif else 0.0) + (
        row.rrsp_withdrawal_spouse if spouse_rrif else 0.0
    )
    income = row.total_income_primary + row.total_income_spouse
    liabilities = round(row.mortgage_balance, 2)

    return ProjectionDetail(
        year=row.year,
        # Use the published net worth and liability amounts so the cents reconcile.
        assets=round(round(row.total_net_worth, 2) + liabilities, 2),
        liabilities=liabilities,
        liquid_portfolio=round(row.liquid_net_worth, 2),
        rrsp_balance=round(rrsp_balance, 2),
        rrif_balance=round(rrif_balance, 2),
        lif_balance=round(row.lif_balance_primary + row.lif_balance_spouse, 2),
        tfsa_balance=round(row.tfsa_balance_primary + row.tfsa_balance_spouse, 2),
        non_reg_balance=round(row.non_reg_market_value, 2),
        rrsp_withdrawals=round(rrsp_withdrawals, 2),
        rrif_withdrawals=round(rrif_withdrawals, 2),
        lif_withdrawals=round(row.lif_withdrawal_primary + row.lif_withdrawal_spouse, 2),
        tfsa_withdrawals=round(row.tfsa_withdrawal_primary + row.tfsa_withdrawal_spouse, 2),
        non_reg_withdrawals=round(row.non_reg_withdrawal, 2),
        effective_tax_rate=row.total_taxes_and_clawbacks / income if income > 0.0 else None,
        gross_estate=round(estate.gross_estate_value, 2),
        terminal_taxes=round(estate.terminal_tax_bill, 2),
        after_tax_estate=round(estate.net_after_tax_estate, 2),
    )


def _run_projection(
    params: SimulationParameters,
    raw_constants: dict,
    market_path: list[MarketYear] | None = None,
    cash_share: float = 0.0,
    *,
    include_details: bool = False,
    stop_at_shortfall: bool = False,
) -> SimulationResult | list[PathYear]:
    """Use the same annual cash-flow and account rules for every market path."""
    prim = params.household.primary
    sp = params.household.spouse
    is_couple = params.household.marital_status == "COUPLE" and sp is not None

    current_age = prim.current_age
    life_expectancy = prim.life_expectancy_age
    n_years = len(market_path) if market_path is not None else max(1, life_expectancy - current_age + 1)
    base_calendar_year = raw_constants.get("base_tax_year", 2026)

    inflation = params.macro.general_inflation
    wage_growth = params.macro.wage_growth
    deterministic_rates = tuple(account_return_rates(params, None, 0.0))
    factor = partial_factor = 1.0
    previous_return = 0.0
    re_growth = params.macro.real_estate_appreciation

    # Initial state
    acc = params.accounts
    state = StatutoryAccountState(
        rrsp_balance=float(acc.rrsp),
        lif_balance=float(acc.lif),
        tfsa_balance=float(acc.tfsa),
        tfsa_room=float(acc.tfsa_room),
        rrsp_room=float(acc.rrsp_room),
        spouse_rrsp_balance=float(acc.spouse_rrsp) if is_couple else 0.0,
        spouse_lif_balance=float(acc.spouse_lif) if is_couple else 0.0,
        spouse_tfsa_balance=float(acc.spouse_tfsa) if is_couple else 0.0,
        spouse_tfsa_room=float(acc.spouse_tfsa_room) if is_couple else 0.0,
        non_reg_market_value=float(acc.non_reg_market_value),
        non_reg_acb=float(acc.non_reg_acb),
        primary_residence_value=float(acc.primary_residence_value),
        mortgage_balance=float(acc.mortgage_balance),
        secondary_property_value=float(acc.secondary_property_value),
        secondary_property_acb=float(acc.secondary_property_acb),
        has_downsized=False,
    )

    household_state = HouseholdProfile(
        marital_status=params.household.marital_status,
        primary=prim,
        spouse=sp,
        has_private_drug_insurance=params.household.has_private_drug_insurance,
        is_autonomous_senior=params.household.is_autonomous_senior,
        has_notarized_will=params.household.has_notarized_will,
    )

    yearly_rows: List[YearlyAuditRow] = []
    projection_details: list[ProjectionDetail] = []
    total_fed_tax = 0.0
    total_qc_tax = 0.0
    total_oas_clawback = 0.0
    total_after_tax_income = 0.0
    path_rows: list[PathYear] = []
    first_death_occurred = False

    for t in range(n_years):
        year = base_calendar_year + t
        age_p = current_age + t
        age_s = (sp.current_age + t) if is_couple and sp else None

        market = market_path[t] if market_path is not None else None
        if market is None:
            constants_t = TaxConstantsIndexed(raw_constants, inflation, t)
            rates = deterministic_rates
        else:
            constants_t = TaxConstantsIndexed(
                raw_constants, market.inflation, t, factor=factor, partial_cpi_factor=partial_factor,
            )
            rates = account_return_rates(params, market, cash_share)
            factor *= 1.0 + market.inflation
            partial_factor *= 1.0 + market.inflation * 0.5

        # Module 11: Survivor & First Death Rules
        # Triggered either by stress_first_death_age or reaching spouse life expectancy
        death_triggered_now = False
        if is_couple and not first_death_occurred:
            if params.strategy.stress_first_death_age and age_p >= params.strategy.stress_first_death_age:
                death_triggered_now = True
            elif sp and age_s >= sp.life_expectancy_age:
                death_triggered_now = True

        if death_triggered_now and not first_death_occurred:
            # First death occurs in year t
            first_death_occurred = True
            execute_spousal_rollover_first_death(state, survivor_is_primary=True)
            # Switch to single in year t+1
            household_state.marital_status = "SINGLE"
            household_state.spouse = None

        working_p = age_p < prim.retirement_age
        working_s = is_couple and not first_death_occurred and age_s < sp.retirement_age
        wage_factor = (1.0 + wage_growth) ** t
        emp_p = prim.earned_income_current * wage_factor if working_p else 0.0
        emp_s = sp.earned_income_current * wage_factor if working_s else 0.0

        limit_p = prim.annual_investment_contribution if working_p else None
        limit_s = sp.annual_investment_contribution if working_s else None
        contribution_limits = None
        if limit_p is not None or limit_s is not None:
            contribution_limits = (
                constants_t.scale(limit_p) if working_p else 0.0,
                constants_t.scale(limit_s) if working_s else 0.0,
            )

        spending_reduction = (
            params.spending.downturn_reduction_pct
            if market is not None and not working_p and previous_return < 0.0 else 0.0
        )

        # Government Pensions
        qpp_p = calculate_qpp_annual(prim, age_p, t, constants_t)
        qpp_s = (calculate_qpp_annual(sp, age_s, t, constants_t) if sp else 0.0) if is_couple and not first_death_occurred else 0.0

        # If death occurred, survivor combined QPP cap (Module 11.3)
        if first_death_occurred:
            # Survivor pension plus own pension capped at max QPP at 65
            max_qpp_cap = constants_t.qpp_max_annual_at_65
            qpp_p = min(qpp_p + (qpp_s * 0.60), max_qpp_cap)
            qpp_s = 0.0

        oas_p = calculate_oas_gross_annual(prim, age_p, t, constants_t)
        oas_s = (calculate_oas_gross_annual(sp, age_s, t, constants_t) if sp else 0.0) if is_couple and not first_death_occurred else 0.0

        db_p = calculate_db_pension_annual(prim, age_p, t, constants_t)
        db_s = (calculate_db_pension_annual(sp, age_s, t, constants_t) if sp else 0.0) if is_couple and not first_death_occurred else 0.0

        inflows_p = {
            "employment": emp_p,
            "qpp": qpp_p,
            "oas_gross": oas_p,
            "db_pension": db_p,
        }
        inflows_s = {
            "employment": emp_s,
            "qpp": qpp_s,
            "oas_gross": oas_s,
            "db_pension": db_s,
        }

        # Solve annual cash flow and tax convergence
        cf = solve_annual_cash_flow(
            year_t=year,
            t=t,
            age_primary=age_p,
            age_spouse=age_s if is_couple and not first_death_occurred else None,
            household=household_state,
            state=state,
            spending=params.spending,
            strategy=params.strategy,
            lumpy_events=params.lumpy_events,
            inflows_primary=inflows_p,
            inflows_spouse=inflows_s,
            constants=constants_t,
            accounts=acc,
            spending_reduction=spending_reduction,
            contribution_limits=contribution_limits,
            rrsp_contribution_limit=constants_t.scale(prim.annual_rrsp_contribution) if working_p and age_p < 71 else 0.0,
        )

        # Cash flow happens before market growth. Rebalance each account
        # to its own allocation for the year's return.
        liquid_nw = market_change = invested_balance = 0.0
        for (account, balance_attr), rate in zip(INVESTMENT_ACCOUNTS.items(), rates):
            balance = getattr(state, balance_attr)
            change = balance * rate
            next_balance = balance + change
            setattr(state, balance_attr, next_balance)
            liquid_nw += next_balance
            market_change += change
            if account == "non_reg":
                market_change += balance * (acc.interest_yield + acc.eligible_dividend_yield)
            invested_balance += balance
        previous_return = market_change / invested_balance if invested_balance > 0.0 else 0.0

        path_rows.append(PathYear(year, age_p, constants_t.factor, cf["cash_gap"], liquid_nw))
        if stop_at_shortfall and path_rows[-1].has_shortfall:
            return path_rows

        # Real estate
        state.primary_residence_value, state.mortgage_balance, state.secondary_property_value = process_real_estate_year(
            state.primary_residence_value,
            state.mortgage_balance,
            acc.mortgage_rate,
            acc.annual_mortgage_payment,
            state.secondary_property_value,
            re_growth,
        )

        if market_path is not None:
            continue

        tax_p = cf["tax_res_p"]
        tax_s = cf["tax_res_s"]

        fed_tax_p = tax_p.net_federal_tax if tax_p else 0.0
        fed_tax_s = tax_s.net_federal_tax if tax_s else 0.0
        qc_tax_p = tax_p.net_quebec_tax if tax_p else 0.0
        qc_tax_s = tax_s.net_quebec_tax if tax_s else 0.0
        claw_p = tax_p.oas_clawback if tax_p else 0.0
        claw_s = tax_s.oas_clawback if tax_s else 0.0
        home_supp = (tax_p.home_support_credit if tax_p else 0.0) + (tax_s.home_support_credit if tax_s else 0.0)
        ramq = (tax_p.ramq_premium if tax_p else 0.0) + (tax_s.ramq_premium if tax_s else 0.0)

        tot_tax_year = fed_tax_p + fed_tax_s + qc_tax_p + qc_tax_s + claw_p + claw_s

        total_fed_tax += (fed_tax_p + fed_tax_s)
        total_qc_tax += (qc_tax_p + qc_tax_s)
        total_oas_clawback += (claw_p + claw_s)
        total_after_tax_income += cf["net_cash_available"]

        total_nw = (
            liquid_nw
            + state.primary_residence_value - state.mortgage_balance
            + state.secondary_property_value
        )

        row = YearlyAuditRow(
            year=year,
            t=t,
            age_primary=age_p,
            age_spouse=age_s if is_couple and not first_death_occurred else None,
            employment_income=emp_p + emp_s,
            qpp_primary=qpp_p,
            qpp_spouse=qpp_s,
            oas_gross_primary=oas_p,
            oas_gross_spouse=oas_s,
            gis_primary=cf["gis_primary"],
            gis_spouse=cf["gis_spouse"],
            db_pension_primary=db_p,
            db_pension_spouse=db_s,
            non_reg_interest=cf["non_reg_interest"],
            non_reg_dividends=cf["non_reg_dividends"],
            lumpy_inflows=cf["tax_free_lumpy"] + cf["taxable_lumpy"],
            rrsp_withdrawal_primary=cf["reg_withdrawn_p"],
            rrsp_withdrawal_spouse=cf["reg_withdrawn_s"],
            lif_withdrawal_primary=cf["lif_withdrawn_p"],
            lif_withdrawal_spouse=cf["lif_withdrawn_s"],
            non_reg_withdrawal=cf["non_reg_withdrawn"],
            non_reg_capital_gain=cf["non_reg_cap_gain"],
            tfsa_withdrawal_primary=cf["tfsa_withdrawn_p"],
            tfsa_withdrawal_spouse=cf["tfsa_withdrawn_s"],
            total_income_primary=tax_p.total_income if tax_p else 0.0,
            total_income_spouse=tax_s.total_income if tax_s else 0.0,
            taxable_income_primary=tax_p.taxable_income if tax_p else 0.0,
            taxable_income_spouse=tax_s.taxable_income if tax_s else 0.0,
            federal_tax_primary=fed_tax_p,
            federal_tax_spouse=fed_tax_s,
            quebec_tax_primary=qc_tax_p,
            quebec_tax_spouse=qc_tax_s,
            oas_clawback_primary=claw_p,
            oas_clawback_spouse=claw_s,
            home_support_credit_qc=home_supp,
            ramq_premium_qc=ramq,
            total_taxes_and_clawbacks=tot_tax_year,
            target_after_tax_spending=cf["target_spending"],
            actual_after_tax_cash=cf["net_cash_available"],
            cash_gap=cf["cash_gap"],
            rrsp_balance_primary=state.rrsp_balance,
            rrsp_balance_spouse=state.spouse_rrsp_balance,
            lif_balance_primary=state.lif_balance,
            lif_balance_spouse=state.spouse_lif_balance,
            tfsa_balance_primary=state.tfsa_balance,
            tfsa_balance_spouse=state.spouse_tfsa_balance,
            non_reg_market_value=state.non_reg_market_value,
            non_reg_acb=state.non_reg_acb,
            primary_residence_value=state.primary_residence_value,
            mortgage_balance=state.mortgage_balance,
            secondary_property_value=state.secondary_property_value,
            total_net_worth=total_nw,
            liquid_net_worth=liquid_nw,
        )
        yearly_rows.append(row)
        if include_details and t < n_years - 1:
            estate = compute_terminal_estate(
                age=age_p,
                state=state,
                household=household_state,
                accounts_cfg=acc,
                strategy=params.strategy,
                constants=constants_t,
            )
            projection_details.append(_build_projection_detail(row, estate))

    if market_path is not None:
        return path_rows

    # Final year estate calculation (Module 6)
    constants_final = TaxConstantsIndexed(raw_constants, inflation, n_years - 1)
    terminal_res = compute_terminal_estate(
        age=yearly_rows[-1].age_primary,
        state=state,
        household=household_state,
        accounts_cfg=acc,
        strategy=params.strategy,
        constants=constants_final,
    )
    if include_details:
        projection_details.append(_build_projection_detail(yearly_rows[-1], terminal_res))

    shortfall = summarize_shortfall(path_rows)
    depletion = first_depletion(path_rows)
    avg_monthly_income = (total_after_tax_income / float(n_years * 12)) if n_years > 0 else 0.0

    scorecard = ExecutiveScorecard(
        plan_success=shortfall is None,
        shortfall_age=shortfall["first_age"] if shortfall else None,
        first_depletion_age=depletion.age if depletion else None,
        first_depletion_year=depletion.year if depletion else None,
        shortfall=shortfall,
        average_monthly_after_tax_income=round(avg_monthly_income, 2),
        total_lifetime_taxes_paid=round(total_fed_tax + total_qc_tax + total_oas_clawback, 2),
        total_federal_tax_paid=round(total_fed_tax, 2),
        total_quebec_tax_paid=round(total_qc_tax, 2),
        total_oas_clawback=round(total_oas_clawback, 2),
        net_after_tax_estate=round(terminal_res.net_after_tax_estate, 2),
        gross_estate_value=round(terminal_res.gross_estate_value, 2),
        terminal_tax_bill=round(terminal_res.terminal_tax_bill, 2),
        estate_liquidity_warning=terminal_res.estate_liquidity_warning,
    )

    return SimulationResult(scorecard=scorecard, yearly_rows=yearly_rows, projection_details=projection_details)


def run_retirement_simulation(
    params: SimulationParameters,
    include_comparison: bool = True,
    include_monte_carlo: bool = True,
) -> Dict[str, any]:
    """
    Main engine API entry point.
    Runs baseline and optionally optimized scenario, plus Monte Carlo.
    """
    raw_constants = load_raw_tax_constants()

    # 1. Primary simulation run
    projection = _run_projection(params, raw_constants, include_details=True)
    yearly_rows = projection.yearly_rows
    scorecard = projection.scorecard

    comparison_data = None
    if include_comparison:
        baseline = replace(params.strategy, mode="STANDARD", withdrawal_priority="STANDARD")
        meltdown = replace(params.strategy, mode="RRSP_MELTDOWN", withdrawal_priority="CLAWBACK_SHIELD")
        base_rows, base_scorecard = (
            (yearly_rows, scorecard) if baseline == params.strategy
            else run_deterministic_projection(replace(params, strategy=baseline), raw_constants)
        )
        opt_rows, opt_scorecard = (
            (yearly_rows, scorecard) if meltdown == params.strategy
            else run_deterministic_projection(replace(params, strategy=meltdown), raw_constants)
        )

        taxes_saved = base_scorecard.total_lifetime_taxes_paid - opt_scorecard.total_lifetime_taxes_paid
        estate_delta = opt_scorecard.net_after_tax_estate - base_scorecard.net_after_tax_estate

        comparison_data = {
            "baseline_lifetime_taxes": base_scorecard.total_lifetime_taxes_paid,
            "baseline_final_estate": base_scorecard.net_after_tax_estate,
            "optimized_lifetime_taxes": opt_scorecard.total_lifetime_taxes_paid,
            "optimized_final_estate": opt_scorecard.net_after_tax_estate,
            "taxes_saved": round(taxes_saved, 2),
            "final_estate_delta": round(estate_delta, 2),
            "target_taxable_ceiling_type": meltdown.target_taxable_ceiling_type,
            "baseline_shortfall_age": base_scorecard.shortfall_age,
            "meltdown_shortfall_age": opt_scorecard.shortfall_age,
            "withdrawal_schedule": [
                {
                    "year": base.year,
                    "age": base.age_primary,
                    "baseline_registered_withdrawals": round(
                        base.rrsp_withdrawal_primary + base.rrsp_withdrawal_spouse
                        + base.lif_withdrawal_primary + base.lif_withdrawal_spouse, 2,
                    ),
                    "meltdown_registered_withdrawals": round(
                        opt.rrsp_withdrawal_primary + opt.rrsp_withdrawal_spouse
                        + opt.lif_withdrawal_primary + opt.lif_withdrawal_spouse, 2,
                    ),
                }
                for base, opt in zip(base_rows, opt_rows)
            ],
        }

    mc_result = None
    if include_monte_carlo:
        from .monte_carlo import run_monte_carlo_simulation

        mc = run_monte_carlo_simulation(params, yearly_rows, raw_constants=raw_constants)
        mc_result = asdict(mc)

    # Format cash-flow chart series
    cash_flow_series = {
        "labels": [f"{r.year} (Age {r.age_primary})" for r in yearly_rows],
        "investment_income": [round(r.non_reg_interest + r.non_reg_dividends, 2) for r in yearly_rows],
        "other_inflows": [round(r.lumpy_inflows, 2) for r in yearly_rows],
        "qpp": [round(r.qpp_primary + r.qpp_spouse, 2) for r in yearly_rows],
        "oas_gis": [round(r.oas_gross_primary + r.oas_gross_spouse + r.gis_primary + r.gis_spouse, 2) for r in yearly_rows],
        "db_pension": [round(r.db_pension_primary + r.db_pension_spouse, 2) for r in yearly_rows],
        "registered_withdrawals": [round(r.rrsp_withdrawal_primary + r.rrsp_withdrawal_spouse + r.lif_withdrawal_primary + r.lif_withdrawal_spouse, 2) for r in yearly_rows],
        "non_registered_withdrawals": [round(r.non_reg_withdrawal, 2) for r in yearly_rows],
        "tfsa_withdrawals": [round(r.tfsa_withdrawal_primary + r.tfsa_withdrawal_spouse, 2) for r in yearly_rows],
        "target_spending": [round(r.target_after_tax_spending, 2) for r in yearly_rows],
        "taxes_and_clawbacks": [round(r.total_taxes_and_clawbacks, 2) for r in yearly_rows],
        "net_worth": [round(r.total_net_worth, 2) for r in yearly_rows],
    }

    # Format audit table rows
    audit_table = [
        {
            "year": r.year,
            "age_primary": r.age_primary,
            "age_spouse": r.age_spouse,
            "employment_income": round(r.employment_income, 2),
            "qpp": round(r.qpp_primary + r.qpp_spouse, 2),
            "oas_gis": round(r.oas_gross_primary + r.oas_gross_spouse + r.gis_primary + r.gis_spouse, 2),
            "db_pension": round(r.db_pension_primary + r.db_pension_spouse, 2),
            "registered_withdrawals": round(
                r.rrsp_withdrawal_primary + r.rrsp_withdrawal_spouse + r.lif_withdrawal_primary + r.lif_withdrawal_spouse, 2,
            ),
            "non_reg_withdrawals": round(r.non_reg_withdrawal, 2),
            "tfsa_withdrawals": round(r.tfsa_withdrawal_primary + r.tfsa_withdrawal_spouse, 2),
            "federal_tax": round(r.federal_tax_primary + r.federal_tax_spouse, 2),
            "quebec_tax": round(r.quebec_tax_primary + r.quebec_tax_spouse, 2),
            "oas_clawback": round(r.oas_clawback_primary + r.oas_clawback_spouse, 2),
            "home_support_credit": round(r.home_support_credit_qc, 2),
            "total_tax_and_clawback": round(r.total_taxes_and_clawbacks, 2),
            "target_spending": round(r.target_after_tax_spending, 2),
            "actual_after_tax_cash": round(r.actual_after_tax_cash, 2),
            "cash_gap": round(r.cash_gap, 2),
            "rrsp_balance": round(r.rrsp_balance_primary + r.rrsp_balance_spouse, 2),
            "tfsa_balance": round(r.tfsa_balance_primary + r.tfsa_balance_spouse, 2),
            "non_reg_mv": round(r.non_reg_market_value, 2),
            "non_reg_acb": round(r.non_reg_acb, 2),
            "real_estate_net": round(r.primary_residence_value - r.mortgage_balance + r.secondary_property_value, 2),
            "total_net_worth": round(r.total_net_worth, 2),
        }
        for r in yearly_rows
    ]

    return {
        "scorecard": {
            "plan_success": scorecard.plan_success,
            "shortfall_age": scorecard.shortfall_age,
            "shortfall": scorecard.shortfall,
            "first_depletion_age": scorecard.first_depletion_age,
            "first_depletion_year": scorecard.first_depletion_year,
            "average_monthly_after_tax_income": scorecard.average_monthly_after_tax_income,
            "total_lifetime_taxes_paid": scorecard.total_lifetime_taxes_paid,
            "total_federal_tax_paid": scorecard.total_federal_tax_paid,
            "total_quebec_tax_paid": scorecard.total_quebec_tax_paid,
            "total_oas_clawback": scorecard.total_oas_clawback,
            "net_after_tax_estate": scorecard.net_after_tax_estate,
            "gross_estate_value": scorecard.gross_estate_value,
            "terminal_tax_bill": scorecard.terminal_tax_bill,
            "estate_liquidity_warning": scorecard.estate_liquidity_warning,
        },
        "comparison": comparison_data,
        "cash_flow_series": cash_flow_series,
        "audit_table": audit_table,
        "projection_details": [asdict(detail) for detail in projection.projection_details],
        "monte_carlo": mc_result,
    }


def export_audit_csv_string(audit_table: List[dict]) -> str:
    """
    Module 7.4: Exports year-by-year audit table to CSV format.
    """
    output = io.StringIO()
    if not audit_table:
        return ""

    fieldnames = list(audit_table[0].keys())
    writer = csv.DictWriter(output, fieldnames=fieldnames)
    writer.writeheader()
    for row in audit_table:
        writer.writerow(row)

    return output.getvalue()

