import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0007_importbatchrow_duplicate_reason_and_more"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="Paycheck",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("pay_date", models.DateField()),
                ("pay_week", models.CharField(blank=True, max_length=128)),
                ("cheque_number", models.CharField(max_length=64)),
                ("pay_type", models.CharField(blank=True, max_length=128)),
                ("pay_group", models.CharField(blank=True, max_length=64)),
                ("department", models.CharField(blank=True, max_length=128)),
                ("gross", models.DecimalField(decimal_places=2, max_digits=12)),
                ("taxes", models.DecimalField(decimal_places=2, max_digits=12)),
                ("deductions", models.DecimalField(decimal_places=2, max_digits=12)),
                ("net", models.DecimalField(decimal_places=2, max_digits=12)),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="paychecks", to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "constraints": [
                    models.UniqueConstraint(
                        fields=("user", "pay_date", "cheque_number"),
                        name="paycheck_user_date_cheque_unique",
                    )
                ],
            },
        ),
    ]
