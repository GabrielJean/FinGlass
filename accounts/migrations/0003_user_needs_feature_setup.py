from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("accounts", "0002_adminactionlog")]

    operations = [
        migrations.AddField(
            model_name="user",
            name="needs_feature_setup",
            field=models.BooleanField(default=False, editable=False),
        ),
        migrations.AlterField(
            model_name="user",
            name="needs_feature_setup",
            field=models.BooleanField(default=True, editable=False),
        ),
    ]
