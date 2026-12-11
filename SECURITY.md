# Security

## Threat model

Task Tracer is a local-first static PWA. There is no account, no server, and no sync: task data lives in IndexedDB in the user's browser profile, scoped to the app's origin, and is never transmitted by the app. Fonts and all assets are self-hosted; the app makes no third-party requests. That shape defines what security means here:

- **In scope:** cross-site scripting or HTML injection through task text, imported backup files, URL capture parameters (`?add=`), or share-target input; a crafted backup/saved-views file that corrupts or destroys existing data on import; service-worker or cache poisoning that serves altered code; clickjacking/framing of the app; dependency vulnerabilities in the shipped bundle; anything that exfiltrates local data to the network.
- **Defenses in place:** a strict Content-Security-Policy (`script-src 'self'`, no inline scripts — see `vercel.json`), `frame-ancestors 'none'` and related security headers, import preview with checksum verification before any write, transactional writes with optimistic-concurrency checks, recovery checkpoints before destructive operations, and undo for import/restore/delete.
- **Out of scope:** an attacker with access to the unlocked device or browser profile (they already have the data); browser/OS vulnerabilities; data loss from clearing site data or storage eviction (mitigated by exported backups, not by security controls); the backup checksum, which is an integrity check (FNV-1a), not a signature — it detects corruption, not forgery. Backups are plain JSON: anyone holding the file can read it, so store exports accordingly.

Self-hosters: serve the production build from a dedicated HTTPS origin and keep the security headers in `vercel.json` (or equivalents). Serving the app from a shared origin with other apps weakens the origin isolation the data model relies on.

## Reporting a vulnerability

- Security fixes target the latest published version.
- Report privately through this repository's **Security → Report a vulnerability**, when available.
- If private reporting is unavailable, open an issue requesting a private channel **without** disclosing the vulnerability.
- Include the affected version, browser/OS, impact, and a minimal reproduction using synthetic tasks.
- Use [Issues](https://github.com/muquew/Task-Tracer/issues/new/choose) for ordinary bugs and suggestions.

Never publish personal task backups, saved views, drafts, credentials, or unredacted diagnostic files — in reports or anywhere else.
