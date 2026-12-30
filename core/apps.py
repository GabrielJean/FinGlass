from django.utils.translation import gettext_lazy as _
from django.apps import AppConfig


class CoreConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "core"
    label = "core"
    verbose_name = _("Personal finances")

    def ready(self):
        """Customize Django admin site branding."""
        from django.contrib import admin
        admin.site.site_header = _("FinGlass Administration")
        admin.site.site_title = _("FinGlass Admin")
        admin.site.index_title = _("Welcome to FinGlass Admin")
