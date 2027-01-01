from core.services.financial_calendar import financial_today
from django.contrib.auth import get_user_model
from django.test import TestCase

from core.models import RetirementPlan
from core.retirement import (
    load_raw_tax_constants,
    TaxConstantsIndexed,
    PersonProfile,
    HouseholdProfile,
    AccountBalances,
    AssetAllocation,
    MacroAssumptions,
    SpendingProfile,
    StrategyConfig,
    SimulationParameters,
    calculate_qpp_annual,
    calculate_oas_gross_annual,
    calculate_gis_annual,
    calculate_db_pension_annual,
    calculate_individual_tax,
    optimize_pension_income_splitting,
    run_retirement_simulation,
    run_deterministic_projection,
    export_audit_csv_string,
    LumpyEvent,
    StatutoryAccountState,
    compute_terminal_estate,
    execute_spousal_rollover_first_death,
)
from core.retirement.engine import _run_projection
from core.retirement.market import MarketYear, summarize_shortfall
from core.retirement.monte_carlo import box_muller_normal, run_monte_carlo_simulation


class RetirementEngineTests(TestCase):
    def setUp(self):
        self.raw_constants = load_raw_tax_constants()
        self.constants_0 = TaxConstantsIndexed(self.raw_constants, 0.021, 0)
        self.constants_10 = TaxConstantsIndexed(self.raw_constants, 0.021, 10)

    def test_tax_constants_loading_and_indexing(self):
        self.assertEqual(self.raw_constants["base_tax_year"], 2026)
        self.assertEqual(self.constants_0.next_year_tfsa_annual_limit, 7500)
        self.assertEqual(self.constants_10.next_year_tfsa_annual_limit, 7500)
        # Year 0 federal bracket 1
        b0_fed = self.constants_0.federal_brackets[0][0]
        self.assertEqual(b0_fed, 58523.0)
        # Year 10 federal bracket 1 scaled by (1 + 0.021)^10
        expected_scaled = 58523.0 * ((1.0 + 0.021) ** 10)
        self.assertAlmostEqual(self.constants_10.federal_brackets[0][0], expected_scaled, places=2)

    def test_qpp_early_and_deferred_calculation(self):
        # QPP at age 65
        p65 = PersonProfile(current_age=65, qpp_start_age=65, qpp_monthly_at_65=1507.65)
        qpp_65 = calculate_qpp_annual(p65, 65, 0, self.constants_0)
        self.assertAlmostEqual(qpp_65, 18091.80, places=1)

        # Early QPP at age 60: -36% (0.6% * 60 months)
        p60 = PersonProfile(current_age=60, qpp_start_age=60, qpp_monthly_at_65=1507.65)
        qpp_60 = calculate_qpp_annual(p60, 60, 0, self.constants_0)
        expected_60 = 18091.80 * (1.0 - 0.36)
        self.assertAlmostEqual(qpp_60, expected_60, places=1)

        # Deferred QPP at age 70: +42% (0.7% * 60 months)
        p70 = PersonProfile(current_age=70, qpp_start_age=70, qpp_monthly_at_65=1507.65)
        qpp_70 = calculate_qpp_annual(p70, 70, 0, self.constants_0)
        expected_70 = 18091.80 * (1.0 + 0.42)
        self.assertAlmostEqual(qpp_70, expected_70, places=1)

    def test_oas_and_deferral_bonus(self):
        # Base OAS at 65
        p65 = PersonProfile(current_age=65, oas_start_age=65, years_in_canada=40)
        oas_65 = calculate_oas_gross_annual(p65, 65, 0, self.constants_0)
        self.assertAlmostEqual(oas_65, 9041.00, places=1)

        # Age 75+ 10% step-up
        oas_75 = calculate_oas_gross_annual(p65, 75, 0, self.constants_0)
        self.assertAlmostEqual(oas_75, 9041.00 * 1.10, places=1)

        # Partial residency (20/40 years)
        p20 = PersonProfile(current_age=65, oas_start_age=65, years_in_canada=20)
        oas_20 = calculate_oas_gross_annual(p20, 65, 0, self.constants_0)
        self.assertAlmostEqual(oas_20, 9041.00 * 0.50, places=1)

    def test_db_pension_and_bridge_drop(self):
        p_db = PersonProfile(
            retirement_age=60,
            db_pension_annual=40000.0,
            db_bridge_annual=10000.0,
            db_indexation="NONE",
        )
        # Age 62: gets base + bridge
        pen_62 = calculate_db_pension_annual(p_db, 62, 2, self.constants_0)
        self.assertEqual(pen_62, 50000.0)

        # Age 65: bridge drops to $0
        pen_65 = calculate_db_pension_annual(p_db, 65, 5, self.constants_0)
        self.assertEqual(pen_65, 40000.0)

    def test_dual_tax_calculator_quebec_and_federal(self):
        # Single senior age 68 with $75,000 eligible pension income
        tax_res = calculate_individual_tax(
            age=68,
            earned_income=0.0,
            qpp=15000.0,
            oas_gross=9041.0,
            db_pension=50000.0,
            rrif_lif_withdrawals=0.0,
            interest=0.0,
            eligible_dividends=0.0,
            taxable_capital_gains=0.0,
            rrsp_deduction=0.0,
            medical_expenses=0.0,
            has_private_drug_insurance=True,
            family_net_income=74041.0,
            is_autonomous_senior=True,
            is_couple=False,
            home_care_expenses=0.0,
            constants=self.constants_0,
        )
        self.assertGreater(tax_res.net_federal_tax, 0)
        self.assertGreater(tax_res.net_quebec_tax, 0)
        self.assertEqual(tax_res.oas_clawback, 0)  # Income below $95,323 threshold
        # Total tax should be reasonable for ~74k income in QC (~20-25%)
        effective_rate = tax_res.total_tax_and_clawback / tax_res.total_income
        self.assertTrue(0.15 <= effective_rate <= 0.35)

    def test_oas_clawback_calculation(self):
        # Income above OAS clawback threshold ($95,323)
        tax_res = calculate_individual_tax(
            age=68,
            earned_income=120000.0,
            qpp=15000.0,
            oas_gross=9041.0,
            db_pension=0.0,
            rrif_lif_withdrawals=0.0,
            interest=0.0,
            eligible_dividends=0.0,
            taxable_capital_gains=0.0,
            rrsp_deduction=0.0,
            medical_expenses=0.0,
            has_private_drug_insurance=True,
            family_net_income=144041.0,
            is_autonomous_senior=True,
            is_couple=False,
            home_care_expenses=0.0,
            constants=self.constants_0,
        )
        self.assertGreater(tax_res.oas_clawback, 0.0)
        # 15% of (144041 - 95323) = 15% * 48718 = 7307.70
        expected_clawback = min(9041.0, (144041.0 - 95323.0) * 0.15)
        self.assertAlmostEqual(tax_res.oas_clawback, expected_clawback, places=1)

    def test_pension_income_splitting_optimizer(self):
        # Couple where primary has $60k DB pension and spouse has $0
        p_data = {
            "age": 66,
            "earned_income": 0.0,
            "qpp": 12000.0,
            "oas_gross": 9041.0,
            "db_pension": 60000.0,
            "rrif_lif_withdrawals": 0.0,
            "interest": 0.0,
            "eligible_dividends": 0.0,
            "taxable_capital_gains": 0.0,
            "rrsp_deduction": 0.0,
            "medical_expenses": 0.0,
            "has_private_drug_insurance": True,
            "is_autonomous_senior": True,
            "home_care_expenses": 0.0,
        }
        s_data = {
            "age": 64,
            "earned_income": 0.0,
            "qpp": 0.0,
            "oas_gross": 0.0,
            "db_pension": 0.0,
            "rrif_lif_withdrawals": 0.0,
            "interest": 0.0,
            "eligible_dividends": 0.0,
            "taxable_capital_gains": 0.0,
            "rrsp_deduction": 0.0,
            "medical_expenses": 0.0,
            "has_private_drug_insurance": True,
            "is_autonomous_senior": True,
            "home_care_expenses": 0.0,
        }
        best_s, _, _ = optimize_pension_income_splitting(p_data, s_data, self.constants_0)
        # Should split non-zero amount to spouse in lower tax bracket
        self.assertGreater(best_s, 0.0)

    def test_full_retirement_simulation(self):
        params = SimulationParameters(
            household=HouseholdProfile(
                marital_status="SINGLE",
                primary=PersonProfile(
                    current_age=60,
                    retirement_age=65,
                    life_expectancy_age=90,
                    earned_income_current=85000.0,
                    qpp_monthly_at_65=1400.0,
                    qpp_start_age=65,
                    oas_start_age=65,
                    db_pension_annual=25000.0,
                ),
            ),
            accounts=AccountBalances(
                rrsp=300000.0,
                tfsa=80000.0,
                non_reg_market_value=100000.0,
                non_reg_acb=70000.0,
                primary_residence_value=500000.0,
                mortgage_balance=50000.0,
            ),
            spending=SpendingProfile(
                go_go_spending=55000.0,
                slow_go_spending=48000.0,
                no_go_spending=42000.0,
            ),
            strategy=StrategyConfig(
                mode="RRSP_MELTDOWN",
                target_taxable_ceiling_type="BRACKET_2",
            ),
        )

        res = run_retirement_simulation(params, include_comparison=True, include_monte_carlo=True)

        self.assertIn("scorecard", res)
        self.assertIn("cash_flow_series", res)
        self.assertIn("audit_table", res)
        self.assertIn("comparison", res)
        self.assertIn("monte_carlo", res)

        scorecard = res["scorecard"]
        self.assertIn("plan_success", scorecard)
        self.assertIn("net_after_tax_estate", scorecard)

        # Audit table CSV export
        csv_str = export_audit_csv_string(res["audit_table"])
        self.assertTrue(len(csv_str) > 0)
        self.assertIn("year,age_primary", csv_str)

    def test_meltdown_comparison_uses_selected_ceiling_and_lists_annual_withdrawals(self):
        params = SimulationParameters(
            household=HouseholdProfile(primary=PersonProfile(
                current_age=65, retirement_age=65, life_expectancy_age=67, earned_income_current=0,
            )),
            accounts=AccountBalances(rrsp=300000, lif=0),
            strategy=StrategyConfig(mode="RRSP_MELTDOWN", withdrawal_priority="CLAWBACK_SHIELD",
                                    target_taxable_ceiling_type="OAS_CLAWBACK"),
        )
        report = run_retirement_simulation(params, include_monte_carlo=False)
        comparison = report["comparison"]
        self.assertEqual(comparison["target_taxable_ceiling_type"], "OAS_CLAWBACK")
        schedule = comparison["withdrawal_schedule"]
        self.assertEqual([row["age"] for row in schedule], [65, 66, 67])
        self.assertEqual(
            [row["meltdown_registered_withdrawals"] for row in schedule],
            [row["registered_withdrawals"] for row in report["audit_table"]],
        )
        self.assertEqual(comparison["optimized_lifetime_taxes"], report["scorecard"]["total_lifetime_taxes_paid"])

    def test_gis_annual_calculation(self):
        # 1. Low income senior gets maximum GIS
        gis_max = calculate_gis_annual(65, 0.0, self.constants_0)
        self.assertGreater(gis_max, 10000.0)

        # 2. High income senior gets 0 GIS (fully clawed back)
        gis_zero = calculate_gis_annual(65, 50000.0, self.constants_0)
        self.assertEqual(gis_zero, 0.0)

        # 3. Under age 65 gets 0 GIS
        gis_under65 = calculate_gis_annual(64, 0.0, self.constants_0)
        self.assertEqual(gis_under65, 0.0)

    def test_terminal_estate_single_vs_spousal_rollover(self):
        state = StatutoryAccountState(
            rrsp_balance=200000.0,
            lif_balance=0.0,
            tfsa_balance=50000.0,
            tfsa_room=10000.0,
            spouse_rrsp_balance=100000.0,
            spouse_lif_balance=0.0,
            spouse_tfsa_balance=40000.0,
            spouse_tfsa_room=5000.0,
            non_reg_market_value=80000.0,
            non_reg_acb=50000.0,
            primary_residence_value=400000.0,
            mortgage_balance=0.0,
            secondary_property_value=0.0,
            secondary_property_acb=0.0,
            has_downsized=False,
        )
        household = HouseholdProfile(marital_status="SINGLE")
        acc_cfg = AccountBalances(rrsp=200000.0, tfsa=50000.0)
        strat = StrategyConfig()

        # Terminal estate for single
        estate_res = compute_terminal_estate(85, state, household, acc_cfg, strat, self.constants_0)
        self.assertEqual(estate_res.gross_estate_value, 870000.0)
        self.assertGreater(estate_res.terminal_tax_bill, 0.0)
        self.assertLess(estate_res.net_after_tax_estate, estate_res.gross_estate_value)

        # Test spousal rollover on first death (primary survives)
        execute_spousal_rollover_first_death(state, survivor_is_primary=True)
        self.assertEqual(state.rrsp_balance, 300000.0)
        self.assertEqual(state.spouse_rrsp_balance, 0.0)
        self.assertEqual(state.tfsa_balance, 90000.0)
        self.assertEqual(state.spouse_tfsa_balance, 0.0)

    def test_lumpy_events_simulation(self):
        params = SimulationParameters(
            household=HouseholdProfile(
                marital_status="SINGLE",
                primary=PersonProfile(current_age=60, retirement_age=65, life_expectancy_age=80),
            ),
            accounts=AccountBalances(
                rrsp=200000.0,
                tfsa=50000.0,
                primary_residence_value=400000.0,
            ),
            spending=SpendingProfile(go_go_spending=45000.0),
            lumpy_events=[
                LumpyEvent(
                    id="vehicle_purchase",
                    label="New Vehicle",
                    type="OUTFLOW",
                    amount=30000.0,
                    recurrence="ONCE",
                    target_age=63,
                ),
            ],
        )
        res = run_retirement_simulation(params, include_comparison=False, include_monte_carlo=False)
        self.assertIn("scorecard", res)
        self.assertIn("audit_table", res)

    def test_projection_details_reconcile_assets_and_underwater_mortgage(self):
        params = SimulationParameters(
            household=HouseholdProfile(primary=PersonProfile(
                current_age=60, retirement_age=60, life_expectancy_age=60, qpp_monthly_at_65=0,
            )),
            accounts=AccountBalances(
                rrsp=0, tfsa=0, non_reg_market_value=0,
                primary_residence_value=100000, mortgage_balance=250000, annual_mortgage_payment=0,
                secondary_property_value=10000,
            ),
            macro=MacroAssumptions(real_estate_appreciation=0),
        )
        result = run_retirement_simulation(params, include_comparison=False, include_monte_carlo=False)
        detail, = result["projection_details"]
        audit, = result["audit_table"]
        self.assertEqual(detail["year"], audit["year"])
        self.assertEqual(detail["assets"], 110000)
        self.assertEqual(detail["liabilities"], 250000)
        self.assertEqual(detail["liquid_portfolio"], 0)
        self.assertEqual(detail["assets"] - detail["liabilities"], audit["total_net_worth"])
        self.assertEqual(audit["real_estate_net"], -140000)
        self.assertEqual(result["cash_flow_series"]["net_worth"], [-140000])
        self.assertIsNone(detail["effective_tax_rate"])
        self.assertEqual(detail["gross_estate"], 10000)
        self.assertNotIn("assets", export_audit_csv_string(result["audit_table"]).splitlines()[0].split(","))

    def test_projection_details_split_registered_accounts_by_each_persons_age(self):
        params = SimulationParameters(
            household=HouseholdProfile(
                marital_status="COUPLE",
                primary=PersonProfile(current_age=70, retirement_age=70, life_expectancy_age=71),
                spouse=PersonProfile(current_age=71, retirement_age=71, life_expectancy_age=90),
            ),
            accounts=AccountBalances(rrsp=200000, spouse_rrsp=350000, lif=70000, spouse_lif=80000),
        )
        rows, _ = run_deterministic_projection(params, self.raw_constants)
        result = run_retirement_simulation(params, include_comparison=False, include_monte_carlo=False)
        first, last = result["projection_details"]
        self.assertGreater(first["rrsp_balance"], 0)
        self.assertGreater(first["rrif_balance"], 0)
        self.assertGreater(first["rrif_withdrawals"], 0)
        self.assertEqual(first["rrsp_balance"], round(rows[0].rrsp_balance_primary, 2))
        self.assertEqual(first["rrif_balance"], round(rows[0].rrsp_balance_spouse, 2))
        self.assertEqual(first["rrsp_withdrawals"], round(rows[0].rrsp_withdrawal_primary, 2))
        self.assertEqual(first["rrif_withdrawals"], round(rows[0].rrsp_withdrawal_spouse, 2))
        self.assertEqual(last["rrsp_balance"], 0)
        self.assertEqual(last["rrsp_withdrawals"], 0)
        self.assertGreater(last["rrif_withdrawals"], first["rrif_withdrawals"])
        self.assertEqual(last["rrif_balance"], round(rows[1].rrsp_balance_primary + rows[1].rrsp_balance_spouse, 2))
        for row, detail, audit in zip(rows, result["projection_details"], result["audit_table"], strict=True):
            self.assertEqual(detail["year"], row.year)
            self.assertEqual(round(detail["assets"] - detail["liabilities"], 2), audit["total_net_worth"])
            self.assertEqual(detail["lif_balance"], round(row.lif_balance_primary + row.lif_balance_spouse, 2))
            self.assertEqual(detail["tfsa_balance"], round(row.tfsa_balance_primary + row.tfsa_balance_spouse, 2))
            self.assertEqual(detail["non_reg_balance"], round(row.non_reg_market_value, 2))
            self.assertEqual(detail["lif_withdrawals"], round(row.lif_withdrawal_primary + row.lif_withdrawal_spouse, 2))
            self.assertAlmostEqual(detail["effective_tax_rate"], row.total_taxes_and_clawbacks / (
                row.total_income_primary + row.total_income_spouse
            ))

    def test_projection_details_use_year_end_estate_and_match_final_scorecard(self):
        params = SimulationParameters(
            household=HouseholdProfile(primary=PersonProfile(
                current_age=69, retirement_age=69, life_expectancy_age=70,
            )),
            accounts=AccountBalances(term_life_coverage=100000, term_life_expiry_age=70),
        )
        result = run_retirement_simulation(params, include_comparison=False, include_monte_carlo=False)
        first, last = result["projection_details"]
        scorecard = result["scorecard"]
        self.assertAlmostEqual(first["gross_estate"] - (first["assets"] - first["liabilities"]), 100000, places=2)
        self.assertEqual(last["gross_estate"], scorecard["gross_estate_value"])
        self.assertEqual(last["terminal_taxes"], scorecard["terminal_tax_bill"])
        self.assertEqual(last["after_tax_estate"], scorecard["net_after_tax_estate"])

    def test_scenario_inflows_and_reproducible_market_paths(self):
        import random
        params = SimulationParameters(
            accounts=AccountBalances(non_reg_market_value=50000),
            lumpy_events=[LumpyEvent(id="test", label="Example", type="INFLOW_TAX_FREE",
                                     amount=1200, recurrence="ONE_TIME", target_age=60)],
        )
        state = random.getstate()
        first = run_retirement_simulation(params, include_comparison=False)
        self.assertEqual(state, random.getstate())
        second = run_retirement_simulation(params, include_comparison=False)
        self.assertEqual(first["monte_carlo"], second["monte_carlo"])
        series = first["cash_flow_series"]
        self.assertGreater(series["investment_income"][0], 0)
        self.assertEqual(series["other_inflows"][:2], [1200, 0])

    def test_market_paths_distinguish_shortfalls_from_depletion(self):
        self.raw_constants["quebec"]["solidarity_credit"]["single_base"] = 0
        params = SimulationParameters(
            household=HouseholdProfile(primary=PersonProfile(
                current_age=60, retirement_age=60, life_expectancy_age=62, qpp_monthly_at_65=0,
            )),
            accounts=AccountBalances(rrsp=0, tfsa=0, non_reg_market_value=0),
            spending=SpendingProfile(go_go_spending=1000),
            macro=MacroAssumptions(general_inflation=0, inflation_sigma=0),
            lumpy_events=[LumpyEvent(
                id="gift", label="Gift", type="INFLOW_TAX_FREE", amount=5000,
                recurrence="ONE_TIME", target_age=62,
            )],
        )
        rows, scorecard = run_deterministic_projection(params, self.raw_constants)
        mc = run_monte_carlo_simulation(params, rows, num_trials=4, raw_constants=self.raw_constants)
        self.assertGreater(mc.percentiles["10th"][-1], 0)
        self.assertEqual(mc.successful_trials, 0)
        self.assertEqual(mc.depleted_trials, 4)
        self.assertEqual(mc.shortfall, scorecard.shortfall)
        self.assertEqual(mc.shortfall["first_amount"], 1000)
        self.assertEqual(mc.shortfall["first_episode_years"], 2)
        self.assertEqual(len(mc.historical_replays), 2)
        self.assertEqual(mc.historical_replays[0]["years_replayed"], 3)
        self.assertEqual(mc.historical_replays[0]["shortfall"]["first_year"], rows[0].year)

        params.spending.go_go_spending = 0
        params.lumpy_events.clear()
        rows, scorecard = run_deterministic_projection(params, self.raw_constants)
        mc = run_monte_carlo_simulation(params, rows, num_trials=2, raw_constants=self.raw_constants)
        self.assertTrue(scorecard.plan_success)
        self.assertEqual(scorecard.first_depletion_age, 60)
        self.assertEqual(mc.successful_trials, 2)
        self.assertEqual(mc.depleted_trials, 2)
        self.assertIsNone(mc.shortfall)

    def test_market_balance_inflation_and_spending_floor_feed_next_year(self):
        self.raw_constants["quebec"]["solidarity_credit"]["single_base"] = 0
        params = SimulationParameters(
            household=HouseholdProfile(primary=PersonProfile(
                current_age=60, retirement_age=60, life_expectancy_age=61, qpp_monthly_at_65=0,
            )),
            accounts=AccountBalances(rrsp=0, tfsa=2300, non_reg_market_value=0),
            account_allocations={"tfsa": AssetAllocation(
                cash=0, fixed_income=0, canadian_equities=0, us_equities=1, intl_equities=0, mer=0,
            )},
            spending=SpendingProfile(go_go_spending=1000),
        )
        path = [MarketYear((0, 0, 0, -0.2, 0), 0.1), MarketYear((0, 0, 0, 0, 0), 0.4)]
        rows = _run_projection(params, self.raw_constants, path)
        self.assertAlmostEqual(rows[0].liquid_balance, 1040)
        self.assertAlmostEqual(rows[1].cash_gap, 60)
        self.assertAlmostEqual(summarize_shortfall(rows)["first_amount"], 54.55)

        params.spending.downturn_reduction_pct = 0.10
        rows = _run_projection(params, self.raw_constants, path)
        self.assertIsNone(summarize_shortfall(rows))
        self.assertAlmostEqual(rows[1].liquid_balance, 50)

    def test_gis_recalculated_from_taxable_withdrawals(self):
        params = SimulationParameters(
            household=HouseholdProfile(primary=PersonProfile(
                current_age=71, retirement_age=71, life_expectancy_age=71,
                qpp_monthly_at_65=0,
            )),
            accounts=AccountBalances(rrsp=400000, tfsa=0, non_reg_market_value=0),
            spending=SpendingProfile(go_go_spending=29000),
            macro=MacroAssumptions(general_inflation=0),
        )
        rows, _ = run_deterministic_projection(params, self.raw_constants)
        self.assertGreater(rows[0].rrsp_withdrawal_primary, 20000)
        self.assertAlmostEqual(rows[0].gis_primary, calculate_gis_annual(
            71, rows[0].rrsp_withdrawal_primary, self.constants_0,
        ))
        self.assertLess(rows[0].cash_gap, 1)

        params.accounts.rrsp = 200000
        lower_balance_rows, _ = run_deterministic_projection(params, self.raw_constants)
        self.assertGreater(lower_balance_rows[0].gis_primary, rows[0].gis_primary)
        self.assertLessEqual(lower_balance_rows[0].cash_gap, 1)

    def test_zero_volatility_matches_deterministic_portfolio(self):
        params = SimulationParameters(
            household=HouseholdProfile(primary=PersonProfile(life_expectancy_age=70)),
            macro=MacroAssumptions(
                cash_sigma=0, fixed_income_sigma=0, canadian_equities_sigma=0,
                us_equities_sigma=0, intl_equities_sigma=0, inflation_sigma=0,
            ),
        )
        rows, _ = run_deterministic_projection(params, self.raw_constants)
        mc = run_monte_carlo_simulation(params, rows, num_trials=2, raw_constants=self.raw_constants)
        self.assertEqual(mc.percentiles["50th"], [round(row.liquid_net_worth, 2) for row in rows])

    def test_couple_gis_uses_both_partners_income(self):
        params = SimulationParameters(
            household=HouseholdProfile(
                marital_status="COUPLE",
                primary=PersonProfile(
                    current_age=65, retirement_age=65, life_expectancy_age=65, qpp_monthly_at_65=0,
                ),
                spouse=PersonProfile(
                    current_age=65, retirement_age=66, earned_income_current=60000, qpp_monthly_at_65=0,
                ),
            ),
            accounts=AccountBalances(rrsp=0, tfsa=0, non_reg_market_value=0),
        )
        rows, _ = run_deterministic_projection(params, self.raw_constants)
        self.assertEqual(rows[0].gis_primary, 0)
        self.assertEqual(rows[0].gis_spouse, 0)

    def test_wages_and_planned_contributions_before_retirement(self):
        params = SimulationParameters(
            household=HouseholdProfile(primary=PersonProfile(
                current_age=60, retirement_age=62, life_expectancy_age=62,
                earned_income_current=50000, annual_investment_contribution=1000, qpp_monthly_at_65=0,
            )),
            accounts=AccountBalances(rrsp=0, tfsa=0, non_reg_market_value=0),
            spending=SpendingProfile(go_go_spending=10000),
            macro=MacroAssumptions(general_inflation=0, wage_growth=0.10),
            allocation=AssetAllocation(cash=0, fixed_income=0, canadian_equities=0, us_equities=0, intl_equities=0, mer=0),
        )
        rows, _ = run_deterministic_projection(params, self.raw_constants)
        self.assertEqual([round(row.employment_income) for row in rows], [50000, 55000, 0])
        self.assertEqual([row.tfsa_balance_primary for row in rows], [1000, 2000, 0])

    def test_planned_rrsp_savings_use_starting_room_and_investment_cap(self):
        primary = PersonProfile(
            current_age=60, retirement_age=62, life_expectancy_age=62,
            earned_income_current=80000, qpp_monthly_at_65=0,
            annual_investment_contribution=1000, annual_rrsp_contribution=2000,
        )
        params = SimulationParameters(
            household=HouseholdProfile(primary=primary),
            accounts=AccountBalances(rrsp=0, rrsp_room=1500, tfsa=0, non_reg_market_value=0),
            spending=SpendingProfile(go_go_spending=10000),
            macro=MacroAssumptions(general_inflation=0, wage_growth=0),
            allocation=AssetAllocation(cash=0, fixed_income=0, canadian_equities=0,
                                       us_equities=0, intl_equities=0, mer=0),
        )
        rows, _ = run_deterministic_projection(params, self.raw_constants)
        self.assertEqual([row.rrsp_balance_primary for row in rows[:2]], [1000, 1500])
        self.assertEqual([row.tfsa_balance_primary for row in rows[:2]], [0, 500])
        self.assertEqual(rows[2].employment_income, 0)
        self.assertLessEqual(rows[2].rrsp_balance_primary, rows[1].rrsp_balance_primary)
        self.assertGreater(rows[0].actual_after_tax_cash, rows[1].actual_after_tax_cash)
        self.assertAlmostEqual(rows[0].cash_gap, rows[0].target_after_tax_spending - rows[0].actual_after_tax_cash)

    def test_monte_carlo_distribution(self):
        # 1. Box-Muller transform produces numbers around mean
        samples = [box_muller_normal(0.06, 0.15) for _ in range(500)]
        mean = sum(samples) / len(samples)
        self.assertAlmostEqual(mean, 0.06, delta=0.04)

        # 2. Run simulation with Monte Carlo enabled
        params = SimulationParameters(
            household=HouseholdProfile(
                marital_status="SINGLE",
                primary=PersonProfile(current_age=65, retirement_age=65, life_expectancy_age=85),
            ),
            accounts=AccountBalances(rrsp=500000.0, tfsa=100000.0),
            spending=SpendingProfile(go_go_spending=40000.0),
        )
        res = run_retirement_simulation(params, include_monte_carlo=True, include_comparison=False)
        mc_data = res["monte_carlo"]
        self.assertGreaterEqual(mc_data["probability_of_success"], 0.0)
        self.assertLessEqual(mc_data["probability_of_success"], 100.0)
        self.assertIn("percentiles", mc_data)
        self.assertIn("10th", mc_data["percentiles"])
        self.assertIn("50th", mc_data["percentiles"])
        self.assertIn("90th", mc_data["percentiles"])



class RetirementPlanNormalizationTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_retirement_plan")
        self.client.force_login(self.user)

    def test_live_housing_review_is_scoped_and_leaves_saved_plan_intact(self):
        from datetime import date

        original = {"accounts": {"mortgage_balance": 8000}}
        plan = RetirementPlan.objects.create(user=self.user, plan_data=original)
        response = self.client.put("/api/retirement/housing", {
            "as_of": financial_today().isoformat(), "mortgage_balance": 2500,
        }, content_type="application/json")
        self.assertEqual(response.status_code, 200)
        response = self.client.get("/api/retirement/live-data")
        self.assertEqual(response.status_code, 200)
        self.assertIn("no-store", response["Cache-Control"])
        suggestions = {row["path"]: row["value"] for row in response.json()["suggestions"]}
        self.assertEqual(suggestions["accounts.mortgage_balance"], 2500)
        plan.refresh_from_db()
        self.assertEqual(plan.plan_data, original)
        other = get_user_model().objects.create_user(username="synthetic_other_plan")
        self.client.force_login(other)
        self.assertIsNone(self.client.get("/api/retirement/live-data").json()["housing"])
        self.client.logout()
        self.assertEqual(self.client.get("/api/retirement/live-data").status_code, 401)

    def test_optimizer_evaluates_a_draft_without_saving_it(self):
        stored = RetirementPlan.objects.create(
            user=self.user, name="Synthetic plan", plan_data={"household": {"primary": {"retirement_age": 65}}},
        )
        response = self.client.post("/api/retirement/optimize", {
            "goal": "retirement_age", "target": 95,
            "plan_data": {
                "household": {"primary": {"current_age": 66, "retirement_age": 66, "life_expectancy_age": 67}},
                "spending": {"go_go_spending": 0},
            },
        }, content_type="application/json")
        self.assertEqual(response.status_code, 200, response.content)
        result = response.json()
        self.assertEqual(result["target"], 95)
        self.assertEqual(result["result"]["values"]["retirement_age"], 66)
        self.assertTrue(result["meets_target"])
        self.assertEqual(result["baseline"]["total_trials"], 1000)
        stored.refresh_from_db()
        self.assertEqual(stored.plan_data["household"]["primary"]["retirement_age"], 65)

    def test_optimizer_rejects_invalid_inputs(self):
        for payload in (
            {"goal": "savings", "target": 100, "plan_data": {}},
            {"goal": "unknown", "target": 95, "plan_data": {}},
            {"goal": "savings", "target": 95, "plan_data": []},
        ):
            response = self.client.post("/api/retirement/optimize", payload, content_type="application/json")
            self.assertEqual(response.status_code, 400, response.content)

    def test_partial_plan_has_the_same_assumptions_in_the_editor_simulation_and_export(self):
        legacy = {
            "household": {
                "marital_status": "COUPLE",
                "primary": {"current_age": 65, "life_expectancy_age": 70, "qpp_monthly_at_65": 0},
                "spouse": {"current_age": 61, "qpp_monthly_at_65": 0},
                "has_notarized_will": False,
            },
            "accounts": {"rrsp": 0, "downsize_age": None},
            "spending": {"go_go_spending": 0, "rpa_transition_age": None},
            "strategy": {"enable_pension_splitting": False},
            "lumpy_events": [],
        }
        saved = RetirementPlan.objects.create(user=self.user, name="Synthetic plan", plan_data=legacy)
        response = self.client.get("/api/retirement/plan")
        self.assertEqual(response.status_code, 200, response.content)
        plan = response.json()["plan_data"]
        self.assertEqual(plan["household"]["primary"]["qpp_monthly_at_65"], 0)
        self.assertEqual(plan["household"]["spouse"]["qpp_monthly_at_65"], 0)
        self.assertEqual(plan["household"]["spouse"]["retirement_age"], 65)
        self.assertIs(plan["household"]["has_notarized_will"], False)
        self.assertEqual(plan["accounts"]["rrsp"], 0)
        self.assertEqual(plan["accounts"]["spouse_rrsp"], 0)
        self.assertIsNone(plan["accounts"]["downsize_age"])
        self.assertEqual(plan["spending"]["go_go_spending"], 0)
        self.assertIsNone(plan["spending"]["rpa_transition_age"])
        self.assertEqual(plan["strategy"]["mode"], "STANDARD")
        self.assertIs(plan["strategy"]["enable_pension_splitting"], False)
        self.assertEqual(plan["strategy"]["cash_wedge_years"], 0)
        self.assertEqual(plan["lumpy_events"], [])
        saved.refresh_from_db()
        self.assertEqual(saved.plan_data, legacy)

        results = []
        for payload in (legacy, plan):
            simulation = self.client.post("/api/retirement/simulate", {
                "plan_data": payload, "include_comparison": False, "include_monte_carlo": False,
            }, content_type="application/json")
            self.assertEqual(simulation.status_code, 200, simulation.content)
            result = simulation.json()
            audit = self.client.post("/api/retirement/export-csv", payload, content_type="application/json")
            self.assertEqual(audit.status_code, 200, audit.content)
            self.assertEqual(audit.content.decode(), export_audit_csv_string(result["audit_table"]))
            results.append(result)
        self.assertEqual(results[0], results[1])
        self.assertEqual(results[0]["audit_table"][0]["age_spouse"], 61)
        self.assertEqual(results[0]["audit_table"][0]["qpp"], 0)

        updated = self.client.put("/api/retirement/plan", {"plan_data": plan}, content_type="application/json")
        self.assertEqual(updated.status_code, 200, updated.content)
        self.assertEqual(updated.json()["plan_data"], plan)

    def test_scenario_library_survives_save_without_changing_base_plan(self):
        scenarios = [{"name": "Early retirement", "changes": {"primary.retirement_age": 62}}]
        base = {"household": {"primary": {"retirement_age": 65}}, "scenarios": scenarios}
        saved = self.client.put("/api/retirement/plan", {"plan_data": base}, content_type="application/json")
        self.assertEqual(saved.status_code, 200)
        preview = self.client.post("/api/retirement/simulate", {
            "plan_data": {"household": {"primary": {"retirement_age": 62}}},
            "include_comparison": False, "include_monte_carlo": False,
        }, content_type="application/json")
        self.assertEqual(preview.status_code, 200)
        loaded = self.client.get("/api/retirement/plan").json()["plan_data"]
        self.assertEqual(loaded["scenarios"], scenarios)
        self.assertEqual(loaded["household"]["primary"]["retirement_age"], 65)

    def test_explicit_null_spouse_survives_save_and_simulation(self):
        response = self.client.put("/api/retirement/plan", {
            "plan_data": {"household": {"marital_status": "COUPLE", "spouse": None}},
        }, content_type="application/json")
        self.assertEqual(response.status_code, 200, response.content)
        plan = response.json()["plan_data"]
        self.assertIsNone(plan["household"]["spouse"])
        self.assertEqual(response.json()["spouse_defaults"]["current_age"], 58)
        simulation = self.client.post("/api/retirement/simulate", {
            "plan_data": plan, "include_comparison": False, "include_monte_carlo": False,
        }, content_type="application/json")
        self.assertEqual(simulation.status_code, 200, simulation.content)
        self.assertIsNone(simulation.json()["audit_table"][0]["age_spouse"])
