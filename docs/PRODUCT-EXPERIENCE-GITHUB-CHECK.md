# GitHub sign-in: remaining human check

Use an isolated preview with a disposable database and a configured Neon Auth GitHub provider. Do not use production data. Configure `DATABASE_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`, and `TRYCOVE_PUBLIC_URL` in the preview environment; do not share secret values in chat.

1. Open `/account`, choose **Continue with GitHub**, and complete GitHub's sign-in and consent using your own account. Confirm you return to **My products**.
2. Add a test product using a public repository you control. Save a trial draft before verification. Confirm publishing is unavailable.
3. Complete the displayed ownership verification, return to the draft, and publish it. Confirm it appears in the trial catalog.
4. In a separate browser session, complete the trial and publish feedback. Return to the builder workspace and confirm the report appears; revoke it and confirm it disappears.

Record only pass/fail, the environment and any errors; do not record account tokens, private notes, or repository challenge secrets. This check requires a working authorized preview and a real GitHub account; mocked identity tests do not establish that OAuth works.
