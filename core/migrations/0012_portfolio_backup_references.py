from uuid import uuid4

from django.db import migrations, models


def backfill_references(apps, schema_editor):
    database = schema_editor.connection.alias
    for model_name in ("TfsaAccount", "RrspAccount", "CreditCardTransaction", "ChequingTransaction"):
        records = apps.get_model("core", model_name).objects.using(database)
        while batch := list(records.filter(backup_reference__isnull=True).order_by("pk")[:500]):
            for record in batch:
                record.backup_reference = uuid4()
            records.bulk_update(batch, ["backup_reference"])


class Migration(migrations.Migration):
    dependencies = [("core", "0011_importbatchrow_memo_rrspcontribution_unused_refund")]

    tables = (
        ("tfsaaccount", "tfsa_user_backup_ref_unique"),
        ("rrspaccount", "rrsp_user_backup_ref_unique"),
        ("creditcardtransaction", "credit_card_tx_user_backup_ref"),
        ("chequingtransaction", "chequing_tx_user_backup_ref"),
    )
    operations = [
        migrations.AddField(
            model_name=table, name="backup_reference", field=models.UUIDField(editable=False, null=True),
        )
        for table, _ in tables
    ] + [
        migrations.RunPython(backfill_references, migrations.RunPython.noop),
    ] + [
        migrations.AlterField(
            model_name=table, name="backup_reference", field=models.UUIDField(default=uuid4, editable=False),
        )
        for table, _ in tables
    ] + [
        migrations.AddConstraint(
            model_name=table, constraint=models.UniqueConstraint(fields=["user", "backup_reference"], name=constraint),
        )
        for table, constraint in tables
    ]
