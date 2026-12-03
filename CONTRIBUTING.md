# Contributing to AlbumForge Studio

Thanks for helping improve AlbumForge. The project is licensed under
**AGPL-3.0-only**; by contributing you agree that your contribution is provided
under the same license.

## Before you start

- Read `README.md` and `docs/architecture.md`.
- This is a self-hosted, local-first photo production tool. Keep originals
  immutable, recipes non-destructive, and print geometry deterministic.
- **No authentication yet.** Do not add features that encourage exposing the
  app directly to the public internet; document trusted-LAN/reverse-proxy use.
- Never commit secrets, real `.env` files, personal photos, or internal
  hostnames/IPs.

## Development setup

```bash
cp .env.example .env
# set a local DATABASE_URL and POSTGRES_PASSWORD as needed
mkdir -p data/storage data/photos
npm install --include=dev
npm run db:migrate
npm run dev
```

Node.js 22.13+ is required; Node 24 LTS is recommended.

## Required checks

Before opening a pull request:

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

If you change the database schema, generate and review a migration with
`npm run db:generate`; do not edit generated SQL blindly. If you change Docker
or Compose, include a build/start verification in the PR description.

## Pull requests

- Keep changes focused and explain the user-visible behaviour.
- Add or update tests for logic changes.
- Update affected docs (`README.md`, `docs/api.md`, `docs/roadmap.md`,
  `docs/remaining-tasks.md`) and screenshots when the UI changes.
- Use clear commit messages.
- Do not include credentials or personal data in fixtures, screenshots or logs.

## Security reports

Do not file public issues for vulnerabilities or leaked credentials. See
`SECURITY.md` for the private reporting path.
