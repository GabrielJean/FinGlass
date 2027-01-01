from typing import List, Optional, Tuple
from .config import TaxConstantsIndexed
from .models import (
    AccountBalances,
    HouseholdProfile,
    LumpyEvent,
    SpendingProfile,
    StrategyConfig,
)
from .accounts import (
    StatutoryAccountState,
    calculate_rrif_minimum,
    calculate_lif_minimum,
    sell_non_registered,
    deposit_non_registered,
)
from .pensions import calculate_gis_annual
from .tax import (
    calculate_individual_tax,
    optimize_pension_income_splitting,
)


def get_lumpy_cash_flows_for_year(
    lumpy_events: List[LumpyEvent],
    age: int,
    constants: TaxConstantsIndexed,
) -> Tuple[float, float, float]:
    """
    Module 8: Irregular / Lumpy Cash-Flow Ledger
    Returns: (tax_free_inflows, taxable_inflows, lumpy_outflows)
    """
    tax_free_inflows = 0.0
    taxable_inflows = 0.0
    lumpy_outflows = 0.0

    for ev in lumpy_events:
        applies = False
        if ev.recurrence == "ONE_TIME":
            if ev.target_age is not None and ev.target_age == age:
                applies = True
        elif ev.recurrence == "RECURRING_INTERVAL":
            s_age = ev.start_age or 0
            e_age = ev.end_age or 100
            interval = ev.interval_years or 1
            if s_age <= age <= e_age:
                if (age - s_age) % interval == 0:
                    applies = True

        if applies:
            indexed_amt = ev.amount * constants.factor
            if ev.type == "INFLOW_TAX_FREE":
                tax_free_inflows += indexed_amt
            elif ev.type == "INFLOW_TAXABLE":
                taxable_inflows += indexed_amt
            elif ev.type in ("OUTFLOW_EXPENSE", "OUTFLOW_GIFT"):
                lumpy_outflows += indexed_amt

    return tax_free_inflows, taxable_inflows, lumpy_outflows


def calculate_target_after_tax_spending(
    spending: SpendingProfile,
    age: int,
    lumpy_outflows: float,
    has_rpa_transition: bool,
    constants: TaxConstantsIndexed,
) -> Tuple[float, float]:
    """
    Module 5.1 & Module 9.1: Target after-tax spending across three phases + RPA + lumpy outflows.
    Returns: (target_after_tax_spending, home_care_expenses_for_credit)
    """
    # Three-phase curve in base 2026 dollars
    if age < 75:
        base_spending = spending.go_go_spending
    elif age < 85:
        base_spending = spending.slow_go_spending
    else:
        base_spending = spending.no_go_spending

    care_expenses = 0.0

    # RPA Transition
    if has_rpa_transition and spending.rpa_transition_age and age >= spending.rpa_transition_age:
        annual_rpa = spending.monthly_rpa_rent * 12.0
        # In RPA, housing/food costs shift to RPA rent
        base_spending = max(base_spending, annual_rpa)
        care_expenses = annual_rpa * spending.rpa_care_portion_pct * constants.factor

    # Total real spending scaled by inflation factor
    total_spending = (base_spending * constants.factor) + lumpy_outflows
    return total_spending, care_expenses


