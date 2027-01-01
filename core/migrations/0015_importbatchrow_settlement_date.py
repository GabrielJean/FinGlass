from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0014_bilingual_labels")]

    operations = [
        migrations.AddField(
            model_name="importbatchrow",
            name="settlement_date",
            field=models.DateField("Settlement date", blank=True, null=True),
        ),
    ]
