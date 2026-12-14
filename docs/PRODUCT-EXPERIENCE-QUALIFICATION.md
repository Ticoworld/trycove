# Product experience integration: qualification status

This branch is **not production-ready**. It has not been merged into main and has not been deployed as a production release. It retains Claude's product direction and the existing Playground work. An isolated preview is required for the remaining acceptance work.

## Checks completed

- The optimized Next.js production build and TypeScript checks passed. The build did not exercise a serving database or browser routes.
- The automated suite passed 180 tests, with two PostgreSQL-only tests skipped in that run. Those two tests passed separately against a disposable PostgreSQL 17 database. The operator-evidence rendering test also passed separately.
- Tests exercised legacy definitions and session persistence, private feedback and revocation, product-scoped authorization, unlisted product introduction with pending ownership, and simulated tester autosave failure, retry, navigation and recovery. Component and mocked identity tests do not establish a human browser journey or real OAuth behavior.
- An isolated PostgreSQL 17 database passed migrations through 0027 and received 150 retained CKBdapps source-snapshot product rows plus an explicitly synthetic trial. It was deleted after the database tests. These rows are upstream claims, not verification of product functionality or adoption.

## Outstanding acceptance gates

1. Run the built branch in a separately configured preview with an isolated database, representative reviewed catalog records and no production credentials or live Playground inventory. Exercise public navigation and availability at desktop and mobile sizes.
2. With a real GitHub account and an isolated Neon Auth provider, complete the short [GitHub sign-in and product journey](PRODUCT-EXPERIENCE-GITHUB-CHECK.md): onboarding, ownership verification, draft editing and owner-only publication.
3. In an independent tester browser, complete a trial, reload and resume it, check autosave and failure recovery, preview and publish selected feedback, find it in the builder workspace, and revoke it. Confirm privacy and cross-account denial.
4. Verify existing published trials and historical sessions in an appropriately isolated data copy; preserve session snapshots, receipts and published versions. Verify operator evidence and public source transparency in the hosted preview.
5. Confirm preview-only authentication, OAuth callback and redirect allowlists, database bindings, build context and access controls. Keep `TRYCOVE_WRITE_KEY` unset and do not expose the unauthenticated ledger.

The prior attempt to start a local production server was rejected by automatic execution review as “blocked by policy”; no specific reason or approval mechanism was returned. It was not retried. A successful build alone is not runtime qualification.