def solve_annual_cash_flow(
    year_t: int,
    t: int,
    age_primary: int,
    age_spouse: Optional[int],
    household: HouseholdProfile,
    state: StatutoryAccountState,
    spending: SpendingProfile,
    strategy: StrategyConfig,
    lumpy_events: List[LumpyEvent],
    inflows_primary: dict,
    inflows_spouse: dict,
    constants: TaxConstantsIndexed,
    *,
    accounts: AccountBalances | None = None,
    spending_reduction: float = 0.0,
    contribution_limits: tuple[float | None, float | None] | None = None,
    rrsp_contribution_limit: float = 0.0,
) -> dict:
    """
    Module 5.2: Annual Cash-Flow Solver & RRSP Meltdown Fixed-Point Loop
    """
    is_couple = household.marital_status == "COUPLE" and age_spouse is not None

    # Check downsizing event
    if spending.rpa_transition_age and age_primary >= spending.rpa_transition_age and not state.has_downsized:
        # Trigger sale of primary residence
        if state.primary_residence_value > 0:
            costs = state.primary_residence_value * 0.05
            net_proceeds = max(0.0, state.primary_residence_value - costs - state.mortgage_balance)
            state.primary_residence_value = 0.0
            state.mortgage_balance = 0.0
            state.has_downsized = True

            # Deposit into TFSA first up to room, remainder to non-reg
            if net_proceeds > 0:
                tfsa_dep = min(net_proceeds, state.tfsa_room)
                state.tfsa_balance += tfsa_dep
                state.tfsa_room = max(0.0, state.tfsa_room - tfsa_dep)
                rem_dep = net_proceeds - tfsa_dep
                if rem_dep > 0:
                    state.non_reg_market_value, state.non_reg_acb = deposit_non_registered(
                        state.non_reg_market_value, state.non_reg_acb, rem_dep
                    )

    # Lumpy cash flows
    tax_free_lumpy, taxable_lumpy, lumpy_outflows = get_lumpy_cash_flows_for_year(
        lumpy_events, age_primary, constants
    )

    # Target spending
    has_rpa = bool(spending.rpa_transition_age and age_primary >= spending.rpa_transition_age)
    target_spending, home_care_expenses = calculate_target_after_tax_spending(
        spending, age_primary, lumpy_outflows, has_rpa, constants
    )

    # Keep scheduled expenses and the RPA rent floor fully funded.
    protected_spending = lumpy_outflows + (spending.monthly_rpa_rent * 12 * constants.factor if has_rpa else 0.0)
    target_spending = max(protected_spending, target_spending - (target_spending - lumpy_outflows) * spending_reduction)

    # Step 1: Forced Inflows
    emp_p = inflows_primary.get("employment", 0.0)
    emp_s = inflows_spouse.get("employment", 0.0) if is_couple else 0.0

    qpp_p = inflows_primary.get("qpp", 0.0)
    qpp_s = inflows_spouse.get("qpp", 0.0) if is_couple else 0.0

    oas_p = inflows_primary.get("oas_gross", 0.0)
    oas_s = inflows_spouse.get("oas_gross", 0.0) if is_couple else 0.0

    db_p = inflows_primary.get("db_pension", 0.0)
    db_s = inflows_spouse.get("db_pension", 0.0) if is_couple else 0.0

    # Non-registered annual yields
    accounts = accounts if accounts is not None else AccountBalances()
    non_reg_interest = state.non_reg_market_value * accounts.interest_yield
    non_reg_dividends = state.non_reg_market_value * accounts.eligible_dividend_yield

    # Mandatory RRIF and LIF minimum withdrawals
    rrif_min_p = calculate_rrif_minimum(state.rrsp_balance, age_primary, constants)
    lif_min_p = calculate_lif_minimum(state.lif_balance, age_primary, constants)

    rrif_min_s = calculate_rrif_minimum(state.spouse_rrsp_balance, age_spouse, constants) if is_couple else 0.0
    lif_min_s = calculate_lif_minimum(state.spouse_lif_balance, age_spouse, constants) if is_couple else 0.0

    # Track withdrawals
    reg_withdrawn_p = rrif_min_p + lif_min_p
    reg_withdrawn_s = rrif_min_s + lif_min_s
    non_reg_withdrawn = 0.0
    non_reg_cap_gain = 0.0
    tfsa_withdrawn_p = 0.0
    tfsa_withdrawn_s = 0.0

    # Step 2: RRSP Meltdown Strategy Overlay
    if strategy.mode == "RRSP_MELTDOWN":
        if strategy.target_taxable_ceiling_type == "OAS_CLAWBACK":
            ceiling = constants.oas_clawback_threshold
        else:  # "BRACKET_2"
            ceiling = constants.quebec_brackets[0][0]  # bottom of 2nd bracket ($54,345 indexed)

        forced_inc_p = emp_p + qpp_p + oas_p + db_p + reg_withdrawn_p + non_reg_interest + (non_reg_dividends * 1.38)
        if forced_inc_p < ceiling:
            top_up_room = ceiling - forced_inc_p
            available_reg = state.rrsp_balance + state.lif_balance - reg_withdrawn_p
            extra_reg = min(max(0.0, available_reg), top_up_room)
            reg_withdrawn_p += extra_reg

    # Recalculate taxes and benefits after each change to requested withdrawals.
    tax_res_p = None
    tax_res_s = None
    cash_gap = 0.0
    rrsp_contribution = 0.0
    primary_share = emp_p / (emp_p + emp_s) if emp_p + emp_s > 0.0 else 0.0
    rrsp_limit = min(rrsp_contribution_limit, state.rrsp_room)
    if contribution_limits is not None and contribution_limits[0] is not None:
        rrsp_limit = min(rrsp_limit, contribution_limits[0])

    gis_income = 0.0
    if oas_p > 0 or oas_s > 0:
        gis = constants.raw["federal"]["gis"]
        full = gis["employment_exemption_full"]
        partial = gis["employment_exemption_partial"]
        counted_employment = sum(
            max(0.0, earnings - full) - min(partial, max(0.0, earnings - full)) * 0.50
            for earnings in (emp_p, emp_s)
        )
        gis_income = (
            counted_employment + qpp_p + qpp_s + db_p + db_s + non_reg_interest
            + non_reg_dividends * constants.federal_dividend_gross_up + taxable_lumpy
        )

    tolerance = constants.factor
    for iteration in range(31):
        # Taxable capital gains inclusion
        inc_rate = strategy.capital_gains_inclusion_rate
        taxable_cg = max(0.0, non_reg_cap_gain) * inc_rate
        gis_tested_income = gis_income + reg_withdrawn_p + reg_withdrawn_s + taxable_cg - rrsp_contribution
        gis_p = calculate_gis_annual(
            age_primary, gis_tested_income, constants,
            partner_receives_oas=(oas_s > 0) if is_couple else None,
        ) if oas_p > 0 else 0.0
        gis_s = calculate_gis_annual(
            age_spouse, gis_tested_income, constants, partner_receives_oas=oas_p > 0,
        ) if oas_s > 0 else 0.0

        p_tax_input = {
            "age": age_primary,
            "earned_income": emp_p,
            "qpp": qpp_p,
            "oas_gross": oas_p,
            "db_pension": db_p,
            "rrif_lif_withdrawals": reg_withdrawn_p,
            "interest": non_reg_interest,
            "eligible_dividends": non_reg_dividends,
            "taxable_capital_gains": taxable_cg,
            "other_taxable_income": taxable_lumpy,
            "rrsp_deduction": rrsp_contribution,
            "medical_expenses": 0.0,
            "has_private_drug_insurance": household.has_private_drug_insurance,
            "is_autonomous_senior": household.is_autonomous_senior,
            "home_care_expenses": home_care_expenses,
        }

        if is_couple:
            s_tax_input = {
                "age": age_spouse,
                "earned_income": emp_s,
                "qpp": qpp_s,
                "oas_gross": oas_s,
                "db_pension": db_s,
                "rrif_lif_withdrawals": reg_withdrawn_s,
                "interest": 0.0,
                "eligible_dividends": 0.0,
                "taxable_capital_gains": 0.0,
                "rrsp_deduction": 0.0,
                "medical_expenses": 0.0,
                "has_private_drug_insurance": household.has_private_drug_insurance,
                "is_autonomous_senior": household.is_autonomous_senior,
                "home_care_expenses": 0.0,
            }

            if strategy.enable_pension_splitting and (
                db_p > 0 or db_s > 0
                or (age_primary >= 65 and reg_withdrawn_p > 0)
                or (age_spouse >= 65 and reg_withdrawn_s > 0)
            ):
                _, tax_res_p, tax_res_s = optimize_pension_income_splitting(
                    p_tax_input, s_tax_input, constants
                )
            else:
                fam_inc = (
                    emp_p + emp_s + db_p + db_s + qpp_p + qpp_s + oas_p + oas_s
                    + reg_withdrawn_p + reg_withdrawn_s + non_reg_interest
                    + non_reg_dividends * constants.federal_dividend_gross_up + taxable_cg + taxable_lumpy - rrsp_contribution
                )
                tax_res_p = calculate_individual_tax(
                    family_net_income=fam_inc, is_couple=True, constants=constants, **p_tax_input
                )
                tax_res_s = calculate_individual_tax(
                    family_net_income=fam_inc, is_couple=True, constants=constants, **s_tax_input
                )
            total_tax_and_clawback = tax_res_p.total_tax_and_clawback + tax_res_s.total_tax_and_clawback
        else:
            tax_res_p = calculate_individual_tax(
                family_net_income=(
                    emp_p + db_p + qpp_p + oas_p + reg_withdrawn_p + non_reg_interest
                    + non_reg_dividends * constants.federal_dividend_gross_up + taxable_cg + taxable_lumpy - rrsp_contribution
                ),
                is_couple=False,
                constants=constants,
                **p_tax_input,
            )
            total_tax_and_clawback = tax_res_p.total_tax_and_clawback

        # Net cash available
        total_gross_inflows = (
            emp_p + emp_s
            + qpp_p + qpp_s
            + oas_p + oas_s
            + gis_p + gis_s
            + db_p + db_s
            + non_reg_interest + non_reg_dividends
            + reg_withdrawn_p + reg_withdrawn_s
            + non_reg_withdrawn
            + tfsa_withdrawn_p + tfsa_withdrawn_s
            + tax_free_lumpy + taxable_lumpy
        )

        net_cash_available = total_gross_inflows - total_tax_and_clawback
        cash_gap = target_spending - net_cash_available + rrsp_contribution

        # Fund planned RRSP savings only from surplus available before claiming the deduction.
        if iteration == 0 and rrsp_limit > 0.0 and cash_gap < -tolerance:
            rrsp_contribution = min(rrsp_limit, -cash_gap * primary_share)
            if rrsp_contribution > 0.0:
                continue

        if cash_gap <= tolerance or iteration == 30:
            break

        # A gross dollar drawn closes at most one dollar of the gap. Re-evaluate
        # before drawing again, since taxable withdrawals can reduce benefits.
        non_reg_draw = min(max(0.0, state.non_reg_market_value - non_reg_withdrawn), cash_gap)
        non_reg_withdrawn += non_reg_draw
        if non_reg_draw > 0:
            non_reg_cap_gain = non_reg_withdrawn * (1.0 - state.non_reg_acb / state.non_reg_market_value)
        remaining = cash_gap - non_reg_draw

        available_reg_p = max(0.0, state.rrsp_balance + state.lif_balance - reg_withdrawn_p)
        available_reg_s = max(0.0, state.spouse_rrsp_balance + state.spouse_lif_balance - reg_withdrawn_s) if is_couple else 0.0
        available_tfsa_p = max(0.0, state.tfsa_balance - tfsa_withdrawn_p)
        available_tfsa_s = max(0.0, state.spouse_tfsa_balance - tfsa_withdrawn_s) if is_couple else 0.0

        if strategy.withdrawal_priority == "CLAWBACK_SHIELD":
            headroom_p = max(0.0, constants.oas_clawback_threshold - tax_res_p.net_world_income)
            headroom_s = max(0.0, constants.oas_clawback_threshold - tax_res_s.net_world_income) if is_couple else 0.0
            draw_order = (
                ("reg_p", min(available_reg_p, headroom_p)),
                ("reg_s", min(available_reg_s, headroom_s)),
                ("tfsa_p", available_tfsa_p),
                ("tfsa_s", available_tfsa_s),
                ("reg_p", max(0.0, available_reg_p - headroom_p)),
                ("reg_s", max(0.0, available_reg_s - headroom_s)),
            )
        else:
            draw_order = (
                ("reg_p", available_reg_p), ("reg_s", available_reg_s),
                ("tfsa_p", available_tfsa_p), ("tfsa_s", available_tfsa_s),
            )

        draws = {"reg_p": 0.0, "reg_s": 0.0, "tfsa_p": 0.0, "tfsa_s": 0.0}
        for account, available in draw_order:
            draw = min(available, remaining)
            draws[account] += draw
            remaining -= draw
            if remaining <= 0:
                break
        if remaining == cash_gap:
            break
        reg_withdrawn_p += draws["reg_p"]
        reg_withdrawn_s += draws["reg_s"]
        tfsa_withdrawn_p += draws["tfsa_p"]
        tfsa_withdrawn_s += draws["tfsa_s"]

    # Take each mandatory LIF amount from the LIF itself. Discretionary
    # registered withdrawals use the RRSP first.
    rrsp_draw_p = min(state.rrsp_balance, max(0.0, reg_withdrawn_p - lif_min_p))
    lif_draw_p = reg_withdrawn_p - rrsp_draw_p
    state.rrsp_balance = max(0.0, state.rrsp_balance - rrsp_draw_p)
    state.lif_balance = max(0.0, state.lif_balance - lif_draw_p)
    rrsp_draw_s = min(state.spouse_rrsp_balance, max(0.0, reg_withdrawn_s - lif_min_s))
    lif_draw_s = reg_withdrawn_s - rrsp_draw_s
    if is_couple:
        state.spouse_rrsp_balance = max(0.0, state.spouse_rrsp_balance - rrsp_draw_s)
        state.spouse_lif_balance = max(0.0, state.spouse_lif_balance - lif_draw_s)

    # Non-registered
    if non_reg_withdrawn > 0:
        _, _, state.non_reg_acb = sell_non_registered(
            state.non_reg_market_value, state.non_reg_acb, non_reg_withdrawn
        )
        state.non_reg_market_value = max(0.0, state.non_reg_market_value - non_reg_withdrawn)

    # TFSA
    if tfsa_withdrawn_p > 0:
        state.tfsa_balance = max(0.0, state.tfsa_balance - tfsa_withdrawn_p)
    if is_couple and tfsa_withdrawn_s > 0:
        state.spouse_tfsa_balance = max(0.0, state.spouse_tfsa_balance - tfsa_withdrawn_s)

    state.rrsp_balance += rrsp_contribution
    state.rrsp_room -= rrsp_contribution
    if cash_gap < -tolerance:
        surplus = -cash_gap + rrsp_contribution
        if contribution_limits is None:
            saved_primary, saved_spouse = surplus - rrsp_contribution, 0.0
        else:
            primary_limit, spouse_limit = contribution_limits
            primary_surplus = surplus * primary_share
            spouse_surplus = surplus - primary_surplus if emp_p + emp_s > 0.0 else 0.0
            saved_primary = (primary_surplus if primary_limit is None else min(primary_limit, primary_surplus)) - rrsp_contribution
            saved_spouse = spouse_surplus if spouse_limit is None else min(spouse_limit, spouse_surplus)
        tfsa_deposit = min(saved_primary, state.tfsa_room)
        spouse_tfsa_deposit = min(saved_spouse, state.spouse_tfsa_room)
        state.tfsa_balance += tfsa_deposit
        state.tfsa_room -= tfsa_deposit
        state.spouse_tfsa_balance += spouse_tfsa_deposit
        state.spouse_tfsa_room -= spouse_tfsa_deposit
        state.non_reg_market_value, state.non_reg_acb = deposit_non_registered(
            state.non_reg_market_value, state.non_reg_acb,
            saved_primary + saved_spouse - tfsa_deposit - spouse_tfsa_deposit,
        )

    # Restore TFSA room on Jan 1 of next year
    state.tfsa_room += tfsa_withdrawn_p + constants.next_year_tfsa_annual_limit
    if is_couple:
        state.spouse_tfsa_room += tfsa_withdrawn_s + constants.next_year_tfsa_annual_limit

    return {
        "reg_withdrawn_p": rrsp_draw_p,
        "reg_withdrawn_s": rrsp_draw_s,
        "lif_withdrawn_p": lif_draw_p,
        "lif_withdrawn_s": lif_draw_s,
        "gis_primary": gis_p,
        "gis_spouse": gis_s,
        "non_reg_withdrawn": non_reg_withdrawn,
        "non_reg_cap_gain": non_reg_cap_gain,
        "tfsa_withdrawn_p": tfsa_withdrawn_p,
        "tfsa_withdrawn_s": tfsa_withdrawn_s,
        "tax_res_p": tax_res_p,
        "tax_res_s": tax_res_s,
        "target_spending": target_spending,
        "net_cash_available": net_cash_available,
        "cash_gap": target_spending - net_cash_available,
        "home_care_expenses": home_care_expenses,
        "tax_free_lumpy": tax_free_lumpy,
        "taxable_lumpy": taxable_lumpy,
        "non_reg_interest": non_reg_interest,
        "non_reg_dividends": non_reg_dividends,
    }

