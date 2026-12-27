from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0010_fhsacontribution_transfer_id"),
    ]

    operations = [
        migrations.AddField(
            model_name="importbatchrow",
            name="file_index",
            field=models.PositiveIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="importbatchrow",
            name="memo",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="rrspcontribution",
            name="is_unused_refund",
            field=models.BooleanField(default=False),
        ),
    ]
