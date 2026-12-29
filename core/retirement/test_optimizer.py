from dataclasses import replace

from django.test import SimpleTestCase

from .engine import run_retirement_simulation
from .models import AccountBalances, HouseholdProfile, PersonProfile, SimulationParameters, SpendingProfile
from .monte_carlo import iter_market_paths
from .optimizer import _baseline, _confirm_boundary, _primary_candidate, optimize_retirement


class RetirementOptimizerTests(SimpleTestCase):
    def setUp(self):
        self.params = SimulationParameters(
            household=HouseholdProfile(primary=PersonProfile(
                current_age=60, retirement_age=60, life_expectancy_age=60, qpp_monthly_at_65=0,
            )),
            accounts=AccountBalances(rrsp=0, tfsa=0, non_reg_market_value=0, non_reg_acb=0),
            spending=SpendingProfile(go_go_spending=30000),
        )

    def test_savings_result_meets_same_target_as_full_simulation(self):
        outcomes = optimize_retirement(self.params, "savings", 95)
        amount = outcomes["result"]["values"]["additional_savings"]
        self.assertTrue(outcomes["meets_target"])
        self.assertGreater(amount, 0)
        self.assertEqual(outcomes["result"]["changes"], {"additional_savings": amount})
        self.assertEqual(outcomes["gap_percentage_points"], 0)
        self.assertEqual(self.params.accounts.non_reg_market_value, 0)
        candidate = replace(self.params, accounts=replace(
            self.params.accounts, non_reg_market_value=amount, non_reg_acb=amount,
        ))
        simulation = run_retirement_simulation(candidate, include_comparison=False)
        self.assertEqual(simulation["monte_carlo"]["successful_trials"], outcomes["result"]["successful_trials"])

    def test_reports_gap_when_no_confirmed_option_funds_spending(self):
        impossible = replace(self.params, spending=replace(self.params.spending, go_go_spending=30_000_000))
        outcomes = optimize_retirement(impossible, "savings", 99)
        self.assertFalse(outcomes["meets_target"])
        self.assertEqual(outcomes["gap_percentage_points"], 99)
        self.assertLess(outcomes["confirmed_candidates"], outcomes["screened_candidates"])

    def test_spending_uses_the_current_phase_for_an_existing_retiree(self):
        retired = replace(
            self.params,
            household=HouseholdProfile(primary=PersonProfile(current_age=80, retirement_age=65, life_expectancy_age=80)),
            accounts=replace(self.params.accounts, tfsa=500000),
            spending=SpendingProfile(go_go_spending=12000, slow_go_spending=24000, no_go_spending=36000),
        )
        outcomes = optimize_retirement(retired, "spending", 90)
        self.assertEqual(outcomes["baseline"]["values"]["monthly_spending"], 2000)
        self.assertTrue(outcomes["meets_target"])
        changes = outcomes["result"]["changes"]
        self.assertEqual(changes["spending.slow_go_spending"] / 12, outcomes["result"]["values"]["monthly_spending"])
        self.assertEqual(changes["spending.no_go_spending"] - changes["spending.slow_go_spending"], 12000)

    def test_preserves_already_started_benefits(self):
        retired = replace(self.params, household=HouseholdProfile(primary=PersonProfile(
            current_age=70, retirement_age=65, life_expectancy_age=75, qpp_start_age=62, oas_start_age=67,
        )))
        outcomes = optimize_retirement(retired, "benefits", 80, "estate")
        self.assertEqual(outcomes["screened_candidates"], 1)
        self.assertEqual(outcomes["result"]["values"], {"qpp_start_age": 62, "oas_start_age": 67})
        self.assertEqual(outcomes["result"]["changes"], {})

    def test_withdrawals_confirm_every_option_and_rank_lifetime_taxes(self):
        funded = replace(self.params, accounts=replace(self.params.accounts, rrsp=200000, tfsa=80000))
        outcomes = optimize_retirement(funded, "withdrawals", 90)
        self.assertTrue(outcomes["meets_target"])
        self.assertEqual(outcomes["confirmed_candidates"], 6)
        self.assertEqual(outcomes["confirmed_candidates"], outcomes["screened_candidates"])
        self.assertLessEqual(outcomes["result"]["lifetime_taxes"], outcomes["baseline"]["lifetime_taxes"])

    def test_screen_trials_are_a_prefix_of_confirmation_trials(self):
        screen = list(iter_market_paths(self.params, 3, 2))
        confirmation = list(iter_market_paths(self.params, 3, 5))
        self.assertEqual(screen, confirmation[:2])

    def test_confirmation_refines_a_screened_retirement_bracket(self):
        params = replace(self.params, household=HouseholdProfile(primary=PersonProfile(
            current_age=60, retirement_age=73, life_expectancy_age=90,
        )))
        base = _baseline(params, "retirement_age")
        confirmed = [base, _primary_candidate(base, retirement_age=68)]

        def confirm(candidate):
            candidate.confirmed_successes = int(candidate.values["retirement_age"] >= 70)

        for candidate in confirmed:
            confirm(candidate)
        _confirm_boundary(base, "retirement_age", confirmed, lambda candidate: candidate, confirm,
                          lambda candidate: candidate.confirmed_successes)
        self.assertEqual(min(candidate.values["retirement_age"] for candidate in confirmed
                             if candidate.confirmed_successes), 70)
