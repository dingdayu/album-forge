# Security policy

## Supported versions

Security fixes are applied to the current `0.1.x` line. Older deployments
should be upgraded to the latest release.

## Reporting a vulnerability

Please **do not open a public issue** for a vulnerability, leaked credential or
privacy problem. Use GitHub's private **Security → Advisories → Report a
vulnerability** flow for this repository, or contact the maintainer through the
same private channel.

Include:

- affected version or commit;
- affected endpoint/feature;
- reproduction steps;
- impact and any suggested fix.

We aim to acknowledge reports within a few days. Please allow time for a fix
and coordinated disclosure before publishing details.

## Known security boundary

AlbumForge currently has **no authentication or authorisation**. It is intended
for a trusted LAN or behind a reverse proxy that provides authentication. Do not
expose it directly to the public internet. Upload/import, delete, export, AI and
filesystem-root endpoints are reachable by anyone who can reach the server.

`docker-compose.yml` publishes only the app port by default. PostgreSQL and
RustFS ports are closed unless the operator explicitly uncomments them; keep
them on a trusted network and use strong credentials.

## Secrets

- Never commit `.env`, API keys, tokens, cookies or private keys.
- The API reads AI credentials from `AI_API_KEY` or `LITELLM_API_KEY`; keep them
  in the deployment environment only.
- If a credential is exposed, rotate it immediately and remove it from the
  working tree and Git history.
- The repository includes a local `scripts/secret-scan.mjs` check; run it before
  publishing a release.

## Scope

In scope: authentication/authorisation gaps, filesystem traversal, object-key
traversal, SSRF, injection, unsafe uploads, secret leakage, privacy exposure,
and export path handling.

Out of scope for now: missing authentication as a standalone design decision
(it is a documented limitation), and vulnerabilities in third-party services
that are not part of this repository.
