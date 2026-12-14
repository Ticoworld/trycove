# Product experience: isolated preview preparation

Status: **prepared in part; no preview deployment or working GitHub login yet. This branch is not production-ready.** The integration commit is `e7106151c39db1fa16c414dae2e94eae7d390923` on `design/product-experience`; no merge or production deployment was performed.

## Isolated Neon environment

- Project: `trycove-product-experience-preview` (`flat-queen-08875166`); branch `main` (`br-holy-poetry-ammjnefm`). This is a new, separate project, not a branch or copy of the production database.
- Migrations through 0027 were applied. Neon Data API is not provisioned. Neon Auth was enabled on this preview branch only; no OAuth provider is currently configured.
- The database contains 51 reviewed historical CKBdapps listings, 51 source records, 40 repository claims and 78 category claims from the pinned snapshot identified in `evidence/data-01c/qualified-catalog.json`. They remain upstream claims and do not establish current availability or adoption.
- One explicitly synthetic `preview-walkthrough` trial is published for testing the interface. Its target is an example page and its notes must be fictional. Migration 0017 also seeded the Owl Pilot trial, but its product and request are absent in this clean database; its preview-only copy was paused. No historical production sessions or feedback were copied. At verification the preview had zero sessions.
- Auth base URL: `https://ep-bitter-mouse-amy6m0iq.neonauth.c-5.us-east-1.aws.neon.tech/neondb/auth`. GitHub OAuth callback: `https://ep-bitter-mouse-amy6m0iq.neonauth.c-5.us-east-1.aws.neon.tech/neondb/auth/callback/github`.
- The project remains provisioned for this work and may consume account resources. The owner can remove it after preview qualification.

## Remaining setup

1. Provide an authenticated Netlify session or appropriately scoped deployment access. The browser dashboard did not load in the available session, and the local Netlify configuration contained no usable deployment credential. No site was created or existing site modified. Do not reuse the Playground staging site: its inventory and stopped-build safeguards are unrelated to this preview.
2. Create a separate Netlify site or similarly isolated deploy context tied to `design/product-experience`, without altering production's branch, deploy settings, environment variables or data. Before enabling a build, configure preview-scoped `DATABASE_URL` from the isolated Neon project, `NEON_AUTH_BASE_URL` above, a new private `NEON_AUTH_COOKIE_SECRET`, and `TRYCOVE_PUBLIC_URL` equal to the exact preview origin. Set `TRYCOVE_QUALIFIED_PREVIEW=1` for the reviewed catalog. Do not configure `TRYCOVE_WRITE_KEY`, Playground secrets, production credentials or production inventory. Set access controls appropriate for the preview.
3. Create a dedicated GitHub OAuth app using the callback URL above. In the isolated Neon Auth provider settings add its client ID and secret; do not put the secret in Git or chat. GitHub does not support Neon shared OAuth credentials. Add the exact preview origin as a trusted Neon Auth domain after the site origin is known. The application redirects back to `/auth/complete` on that origin. Do not modify the production OAuth app or production trusted domains.
4. Deploy only the separate preview, verify its database and Auth settings and run [the GitHub and feedback walkthrough](PRODUCT-EXPERIENCE-GITHUB-CHECK.md). Historical-session qualification still needs an appropriately isolated and reviewed copy; this clean fixture database contains no historic sessions.

The prior local production-server start was rejected by automatic execution review and was not retried. Browser sign-in, end-to-end tester flow, historical sessions and hosted runtime behavior remain outstanding; see [qualification status](PRODUCT-EXPERIENCE-QUALIFICATION.md).
