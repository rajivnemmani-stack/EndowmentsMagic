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
- The "Checks" workflow (`.github/workflows/checks.yml`) runs lint, types, unit tests, build and e2e on every PR. It must be green before merging.
- Before opening the PR, run the same checks locally: `npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e`.
- Never test against the live business; use the demo trader that `npm run dev` opens.
- Render deploys by hand from `main`, so only merged, green code goes live.
