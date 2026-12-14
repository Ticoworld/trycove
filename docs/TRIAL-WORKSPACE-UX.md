# Product experience pass: handoff

Branch `design/product-experience` (worktree `Trycove-design`), cut from `origin/main` `f76a204`, the approved production release. Frontend only: no schema, migration, server action or authorization change. Not merged, not deployed.

`design/trial-workspace` (checkpoint `14d800f`, cut from the older `f6147b9`) is kept as history. It contains a louder "comic" direction and its own nav/chrome edits; none of that was carried over. Only the organizer workspace, studio flow, start client and title helper were re-applied here, then calmed.

## Direction
Calm, simple, natural wording. Comic stays as illustration (logos, empty states, the map, home), not as borders, tilt or shadows on every component. Page openers are a title, a sentence and a rule (the pattern `/results` already used). `app/calm.css` holds the shared overrides: one paper colour, transparent openers on Projects, Connections and About, a quieter product page hero, and a quieter feedback hand-off.

## What changed
- **Trial catalog** `/trials`: a plain list (logo, one-line purpose, steps, what to have ready). Illustrated empty state. Main's wording and metadata kept.
- **Tester briefing** `/trials/rooms/[packId]`: purpose, then "Before you start" (have ready + a highlighted "Stay safe"), then "Start testing" (one click, no acknowledgment tick box), then the steps. Steps sit beside it on desktop and last on mobile.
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

## Local migrations
No migration files were written. I ran `npx tsx scripts/migrate.ts` (existing migrations through 0027) against this worktree's local PGlite copy in `.data/trycove` only, because the local DB lacked `project_declarations`. Nothing shipped with that; the main checkout's data was not touched. Treat the frontend candidate as independent of it.

## Verified (2026-12-14)
`tsc --noEmit` clean. `vitest`: 40 files, 173 tests pass, 2 skipped (`--testTimeout=60000`). `next build --webpack` succeeds. No horizontal overflow at 375 px on the trial catalog, briefing, session, project catalog and page, map, connection detail, account, builder workspace and organizer pages.

- Signed-in builder pages (`/account`, `/builder/[id]`) were viewed by rendering the real server components with a fixture user against a throwaway copy of the local DB, then showing the markup inside the dev app. No auth code was changed; the temporary test and files were removed. Their client interactions (dialogs, forms) were not exercised.
- Accessibility sweep: names, labels, alt text, heading order, duplicate ids, contrast, target size. Fixed a skipped heading level on `/projects` and small text targets on the briefing and connection page. Tab focus rings were spot-checked with real key presses. The one contrast hit is the decorative dot in the logo.
- Connection tabs, the map area panel and the pop-out tester guide (with a stand-in window) were walked through. Fixed: on narrower screens the map area panel opened below the fold; the pop-out guide lacked "As you go, notice".

## Not verified / still open
- The production build was not browsed: it requires a hosted `DATABASE_URL`, which was not used. Check page styling on a preview deployment.
- No screen-reader pass, and no full keyboard-only run of every form and dialog.
- Builder-scoped (`workflow=builder`) trial creation was not exercised in a browser.
- Map explorer and connection tabs keep their existing structure.
- CrowdCell is not in the local data and was not touched.

## Simplification pass (2026-12-14)
- Tester flow: no safety acknowledgment tick box; saving to an account and listing on Results are single buttons; the report only offers steps that have a note.
- No disclosure carets; one tick box and radio style (`app/calm.css`).
- Imported Markdown is cleaned at display time (`app/opportunities/display-text.ts`). Stored records are unchanged.
- Hidden from the public, data kept: the connection Reviews tab, compatibility findings and automated check list are organizer-only. A project's Sources tab lists source links only (no code observations, repository activity or interpreted signals).
- Not viewed in a browser: signed-in builder pages and the map "Why it's here" pop-up. `/functional-discovery` and `/trials/[id]` are still technical.
