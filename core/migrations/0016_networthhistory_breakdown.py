from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0015_importbatchrow_settlement_date")]

    operations = [
        migrations.AddField(
            model_name="networthhistory",
            name="breakdown",
            field=models.JSONField(blank=True, default=list, editable=False),
        ),
    ]
