<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project notes are the source of truth

This repo is an Obsidian vault. The notes in `notes/` are the **source of truth** for how ByteWollf is built, why, and what's next. Where they disagree with older docs (`docs/phase-*-guide.md`, README), the notes win.

- **At the start of every task, read `notes/_index.md`** (overview, current status, open questions), then whichever of `notes/Architecture.md`, `notes/Decisions.md`, `notes/Conventions.md` and `notes/Roadmap.md` is relevant.
- **Whenever we make a decision, update the relevant note in the same change:**
  - Add a numbered entry to `notes/Decisions.md` (what, why, trade-off). Supersede old entries; don't rewrite them.
  - Update `Architecture.md` (structure), `Conventions.md` (how we work) or `Roadmap.md` (status).
  - Update *Current status* in `_index.md` when status changes.
- Keep each note's frontmatter (`tags`, `status`, `updated`), and set `updated` to today's date when you edit it. Link notes with `[[wikilinks]]`.
