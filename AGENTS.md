<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## How changes reach main

- Never push to `main`. Make a branch, push it, open a pull request.
- Before opening the PR, run the checks locally: `npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e`.
- After opening it, review it: run `/code-review` on it (or read the diff hard yourself if that is not available), fix real findings, push.
- The "Checks" workflow (`.github/workflows/checks.yml`) runs lint, types, unit tests, build and e2e on every PR.
- When the checks are green and the review is clean, merge it yourself: `gh pr merge <number> --squash --delete-branch`. Then tell the person you work with, in one line, what went in.
- Do NOT merge; ask the person you work with instead, when the PR:
  - changes the database (`db/migrations/`, `db/schema.ts`) or could delete or rewrite existing data,
  - changes sign-in, passwords, roles or who can see what,
  - changes how money is counted (bills, payments, dues, profit, credit grade),
  - changes deploy settings (`render.yaml`, environment variables),
  - can only go green by skipping or weakening a test.
- Never test against the live business; use the demo trader that `npm run dev` opens.
- Merging does not deploy. This app runs on Render (`render.yaml`, auto-deploy off) with its database on Neon.
- After a merge, give the person a one-line heads-up: what's in it, whether to deploy now, and anything risky (a migration that runs against the live data on start, a new environment variable). Deploy only when they say so, then check the live app is up (`/login` is the health check) and report in one line.
