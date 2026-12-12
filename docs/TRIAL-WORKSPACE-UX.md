# Product experience pass: handoff

Branch `design/product-experience` (worktree `Trycove-design`), cut from `origin/main` `f76a204`, the approved production release. Frontend only: no schema, migration, server action or authorization change. Not merged, not deployed.

`design/trial-workspace` (checkpoint `14d800f`, cut from the older `f6147b9`) is kept as history. It contains a louder "comic" direction and its own nav/chrome edits; none of that was carried over. Only the organizer workspace, studio flow, start client and title helper were re-applied here, then calmed.

## Direction
Calm, simple, natural wording. Comic stays as illustration (logos, empty states, the map, home), not as borders, tilt or shadows on every component. Page openers are a title, a sentence and a rule (the pattern `/results` already used). `app/calm.css` holds the shared overrides: one paper colour, transparent openers on Projects, Connections and About, a quieter product page hero, and a quieter feedback hand-off.

## What changed
- **Trial catalog** `/trials`: a plain list (logo, one-line purpose, steps, what to have ready). Illustrated empty state. Main's wording and metadata kept.
- **Tester briefing** `/trials/rooms/[packId]`: purpose, then "Before you start" (have ready + a highlighted "Stay safe"), then an acknowledgment checkbox that gates "Start testing", then the steps. Steps sit beside it on desktop and last on mobile. `GuidedTrialStart` takes an optional `acknowledge` prop; nothing else about starting changed.
- **Session studio**: segmented progress rail (completed steps clickable, no inner scrollbar); "As you go, notice" always visible; "Related apps" only when the trial lists them; outcome buttons are plain, colour only on the chosen one.
- **Feedback hand-off**: shorter copy, no card around it.
- **Projects / Connections / About**: removed the yellow banner heroes; trimmed the Pulse leads copy; fixed "1 opportunities". Project page leads with "Try this app" when a guided trial exists; "Trial Room" wording became "guided trial" in user-facing text.
- **Organizer** `/organizer/trial-packs`: list, single-trial view, and full-page editor with live tester preview (no modal, no hidden wizard steps, unsaved-changes guard, two-step close). Calmed to quiet borders.
- Test updated: `tests/trial-pack-stage1.test.ts` read step titles from `<strong>` in the old progress strip; it now reads them from the rail's `aria-label`s. Intent (titles in order) unchanged.

## Backend contracts proposed for Codex (not implemented)
1. **`title`** on trial definitions (≤80 chars, optional). UI derives one from `description` via `lib/trials/trial-title.ts` meanwhile.
2. **`expectedOutcome`** per task. UI relabels `observe` as "Report back" for now.
3. **Create a trial without an existing product listing** (`draft-product` stub promoted on publish). `productId` is currently required.
4. **Duplicate trial.**
5. Optional session counts for the trial status panel.
6. Optional `safetyAck` recorded with the session if you want the acknowledgment on the record. Today it only gates the button client-side.

## Local migrations
No migration files were written. I ran `npx tsx scripts/migrate.ts` (existing migrations through 0027) against this worktree's local PGlite copy in `.data/trycove` only, because the local DB lacked `project_declarations`. Nothing shipped with that; the main checkout's data was not touched. Treat the frontend candidate as independent of it.

## Verified
`tsc --noEmit` clean. Full `vitest` run: all pass with `--testTimeout=60000` after the test fix above (two migration tests exceed the 5 s default under load). At 375 px there is no horizontal overflow on `/trials`, the briefing, `/projects`, `/opportunities`, a project page, the organizer trial view and a session. Walked the studio end to end locally (answer steps, summary, finish).

## Not verified / still open
- Builder-scoped (`workflow=builder`) and signed-in-user organizer paths were typechecked, not exercised in a browser.
- Openers on Problem Map, connection detail and the sign-in card were flattened in `app/calm.css`; their internals (map explorer, connection tabs/handoff, builder workspace after sign-in, organizer connections, pop-out companion) were not restructured. Main's error/not-found pages were reviewed and left as they are.
- No keyboard-only or screen-reader pass beyond labels, focus outlines and `prefers-reduced-motion` on the new styles.
- CrowdCell is not in the local data and was not touched.
