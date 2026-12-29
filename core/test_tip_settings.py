from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse

from core.models import AppSetting


class TipSettingsTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.user = users.create_user(username="sample_member")
        cls.other_user = users.create_user(username="other_sample_member")

    def setUp(self):
        self.url = reverse("settings-tips")
        self.client.force_login(self.user)

    def dismiss(self, tip, *, client=None):
        return (client or self.client).put(self.url, {"tip": tip}, content_type="application/json")

    def test_dismissal_persists_across_sessions_and_retries(self):
        self.assertEqual(self.client.get(self.url).json(), {"dismissed": []})
        self.assertEqual(self.dismiss("overview").json(), {"dismissed": ["overview"]})
        self.assertEqual(self.dismiss("holdings").json(), {"dismissed": ["holdings", "overview"]})
        self.assertEqual(self.dismiss("overview").json(), {"dismissed": ["holdings", "overview"]})

        second_session = Client()
        second_session.force_login(self.user)
        self.assertEqual(second_session.get(self.url).json(), {"dismissed": ["holdings", "overview"]})

    def test_reset_is_scoped_to_tip_settings_for_the_current_user(self):
        other_client = Client()
        other_client.force_login(self.other_user)
        self.dismiss("retirement")
        self.dismiss("settings", client=other_client)
        setting = AppSetting.objects.create(user=self.user, key="feature.imports", value="0")

        self.assertEqual(self.client.delete(self.url).json(), {"dismissed": []})
        self.assertEqual(self.client.get(self.url).json(), {"dismissed": []})
        self.assertEqual(other_client.get(self.url).json(), {"dismissed": ["settings"]})
        setting.refresh_from_db()
        self.assertEqual(setting.value, "0")
        self.assertEqual(self.dismiss("retirement").json(), {"dismissed": ["retirement"]})

    def test_invalid_tip_payloads_are_rejected(self):
        for payload in ("{", "null", "[]", "{}", '{"tip":[]}', '{"tip":"missing"}'):
            with self.subTest(payload=payload):
                response = self.client.put(self.url, payload, content_type="application/json")
                self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get(self.url).json(), {"dismissed": []})

    def test_authentication_is_required(self):
        anonymous = Client()
        for method in (anonymous.get, anonymous.put, anonymous.delete):
            with self.subTest(method=method.__name__):
                self.assertEqual(method(self.url).status_code, 401)
