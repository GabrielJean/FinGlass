# FinGlass development and release guidelines

## Protect private data

- Never put real personal or financial data in Git, source code, tests, templates, fixtures, demo seed data, or documentation. This includes user uploads, backups, broker and account identifiers, bank and card numbers, transit numbers, credentials and tokens, personal contact details, and confidential transaction descriptions.
- Reproduce issues with clearly synthetic files and identifiers. Use examples such as `ACT10000001`, `ACT_NONREG_001`, `ACT_TFSA_001`, `ACT_RRSP_001`, account number `12345678`, `Jane Doe`, `user@example.com`, `Sample Cafe`, and `City Parking Meter`. Keep real values out of debug output and shared logs.
- Audit `git diff --staged` before every commit. Review staged fixtures, import examples, and generated assets for private data as well as handwritten code.

## Where to make changes

- Django 5.2 runs on Python 3.12. Start with `core/urls.py` for domain APIs and `accounts/urls.py` for authentication and user administration. Put reusable domain logic in `core/services/` and keep request handling in `core/views/`. Add Django migrations when models change.
- The React 19 frontend lives in `frontend/src/`. Use `App.jsx` for application routing and navigation, `views/` for screens, and `api.js` for same-origin requests, CSRF handling, and API errors. Django serves the SPA from `templates/index.html`. Build the tracked `static/app.js` and `static/app.css` with Vite using Node 26. Edit the source under `frontend/src/` to change the generated bundles.
- Staged import review and portfolio ZIP export and restore are in `core/views/imports.py`. Registered-account and paycheck parsers also live in `core/services/*_import_service.py`. Preserve user scoping, review-before-commit behavior, duplicate handling, and compatibility with existing backup formats when editing these paths. See [the import guide](docs/IMPORT_GUIDE.md) and [the API reference](docs/API.md).
- ACB calculations live in `core/services/acb_service.py`. Keep ledger inputs ordered by `trade_date`, then `id`, and use the existing transaction type allowlist in `core/constants.py`.
- Registered-account room logic lives in the TFSA, RRSP, and FHSA services. Quebec retirement calculations live in `core/retirement/`, with statutory inputs in `config/tax_constants_qc_2026.json`. See [the tax shelter guide](docs/TAX_SHELTERS.md) and [the retirement engine manual](docs/RETIREMENT_ENGINE.md).

## Run and verify locally

Start the development stack from the repository root. The startup script applies migrations and Compose enables demo seeding. The service is available at `http://localhost:8000` and mounts local SQLite data from `./data`.

```sh
docker compose up -d --build
docker compose exec -T finglass-web python manage.py test
```

Use a disposable database for manual import, restore, and reset checks. Use `core/management/commands/seed_demo_data.py` as the entry point for synthetic demo data.

For a host environment with Python dependencies installed from `requirements.txt` and Node 26, run the relevant checks from the repository root.

```sh
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test
npm --prefix frontend ci
npm --prefix frontend test
npm --prefix frontend run build
```

Use Django test labels to narrow a local run, such as `core.test_fhsa_import_safety` or `core.retirement.tests`. Frontend tests live under `frontend/src/utils/`.

## Versioning and pre-push checks

For every code change, bump both `VERSION` and `frontend/package.json` before committing and pushing. Use a patch bump for fixes, style adjustments, and minor updates. Use a minor bump for new views, features, and significant additions. Use a major bump for breaking changes. Keep the frontend lockfile's package version in sync when bumping `frontend/package.json`. Documentation-only changes do not require a version bump.

After updating `VERSION`, always rebuild and include any resulting changes to the tracked frontend bundles. Vite reads `VERSION` and injects it through `__APP_VERSION__`.

Before any push, confirm that the staged changes were audited before committing. For code changes, also confirm the version bump and rebuild. Run the frontend tests when frontend code changes.

```sh
npm --prefix frontend run build
docker compose up -d --build
docker compose exec -T finglass-web python manage.py test
```

Rebuild Compose before the Django suite so it tests the current code. The service mounts the data directory and runs application code from the image. The [GitHub Actions workflow](.github/workflows/build-and-push.yml) reads `VERSION` for the GHCR image tag.

## English and French are required

- Every AI or human change to a user-facing FinGlass feature must ship in both English and French. Include navigation, accessible names, hints, validation, server feedback, charts, import reviews, confirmations, and empty states. Update both languages whenever wording changes.
- In React, use `translate("message key")` from `frontend/src/i18n.js`. Keep matching keys in `frontend/src/en-CA.json` and `frontend/src/fr-CA.json`. Edit the values in both files when copy changes. Use complete sentences with named placeholders and identical placeholder names in both languages. Use the active locale for displayed numbers, money, percentages, and dates. Keep Django admin (/admin/) English-only. The FinGlass user-management screen (/app-admin) remains bilingual.
- Preserve user-entered data, API identifiers, enums, file formats, and import/export headers. Translate display labels only. Review financial terms in context (CELI, REER, CELIAPP, PBR, RRQ, SV).
- Exercise changed flows in both languages, add regression coverage, run the frontend tests and rebuild tracked bundles. Treat missing translations as unfinished work.
