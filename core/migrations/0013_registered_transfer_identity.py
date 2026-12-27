from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0012_portfolio_backup_references")]

    operations = [
        migrations.AddField(
            model_name=f"{kind}contribution",
            name="transfer_id",
            field=models.UUIDField(blank=True, editable=False, null=True),
        )
        for kind in ("tfsa", "rrsp")
    ] + [
        migrations.AddConstraint(
            model_name=f"{kind}contribution",
            constraint=models.UniqueConstraint(
                fields=("user", "transfer_id", "contribution_type"), name=f"{kind}_unique_transfer_leg",
            ),
        )
        for kind in ("tfsa", "rrsp")
    ] + [
        migrations.AddConstraint(
            model_name=f"{kind}contribution",
            constraint=models.CheckConstraint(
                condition=models.Q(transfer_id__isnull=True) | models.Q(contribution_type__in=["Deposit", "Withdrawal"]),
                name=f"{kind}_valid_transfer_leg_type",
            ),
        )
        for kind in ("tfsa", "rrsp")
    ]
