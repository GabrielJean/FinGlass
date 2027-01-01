import csv
from collections import Counter
from datetime import date
from decimal import Decimal
from io import BytesIO, StringIO
from zipfile import ZipFile

from core.services.financial_calendar import financial_today
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from core.models import (
    AppSetting,
    ChequingAccount,
    ChequingTransaction,
    CreditCardAccount,
    CreditCardTransaction,
    FhsaAccount,
    Paycheck,
    RetirementPlan,
    RrspAccount,
    RrspAnnualLimit,
    RrspContribution,
    TfsaAccount,
    TfsaAnnualLimit,
    TfsaContribution,
    Transaction,
)
from core.services.tfsa_service import validate_tfsa_deposit_room_for_date


class ImportAndRoomRegressionTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="synthetic_review")
        self.client.force_login(self.user)
        self.year = financial_today().year - 1

    def post_json(self, path, data, expected_status=201):
        response = self.client.post(path, data, content_type="application/json")
        self.assertEqual(response.status_code, expected_status, response.content)
        return response.json()

    def set_room(self, kind, amount, year):
        response = self.client.put(
            f"/api/{kind}/opening-balance",
            {"opening_balance": amount, "base_year": year},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.client.get(f"/api/{kind}/opening-balance").json()["base_year"], year)

    def register_transaction(self, kind, account, month, amount, transaction_type, **extra):
        return self.post_json(f"/api/{kind}/contributions", {
            f"{kind}_account_id": account,
            "contribution_date": date(self.year, month, 1).isoformat(),
            "contribution_type": transaction_type,
            "amount": amount,
            **extra,
        })

    def upload_statement(self, path, repeat=1):
        header = b"date,activity_type,activity_sub_type,symbol,quantity,net_cash_amount,commission,description\n"
        row = b"2025-01-10,Trade,BUY,TEST.TO,1,100.00,0.00,Synthetic memo\n"
        return self.client.post(path, {"file": SimpleUploadedFile("synthetic.csv", header + row * repeat)})

    def test_acb_ledger_exposes_prices_and_running_totals(self):
        for month, kind, shares, amount, price, fee in (
            (1, "Buy", 10, 125, 0, 1),
            (2, "Return of Capital", 10, Decimal("0.25"), 0, 0),
            (3, "Sell", 2, 30, 15, 0),
        ):
            Transaction.objects.create(
                user=self.user, security="TEST.TO", trade_date=date(self.year, month, 1),
                transaction_type=kind, amount=amount, shares=shares, amount_per_share=price, commission=fee,
            )
        response = self.client.get("/api/ledger", {"security": "TEST.TO"})
        self.assertEqual(response.status_code, 200)
        buy, distribution, sell = response.json()
        self.assertEqual(buy["amount_per_share"], 12.5)
        self.assertEqual(buy["share_balance"], 10)
        self.assertEqual(buy["acb"], 126)
        self.assertIsNone(distribution["amount_per_share"])
        self.assertEqual(distribution["share_balance"], 10)
        self.assertEqual(distribution["acb"], 125.75)
        self.assertEqual(sell["amount_per_share"], 15)
        self.assertEqual(sell["share_balance"], 8)
        self.assertEqual(sell["acb"], 100.6)
        self.assertEqual(sell["capital_gain"], 4.85)

    def test_securities_overview_uses_one_trade_query_and_matches_detailed_ledgers(self):
        for security, day, kind, shares, amount, fee in (
            ("SYN-B", 10, "Sell", 3, 51, 1),
            ("SYN-A", 10, "Buy", 2, 4, 0),
            ("SYN-B", 10, "Return of Capital", 0, 2, 0),
            ("SYN-A", 10, "Sell", 2, 7, 0),
            ("SYN-B", 9, "Buy", 5, 60, 0),
            ("SYN-B", 11, "Sell", 1, 17, 0),
        ):
            Transaction.objects.create(
                user=self.user, security=security, trade_date=date(self.year, 1, day),
                transaction_type=kind, amount=amount, shares=shares, commission=fee,
            )
        other_user = get_user_model().objects.create_user(username="synthetic_other_investor")
        for security in ("SYN-B", "SYN-OTHER"):
            Transaction.objects.create(
                user=other_user, security=security, trade_date=date(self.year, 1, 8),
                transaction_type="Buy", amount=10, shares=1,
            )

        with CaptureQueriesContext(connection) as queries:
            overview = self.client.get("/api/securities")
        self.assertEqual(overview.status_code, 200, overview.content)
        trade_table = connection.ops.quote_name(Transaction._meta.db_table)
        trade_queries = [query for query in queries if f"FROM {trade_table}" in query["sql"]]
        self.assertEqual(len(trade_queries), 1)

        securities = overview.json()
        self.assertEqual([row["security"] for row in securities], ["SYN-A", "SYN-B"])
        for row in securities:
            response = self.client.get("/api/ledger", {"security": row["security"]})
            self.assertEqual(response.status_code, 200, response.content)
            ledger = response.json()
            latest = ledger[-1]
            for field in ("share_balance", "acb", "acb_per_share"):
                self.assertEqual(row[field], latest[field])
            self.assertEqual(row["transaction_count"], len(ledger))
            self.assertEqual(row["realized_capital_gain"], round(sum(trade["capital_gain"] for trade in ledger), 4))
        self.assertEqual([row["transaction_count"] for row in securities], [2, 4])

    def test_staged_trade_memo_survives_edit_and_cross_path_reimport(self):
        review = self.upload_statement("/api/import/review")
        self.assertEqual(review.status_code, 201)
        batch = review.json()
        row = batch["rows"][0]
        self.assertEqual(row["memo"], "Synthetic memo")
        edit = self.client.put(
            f"/api/import/review/{batch['batch_id']}/rows/{row['id']}", row, content_type="application/json",
        )
        self.assertEqual(edit.status_code, 200, edit.content)
        self.post_json(f"/api/import/review/{batch['batch_id']}/commit", {}, expected_status=200)
        self.assertEqual(Transaction.objects.get().memo, "Synthetic memo")
        direct = self.upload_statement("/api/import/activities-csv")
        self.assertEqual(direct.status_code, 200, direct.content)
        self.assertEqual(direct.json()["inserted"], 0)
        self.assertEqual(Transaction.objects.count(), 1)

    def test_removing_first_trade_promotes_overlap_from_second_file(self):
        content = (
            b"date,activity_type,activity_sub_type,symbol,quantity,net_cash_amount,commission,description\n"
            b"2025-01-10,Trade,BUY,TEST.TO,1,100.00,0.00,Synthetic memo\n"
        )
        batch = self.client.post("/api/import/review", {
            "file": [SimpleUploadedFile(f"synthetic_{i}.csv", content) for i in range(2)],
        }).json()
        first, second = batch["rows"]
        self.assertTrue(second["is_duplicate"])
        url = f"/api/import/review/{batch['batch_id']}"
        result = self.client.delete(f"{url}/rows/{first['id']}")
        self.assertEqual(result.json()["duplicate_reasons"], {str(second["id"]): ""})
        self.assertEqual(self.post_json(f"{url}/commit", {}, expected_status=200)["inserted"], 1)

    def test_holdings_preview_identifies_superseded_positions(self):
        from core.models import HoldingSnapshot

        content = (
            b"as_of,account_name,account_number,symbol,quantity,book_value_cad,market_value,market_price\n"
            b"2026-01-01,Sample,ACT_TFSA_001,TEST.TO,1,10,10,10\n"
            b"2026-01-01,Sample,ACT_TFSA_001,TEST.TO,2,20,20,10\n"
        )
        response = self.client.post("/api/import/holdings-csv", {
            "file": SimpleUploadedFile("synthetic.csv", content), "preview_only": "true",
        })
        self.assertEqual([row["superseded"] for row in response.json()["rows"]], [True, False])
        self.assertFalse(HoldingSnapshot.objects.exists())

    def test_committed_import_reviews_reject_edits_and_deletes_and_allow_retry(self):
        review = self.upload_statement("/api/import/review", repeat=3)
        self.assertEqual(review.status_code, 201, review.content)
        batch = review.json()
        batch_id = batch["batch_id"]
        review_url = f"/api/import/review/{batch_id}"
        first, second, third = batch["rows"]
        edit_url = f"{review_url}/rows/{first['id']}"
        remove_url = f"{review_url}/rows/{third['id']}"

        payload = {**first, "amount": 150}
        self.assertEqual(self.client.put(edit_url, payload, content_type="application/json").status_code, 200)
        self.assertEqual(self.client.delete(remove_url).status_code, 200)
        result = self.post_json(f"{review_url}/commit", {}, expected_status=200)
        self.assertEqual(result["inserted"], 2)
        committed = self.client.get(review_url).json()
        self.assertEqual(committed["batch"]["status"], "committed")
        self.assertEqual([row["id"] for row in committed["rows"]], [first["id"], second["id"]])

        self.assertEqual(self.client.put(edit_url, {**payload, "amount": 200}, content_type="application/json").status_code, 409)
        self.assertEqual(self.client.delete(edit_url).status_code, 409)
        self.assertEqual(self.client.delete(remove_url).status_code, 404)
        again = self.post_json("/api/import/review/commit", {"batch_id": batch_id}, expected_status=200)
        self.assertEqual(again, {"inserted": 0, "parsed": 0, "already_committed": True})
        self.assertEqual(self.client.get(review_url).json(), committed)
        self.assertCountEqual(
            Transaction.objects.filter(user=self.user).values_list("amount", flat=True),
            [Decimal(100), Decimal(150)],
        )

        other_user = get_user_model().objects.create_user(username="synthetic_other_reviewer")
        self.client.force_login(other_user)
        self.assertEqual(self.client.get(review_url).status_code, 404)
        self.assertEqual(self.client.put(edit_url, payload, content_type="application/json").status_code, 404)
        self.assertEqual(self.client.delete(edit_url).status_code, 404)
        self.post_json(f"{review_url}/commit", {}, expected_status=404)

    def test_django_admin_displays_import_reviews_without_status_or_row_changes(self):
        self.user.is_staff = True
        self.user.is_superuser = True
        self.user.save(update_fields=["is_staff", "is_superuser"])
        review = self.upload_statement("/api/import/review").json()
        batch_id = review["batch_id"]
        admin_url = f"/admin/core/importbatch/{batch_id}"
        response = self.client.get(f"{admin_url}/change/")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertContains(response, "TEST.TO")
        mutation = self.client.post(f"{admin_url}/change/", {"status": "committed"})
        self.assertEqual(mutation.status_code, 403)
        self.assertEqual(self.client.get(f"{admin_url}/delete/").status_code, 403)
        self.assertEqual(self.client.get(f"/api/import/review/{batch_id}").json()["batch"]["status"], "staged")

    def test_staged_import_preserves_legitimate_repeated_trades(self):
        self.assertEqual(self.upload_statement("/api/import/activities-csv").status_code, 200)
        review = self.upload_statement("/api/import/review", repeat=2)
        self.assertEqual(review.status_code, 201)
        result = self.post_json(
            f"/api/import/review/{review.json()['batch_id']}/commit", {}, expected_status=200,
        )
        self.assertEqual(result["inserted"], 1)
        self.assertEqual(Transaction.objects.count(), 2)

    def test_direct_and_review_import_produce_the_same_ordered_ledger(self):
        header = b"Date,Activity Type,Activity Sub Type,Symbol,Quantity,Unit Price,Net Cash Amount,Commission,Description\n"
        sell = b"2025-01-10,Trade,SELL,test.to,-1.12345678,,19.9483286,0.0000006,Synthetic sale\n"
        buy = b'2025-01-10,Trade,BUY,test.to,1.12345678,$10.01,,"($0.0123456)",Synthetic buy\n'
        earlier = b"2025-01-09,Trade,BUY,test.to,1,,8.00,0,Synthetic earlier buy\n"

        def upload(path):
            return self.client.post(path, {"files": [
                SimpleUploadedFile("synthetic.csv", header + sell + buy + earlier),
                SimpleUploadedFile("synthetic_overlap.csv", header + sell),
            ]})

        def ledger():
            response = self.client.get("/api/ledger", {"security": "TEST.TO"})
            self.assertEqual(response.status_code, 200, response.content)
            return [{key: value for key, value in row.items() if key != "id"} for row in response.json()]

        direct = upload("/api/import/activities-csv")
        self.assertEqual(direct.status_code, 200, direct.content)
        self.assertEqual(direct.json()["inserted"], 3)
        direct_ledger = ledger()
        self.assertEqual([row["memo"] for row in direct_ledger], [
            "Synthetic earlier buy", "Synthetic buy", "Synthetic sale",
        ])
        self.assertEqual(upload("/api/import/activities-csv").json()["inserted"], 0)

        reviewer = get_user_model().objects.create_user(username="synthetic_trade_reviewer")
        self.client.force_login(reviewer)
        review = upload("/api/import/review")
        self.assertEqual(review.status_code, 201, review.content)
        batch = review.json()
        self.assertEqual(batch["duplicate_in_upload"], 1)
        row = batch["rows"][1]
        self.assertEqual(row["memo"], "Synthetic buy")
        edit = self.client.put(
            f"/api/import/review/{batch['batch_id']}/rows/{row['id']}",
            {**row, "trade_date": "2025/01/10", "security": " test.to "},
            content_type="application/json",
        )
        self.assertEqual(edit.status_code, 200, edit.content)
        commit = self.post_json(f"/api/import/review/{batch['batch_id']}/commit", {}, expected_status=200)
        self.assertEqual(commit["inserted"], 3)
        self.assertEqual(ledger(), direct_ledger)
        self.assertEqual(upload("/api/import/activities-csv").json()["inserted"], 0)

    def test_manual_add_requires_confirmation_for_matching_transactions(self):
        trade = dict(security="TEST", transaction_type="Buy", amount=100, shares=5, trade_date="2025-01-01")
        self.post_json("/api/transactions", trade)
        self.post_json("/api/transactions", dict(trade, memo="Other note"), 409)
        self.post_json("/api/transactions", dict(trade, allow_duplicate=True))
        self.assertEqual(Transaction.objects.count(), 2)
        for kind in ("tfsa", "rrsp", "fhsa"):
            with self.subTest(kind=kind):
                if kind == "fhsa":
                    response = self.client.put("/api/fhsa/opening-balance", {
                        "opening_balance": 0, "history_complete": True, "base_year": self.year,
                    }, content_type="application/json")
                    self.assertEqual(response.status_code, 200, response.content)
                else:
                    self.set_room(kind, 1000, self.year)
                account = self.post_json(f"/api/{kind}/accounts", {"account_name": "Sample"})["id"]
                path = f"/api/{kind}/contributions"
                payload = {f"{kind}_account_id": account, "contribution_type": "Deposit",
                           "contribution_date": date(self.year, 2, 1).isoformat(), "amount": 20}
                self.post_json(path, payload)
                self.post_json(path, dict(payload, memo="Other note"), 409)
                self.post_json(path, dict(payload, allow_duplicate=True))
                self.assertEqual(len(self.client.get(f"/api/{kind}/transactions").json()), 2)

    def test_registered_account_transfer_endpoints_protect_both_legs(self):
        for kind in ("tfsa", "rrsp"):
            with self.subTest(kind=kind):
                self.set_room(kind, 1000, self.year)
                source = self.post_json(f"/api/{kind}/accounts", {"account_name": "Synthetic source"})["id"]
                destination = self.post_json(f"/api/{kind}/accounts", {"account_name": "Synthetic destination"})["id"]
                summary_url = f"/api/{kind}/summary"
                room_before = self.client.get(summary_url).json()["total_remaining"]
                payload = {
                    f"from_{kind}_account_id": source,
                    f"to_{kind}_account_id": source,
                    "transfer_date": date(self.year, 2, 3).isoformat(),
                    "amount": 25,
                    "memo": "",
                }
                rejected = self.client.post(f"/api/{kind}/transfers", payload, content_type="application/json")
                self.assertEqual(rejected.status_code, 400, rejected.content)
                payload[f"to_{kind}_account_id"] = destination
                self.post_json(f"/api/{kind}/transfers", payload)
                self.post_json(f"/api/{kind}/transfers", dict(payload, memo="Other note"), 409)
                rows = self.client.get(f"/api/{kind}/transactions").json()
                self.assertCountEqual(
                    [(row[f"{kind}_account_id"], row["contribution_type"], Decimal(str(row["amount"])), row["memo"])
                     for row in rows],
                    [(source, "Withdrawal", Decimal(25), "[Transfer to Synthetic destination]"),
                     (destination, "Deposit", Decimal(25), "[Transfer from Synthetic source]")],
                )
                self.assertEqual(self.client.get(summary_url).json()["total_remaining"], room_before)
                self.assertTrue(rows[0]["transfer_id"])
                self.assertEqual(rows[0]["transfer_id"], rows[1]["transfer_id"])
                tx_url = f"/api/{kind}/transactions/{rows[0]['id']}"
                update = self.client.put(tx_url, {
                    f"{kind}_account_id": destination, "contribution_date": payload["transfer_date"],
                    "contribution_type": "Deposit", "amount": 50,
                }, content_type="application/json")
                self.assertEqual(update.status_code, 400, update.content)
                account_delete = self.client.delete(f"/api/{kind}/accounts/{source}")
                self.assertEqual(account_delete.status_code, 400, account_delete.content)
                contribution_model = TfsaContribution if kind == "tfsa" else RrspContribution
                counterpart = contribution_model.objects.filter(pk=rows[1]["id"])
                counterpart.update(amount=30)
                self.assertEqual(self.client.delete(tx_url).status_code, 400)
                self.assertEqual(len(self.client.get(f"/api/{kind}/transactions").json()), 2)
                counterpart.update(amount=25)
                self.assertEqual(self.client.delete(tx_url).json(), {"deleted": 2})
                self.assertEqual(self.client.get(f"/api/{kind}/transactions").json(), [])
                self.assertEqual(self.client.get(summary_url).json()["total_remaining"], room_before)

    def test_legacy_transfer_legs_are_preserved_without_guessing_a_pair(self):
        for kind, account_model, contribution_model in (
            ("tfsa", TfsaAccount, TfsaContribution), ("rrsp", RrspAccount, RrspContribution),
        ):
            with self.subTest(kind=kind):
                self.set_room(kind, 1000, self.year)
                account = account_model.objects.create(user=self.user, account_name="Synthetic legacy")
                payload = {
                    f"{kind}_account_id": account.pk, "contribution_date": f"{self.year}-01-01",
                    "contribution_type": "Deposit", "amount": 25, "memo": "[Transfer from Synthetic source]",
                }
                self.post_json(f"/api/{kind}/contributions", payload, expected_status=400)
                row = contribution_model.objects.create(user=self.user, **payload)
                tx_url = f"/api/{kind}/transactions/{row.pk}"
                self.assertEqual(self.client.delete(tx_url).status_code, 400)
                self.assertEqual(self.client.put(tx_url, payload, content_type="application/json").status_code, 400)
                self.assertEqual(self.client.delete(f"/api/{kind}/accounts/{account.pk}").status_code, 400)
                self.assertTrue(contribution_model.objects.filter(pk=row.pk, transfer_id__isnull=True).exists())

    def test_registered_transfer_legs_are_read_only_in_admin(self):
        self.user.is_staff = True
        self.user.is_superuser = True
        self.user.save(update_fields=["is_staff", "is_superuser"])
        for kind in ("tfsa", "rrsp"):
            with self.subTest(kind=kind):
                self.set_room(kind, 1000, self.year)
                source = self.post_json(f"/api/{kind}/accounts", {"account_name": "Synthetic source"})["id"]
                destination = self.post_json(f"/api/{kind}/accounts", {"account_name": "Synthetic destination"})["id"]
                self.post_json(f"/api/{kind}/transfers", {
                    f"from_{kind}_account_id": source, f"to_{kind}_account_id": destination,
                    "amount": 25, "transfer_date": "2024-02-03",
                })
                leg = self.client.get(f"/api/{kind}/transactions").json()[0]["id"]
                contribution_admin = f"/admin/core/{kind}contribution/{leg}"
                self.assertEqual(self.client.get(f"{contribution_admin}/change/").status_code, 200)
                self.assertEqual(self.client.post(f"{contribution_admin}/change/", {}).status_code, 403)
                self.assertEqual(self.client.get(f"{contribution_admin}/delete/").status_code, 403)
                self.assertEqual(self.client.get(f"/admin/core/{kind}account/{source}/delete/").status_code, 403)
                self.assertEqual(len(self.client.get(f"/api/{kind}/transactions").json()), 2)

    def test_registered_transfer_csv_preserves_pairs_and_rolls_back_invalid_replacement(self):
        for kind in ("tfsa", "rrsp"):
            with self.subTest(kind=kind):
                def upload(destination):
                    content = (
                        "Date,Account,Type,Amount,Destination Account\n"
                        f"2024-01-01,Synthetic source,Transfer,20,{destination}\n"
                    )
                    return self.client.post(f"/api/{kind}/import-csv", {
                        "file": SimpleUploadedFile("synthetic.csv", content.encode()),
                        "overwrite_mode": "replace_all", "overwrite_confirm": "REPLACE",
                    })

                imported = upload("Synthetic destination")
                self.assertEqual(imported.status_code, 200, imported.content)
                rows = self.client.get(f"/api/{kind}/transactions").json()
                self.assertEqual(len(rows), 2)
                self.assertTrue(rows[0]["transfer_id"])
                self.assertEqual(rows[0]["transfer_id"], rows[1]["transfer_id"])
                invalid = upload("Synthetic source")
                self.assertEqual(invalid.status_code, 400, invalid.content)
                self.assertEqual(self.client.get(f"/api/{kind}/transactions").json(), rows)

    def test_registered_transfer_backup_replays_distinct_pairs_and_rejects_a_partial_pair(self):
        for kind in ("tfsa", "rrsp"):
            self.set_room(kind, 1000, self.year)
            source = self.post_json(f"/api/{kind}/accounts", {"account_name": "Synthetic source"})["id"]
            destination = self.post_json(f"/api/{kind}/accounts", {"account_name": "Synthetic destination"})["id"]
            for confirmed in (False, True):
                self.post_json(f"/api/{kind}/transfers", {
                    f"from_{kind}_account_id": source, f"to_{kind}_account_id": destination,
                    "allow_duplicate": confirmed, "amount": 25, "transfer_date": "2024-02-03",
                })

        archive = self.client.get("/api/export/all")
        self.assertEqual(archive.status_code, 200, archive.content)
        recipient = get_user_model().objects.create_user(username="synthetic_transfer_backup_target")
        self.client.force_login(recipient)
        for _ in range(2):
            response = self.client.post("/api/import/full-backup", {
                "file": SimpleUploadedFile("synthetic.zip", archive.content),
            })
            self.assertEqual(response.status_code, 200, response.content)
            for kind in ("tfsa", "rrsp"):
                rows = self.client.get(f"/api/{kind}/transactions").json()
                counts = Counter(row["transfer_id"] for row in rows)
                self.assertNotIn(None, counts)
                self.assertCountEqual(counts.values(), [2, 2])

        before = self.client.get("/api/tfsa/transactions").json()
        for damage in ("missing leg", "subprecision amount"):
            with self.subTest(damage=damage):
                damaged = BytesIO()
                with ZipFile(BytesIO(archive.content)) as original, ZipFile(damaged, "w") as replacement:
                    for name in original.namelist():
                        content = original.read(name)
                        if name.startswith("tfsa_contributions_"):
                            rows = list(csv.reader(StringIO(content.decode())))
                            if damage == "missing leg":
                                del rows[1]
                            else:
                                amount_column = rows[0].index("Amount")
                                for row in rows[1:]:
                                    row[amount_column] = "0.0000001"
                            output = StringIO()
                            csv.writer(output).writerows(rows)
                            content = output.getvalue()
                        replacement.writestr(name, content)

                rejected = self.client.post("/api/import/full-backup", {
                    "file": SimpleUploadedFile("synthetic_damaged.zip", damaged.getvalue()),
                    "clear_existing": "true",
                })
                self.assertEqual(rejected.status_code, 400, rejected.content)
                self.assertIn("incomplete registered-account transfer", rejected.json()["error"])
                self.assertEqual(self.client.get("/api/tfsa/transactions").json(), before)

    def test_archive_round_trip_preserves_multiplicity_and_room_configuration(self):
        self.set_room("tfsa", 1000, self.year)
        self.set_room("rrsp", 2000, self.year)
        TfsaAnnualLimit.objects.create(user=self.user, year=self.year + 1, annual_limit=100)
        RrspAnnualLimit.objects.create(user=self.user, year=self.year + 1, annual_limit=200)
        Paycheck.objects.create(
            user=self.user, pay_date=date(self.year, 1, 10), cheque_number="ACT10000001",
            gross=100, taxes=10, deductions=5, net=85,
        )
        RetirementPlan.objects.create(user=self.user, name="Synthetic plan", plan_data={"household": {"age": 60}})
        rrsp = RrspAccount.objects.create(user=self.user, account_name="Synthetic RRSP")
        RrspContribution.objects.create(
            user=self.user, rrsp_account=rrsp, contribution_date=date(self.year, 1, 15),
            contribution_type="Withdrawal", amount=25, is_unused_refund=True,
        )
        for _ in range(2):
            Transaction.objects.create(
                user=self.user, security="TEST.TO", trade_date=date(self.year, 1, 10),
                transaction_type="Buy", amount=100, shares=1, memo="Synthetic trade",
            )

        archive = self.client.get("/api/export/all")
        self.assertEqual(archive.status_code, 200)
        recipient = get_user_model().objects.create_user(username="synthetic_recipient")
        self.client.force_login(recipient)
        for operation in ("false", "false", "true"):
            restore = self.client.post("/api/import/full-backup", {
                "file": SimpleUploadedFile("synthetic.zip", archive.content),
                "clear_existing": operation,
            })
            self.assertEqual(restore.status_code, 200, restore.content)
            self.assertEqual(Transaction.objects.filter(user=recipient).count(), 2)
            self.assertEqual(Paycheck.objects.get(user=recipient).net, Decimal(85))
            self.assertEqual(RetirementPlan.objects.get(user=recipient).plan_data, {"household": {"age": 60}})
            self.assertTrue(RrspContribution.objects.get(user=recipient).is_unused_refund)
            self.assertEqual(TfsaAnnualLimit.objects.get(user=recipient).annual_limit, Decimal(100))
            self.assertEqual(RrspAnnualLimit.objects.get(user=recipient).annual_limit, Decimal(200))
            settings = dict(AppSetting.objects.filter(user=recipient).values_list("key", "value"))
            self.assertEqual(Decimal(settings["tfsa_opening_balance"]), Decimal(1000))
            self.assertEqual(Decimal(settings["rrsp_opening_balance"]), Decimal(2000))

    def test_archive_preserves_registered_accounts_with_identical_metadata(self):
        recipient = get_user_model().objects.create_user(username="synthetic_backup_recipient")
        for account_model, transaction_model, foreign_key, kind in (
            (TfsaAccount, TfsaContribution, "tfsa_account", "TFSA"),
            (RrspAccount, RrspContribution, "rrsp_account", "RRSP"),
        ):
            accounts = [
                account_model.objects.create(user=self.user, account_name=f"Synthetic {kind}", opening_balance=12)
                for _ in range(2)
            ]
            account_model.objects.create(
                user=self.user, account_name=f"Synthetic empty {kind}",
                account_number=f"ACT_{kind}_001", opening_balance=34,
            )
            for account, amount in zip(accounts, (25, 50)):
                transaction_model.objects.create(
                    user=self.user, **{foreign_key: account}, contribution_date=date(2024, 1, 1),
                    contribution_type="Deposit", amount=amount,
                )

        exported = self.client.get("/api/export/all")
        self.assertEqual(exported.status_code, 200, exported.content)
        self.client.force_login(recipient)
        for clear_existing in ("false", "false", "true"):
            response = self.client.post("/api/import/full-backup", {
                "file": SimpleUploadedFile("synthetic.zip", exported.content),
                "clear_existing": clear_existing,
            })
            self.assertEqual(response.status_code, 200, response.content)
            for account_model, transaction_model, foreign_key, kind in (
                (TfsaAccount, TfsaContribution, "tfsa_account_id", "TFSA"),
                (RrspAccount, RrspContribution, "rrsp_account_id", "RRSP"),
            ):
                accounts = account_model.objects.filter(user=recipient)
                self.assertEqual(accounts.count(), 3)
                self.assertEqual(accounts.filter(account_name=f"Synthetic {kind}", opening_balance=12).count(), 2)
                empty = accounts.get(account_name=f"Synthetic empty {kind}")
                self.assertEqual((empty.account_number, empty.opening_balance), (f"ACT_{kind}_001", Decimal(34)))
                entries = transaction_model.objects.filter(user=recipient)
                ref_field = foreign_key.removesuffix("_id") + "__backup_reference"
                self.assertCountEqual(
                    entries.values_list(ref_field, "amount"),
                    transaction_model.objects.filter(user=self.user).values_list(ref_field, "amount"),
                )
                self.assertEqual(
                    set(entries.values_list(foreign_key, flat=True)),
                    set(accounts.exclude(pk=empty.pk).values_list("id", flat=True)),
                )

    def test_legacy_registered_contributions_still_restore_by_account_name(self):
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            for kind in ("tfsa", "rrsp"):
                archive.writestr(
                    f"{kind}_contributions_legacy.csv",
                    "Account Name,Contribution Date,Amount,Contribution Type\n"
                    "Synthetic existing account,2024-01-01,25,Deposit\n",
                )
        tfsa = TfsaAccount.objects.create(user=self.user, account_name="Synthetic existing account")
        rrsp = RrspAccount.objects.create(user=self.user, account_name="Synthetic existing account")
        for _ in range(2):
            response = self.client.post("/api/import/full-backup", {
                "file": SimpleUploadedFile("legacy.zip", buffer.getvalue()),
            })
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(TfsaContribution.objects.get(user=self.user).tfsa_account, tfsa)
            self.assertEqual(RrspContribution.objects.get(user=self.user).rrsp_account, rrsp)

    def test_partial_registered_account_restore_keeps_contributions_and_invalid_reference_rolls_back(self):
        account = TfsaAccount.objects.create(user=self.user, account_name="Synthetic existing TFSA")
        deposit = TfsaContribution.objects.create(
            user=self.user, tfsa_account=account, contribution_date=date(2024, 1, 1),
            contribution_type="Deposit", amount=25,
        )
        accounts_csv = (
            "Account Name,Opening Balance,Account Reference\n"
            "Synthetic archived TFSA,0,00000000-0000-4000-8000-000000000001\n"
        )

        def restore(contributions=None):
            buffer = BytesIO()
            with ZipFile(buffer, "w") as archive:
                archive.writestr("tfsa_accounts_partial.csv", accounts_csv)
                if contributions is not None:
                    archive.writestr("tfsa_contributions_partial.csv", contributions)
            return self.client.post("/api/import/full-backup", {
                "file": SimpleUploadedFile("synthetic.zip", buffer.getvalue()), "clear_existing": "true",
            })

        response = restore()
        self.assertEqual(response.status_code, 200, response.content)
        self.assertTrue(TfsaContribution.objects.filter(pk=deposit.pk, tfsa_account=account).exists())
        self.assertEqual(TfsaAccount.objects.filter(user=self.user).count(), 2)

        response = restore(
            "Account Name,Contribution Date,Amount,Contribution Type,Account Reference\n"
            "Synthetic archived TFSA,2024-01-01,50,Deposit,00000000-0000-4000-8000-000000000002\n"
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("Invalid TFSA account reference", response.json()["error"])
        self.assertTrue(TfsaContribution.objects.filter(pk=deposit.pk, tfsa_account=account).exists())
        self.assertEqual(TfsaAccount.objects.filter(user=self.user).count(), 2)

    def test_partial_banking_archive_preserves_account_metadata_across_restores(self):
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr("chequing_accounts_synthetic.csv", "Provider,Label\nWealthSimple,Synthetic Chequing\n")
            archive.writestr(
                "chequing_synthetic.csv",
                "Account Label,Transaction Date,Description,Amount,Balance,Is Hidden\n"
                "Synthetic Chequing,2024-01-01,Sample Cafe,-5,0,true\n"
                "Synthetic Chequing,2024-01-01,Sample Cafe,-5,0,true\n",
            )
            archive.writestr(
                "credit_cards_synthetic.csv",
                "Provider,Transaction Date,Amount,Card Label\n"
                "rogers,2024-01-01,5,Synthetic Card\n"
                "rogers,2024-01-01,5,Synthetic Card\n",
            )

        for index, clear_existing in enumerate(("false", "false", "true")):
            response = self.client.post("/api/import/backup", {
                "file": SimpleUploadedFile("synthetic.zip", buffer.getvalue()),
                "clear_existing": clear_existing,
            })
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(ChequingAccount.objects.get(user=self.user).provider, "WealthSimple")
            self.assertEqual(CreditCardAccount.objects.get(user=self.user).label, "Synthetic Card")
            cards = CreditCardTransaction.objects.filter(user=self.user)
            chequing = ChequingTransaction.objects.filter(user=self.user)
            self.assertEqual(cards.count(), 2)
            self.assertEqual(chequing.count(), 2)
            self.assertEqual(chequing.filter(balance=0, is_hidden=index != 1).count(), 2)
            if index == 0:
                cards.update(is_hidden=True, merchant_category="Synthetic category")
                chequing.update(is_hidden=False, category="Synthetic category")
            elif index == 1:
                self.assertEqual(cards.filter(is_hidden=True, merchant_category="Synthetic category").count(), 2)
                self.assertEqual(chequing.filter(category="Synthetic category").count(), 2)

    def test_current_banking_backup_replays_after_local_edits(self):
        for _ in range(2):
            ChequingTransaction.objects.create(
                user=self.user, account_label="Synthetic chequing", transaction_date=date(2024, 1, 1),
                description="Sample Cafe", amount=-5, balance=0,
            )
            CreditCardTransaction.objects.create(
                user=self.user, provider="rogers_bank", card_label="Synthetic card",
                transaction_date=date(2024, 1, 1), merchant_name="Sample Cafe", amount=5,
            )
        archive = self.client.get("/api/export/all")
        self.assertEqual(archive.status_code, 200, archive.content)
        recipient = get_user_model().objects.create_user(username="synthetic_banking_recipient")
        self.client.force_login(recipient)
        for index in range(2):
            response = self.client.post("/api/import/full-backup", {
                "file": SimpleUploadedFile("synthetic.zip", archive.content),
            })
            self.assertEqual(response.status_code, 200, response.content)
            chequing = ChequingTransaction.objects.filter(user=recipient)
            cards = CreditCardTransaction.objects.filter(user=recipient)
            self.assertCountEqual(
                chequing.values_list("backup_reference", flat=True),
                ChequingTransaction.objects.filter(user=self.user).values_list("backup_reference", flat=True),
            )
            self.assertCountEqual(
                cards.values_list("backup_reference", flat=True),
                CreditCardTransaction.objects.filter(user=self.user).values_list("backup_reference", flat=True),
            )
            if index == 0:
                chequing.update(account_label="Synthetic renamed chequing")
                cards.update(card_label="Synthetic renamed card", merchant_name="Synthetic corrected merchant")
            else:
                self.assertEqual(chequing.filter(account_label="Synthetic renamed chequing").count(), 2)
                self.assertEqual(cards.filter(card_label="Synthetic renamed card", merchant_name="Synthetic corrected merchant").count(), 2)

    def test_late_fhsa_error_rolls_back_other_sections(self):
        original = Transaction.objects.create(
            user=self.user, security="TEST.TO", trade_date=date(2024, 1, 1),
            transaction_type="Buy", amount=100, shares=1,
        )
        buffer = BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr(
                "transactions_synthetic.csv",
                "Security,Trade Date,Transaction Type,Amount,Shares\nTEST.TO,2024-01-02,Buy,200,1\n",
            )
            archive.writestr("registered_room_synthetic.csv", "Key,Value\ntfsa_opening_balance,200\n")
            archive.writestr(
                "fhsa_contributions_synthetic.csv",
                "Account Name,Contribution Date,Amount,Contribution Type\nSynthetic FHSA,2024-01-01,0,Deposit\n",
            )

        response = self.client.post("/api/import/full-backup", {
            "file": SimpleUploadedFile("synthetic.zip", buffer.getvalue()),
            "clear_existing": "true",
        })
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("Invalid FHSA amount", response.json()["error"])
        self.assertEqual(list(Transaction.objects.filter(user=self.user)), [original])
        self.assertFalse(AppSetting.objects.filter(user=self.user, key="tfsa_opening_balance").exists())
        self.assertFalse(FhsaAccount.objects.filter(user=self.user).exists())

    def test_tfsa_import_excess_is_an_estimate_until_opening_room_is_set(self):
        self.year = financial_today().year
        response = self.client.post("/api/tfsa/import-csv", {
            "file": SimpleUploadedFile(
                "synthetic.csv",
                f"date,account,type,amount\n{self.year}-01-01,Synthetic TFSA,Deposit,1200\n"
                f"{self.year}-01-01,,AnnualLimit,1000\n".encode(),
            ),
            "overwrite_mode": "replace_all",
            "overwrite_confirm": "REPLACE",
        })
        self.assertEqual(response.status_code, 200, response.content)
        summary = self.client.get("/api/tfsa/summary").json()
        self.assertFalse(summary["opening_balance_confirmed"])
        self.assertEqual(summary["over_contribution_amount"], 200)

        AppSetting.objects.filter(user=self.user, key="tfsa_opening_balance_inferred").delete()
        summary = self.client.get("/api/tfsa/summary").json()
        self.assertFalse(summary["opening_balance_confirmed"])
        self.assertEqual(summary["over_contribution_amount"], 200)

        warning = self.register_transaction("tfsa", summary["accounts"][0]["id"], 1, 50, "Deposit")
        self.assertIn("Possible TFSA excess of $250.00", warning["warning"])

        self.set_room("tfsa", 1500, self.year)
        summary = self.client.get("/api/tfsa/summary").json()
        self.assertTrue(summary["opening_balance_confirmed"])
        self.assertEqual(summary["over_contribution_amount"], 0)
        self.assertEqual(summary["total_remaining"], 250)

        self.set_room("tfsa", 0, self.year)
        summary = self.client.get("/api/tfsa/summary").json()
        self.assertTrue(summary["opening_balance_confirmed"])
        self.assertEqual(summary["over_contribution_amount"], 1250)

    def test_tfsa_baseline_stays_fixed_and_corrective_withdrawal_leaves_only_ordinary_room(self):
        self.year = financial_today().year
        self.set_room("tfsa", 1000, self.year)
        account = self.post_json("/api/tfsa/accounts", {"account_name": "Synthetic TFSA"})["id"]
        warning = self.register_transaction("tfsa", account, 1, 1500, "Deposit")
        self.assertIn("$500.00", warning["warning"])
        summary = self.client.get("/api/tfsa/summary").json()
        self.assertEqual(summary["total_available_room"], 1000)
        self.assertEqual(summary["taxable_excess_amount"], 500)
        self.register_transaction("tfsa", account, 1, 700, "Withdrawal")
        summary = self.client.get("/api/tfsa/summary").json()
        self.assertEqual(summary["taxable_excess_amount"], 0)
        self.assertEqual(summary["total_remaining"], 0)
        self.assertEqual(summary["room_withdrawals_pending"], 200)
        TfsaAnnualLimit.objects.create(user=self.user, year=self.year + 1, annual_limit=0)
        next_year = validate_tfsa_deposit_room_for_date(self.user.id, 200, date(self.year + 1, 1, 1))
        self.assertTrue(next_year["valid"])
        self.assertEqual(next_year["remaining_before"], 200)
        earlier = validate_tfsa_deposit_room_for_date(self.user.id, 100, date(self.year - 1, 1, 1))
        self.assertIsNone(earlier["projected_taxable_excess_amount"])

    def test_rrsp_only_unused_contribution_refund_clears_outstanding_excess(self):
        self.set_room("rrsp", 1000, self.year)
        account = self.post_json("/api/rrsp/accounts", {"account_name": "Synthetic RRSP"})["id"]
        self.register_transaction("rrsp", account, 1, 3500, "Deposit", is_unused=True)
        self.register_transaction("rrsp", account, 2, 500, "Withdrawal")
        summary = self.client.get("/api/rrsp/summary").json()
        self.assertEqual(summary["taxable_excess_amount"], 500)
        self.register_transaction("rrsp", account, 3, 500, "Withdrawal", is_unused_refund=True)
        summary = self.client.get("/api/rrsp/summary").json()
        self.assertEqual(summary["taxable_excess_amount"], 0)
        self.assertEqual(summary["unused_contributions"], 3000)
