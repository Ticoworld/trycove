# Onboard one external builder

Use the existing builder workspace and a single representative product action. A team can start with its public demo or staging link. Trycove needs an app-specific receiver only if the pilot demonstrates a need for prepared identity or state.

## Builder intake

| Provide | Example |
| --- | --- |
| Product and owner | Product name, public repo or website, and one builder who can publish a trial and act on feedback |
| Real starting state | App or staging URL, version or commit, network, expected device and wallet, and where the tester lands |
| First meaningful action | One observable result, such as seeing a checkout invoice or successfully completing a pledge |
| Expected and failure cases | A concrete expected outcome and what the tester can share when it differs, such as a transaction hash or a redacted error |
| Prerequisites | Role, app account, cell or token state, required capacity, fees, counterparties and known constraints |
| Outcome owner | Who reviews approved feedback, what change would count as a resolution, and how to retest the same task |

## Run the pilot

1. Sign in through **For builders**, register the product or request access to its existing Passport, and publish after review. Use repository ownership verification when an eligible proof is available.
2. Create a Trial Pack with one meaningful task and a precise expected result. Add any readiness requirements, a safe test network, and one observation prompt. Publish the specific version and copy its tester link.
3. Invite an independent tester through a channel the builder already uses. For a two-person action, generate a coordinated invitation from the published trial and agree which role each person takes. Record which device and wallet actually participated.
4. Keep the direct app link available. Measure click-to-ready and ready-to-first-action, and record the first blocker. Let the tester approve the feedback to share. Use the builder workspace to review it and note the decision.
5. Publish the changed trial version when instructions or expectations change and invite the tester back. Link the before-and-after results in the builder follow-up. Record genuine elapsed times and state, while keeping a controlled run separate from independent participation.

If the public link works well, the pilot can finish using current features. If setup is the blocker, start with an app-owned demo deep link, then consider one prepared identity integration. Require a verified origin, app-controlled expiry, no credential material in launch URLs, and a builder who supplies the prepared state. [Prepared-access design](PG04B.md) · [Coordinated trials](TC-05.md)

For automatic preparation, nominate a staging receiver and the specific Trial Pack to allowlist. Agree on one verifiable state, such as a new delegate with test capacity, a fixture containing sample data, or a role pre-authorized for one action. Implement the provision, readiness and single-use redemption contract. Before inviting participants, confirm that repeating a request keeps the original identity and expiry, a failed state check leaves the room open, and the app refuses use after expiry. Test the launch in an ordinary desktop browser and on the target handset before claiming mobile support. The wallet-backed reference fixture shows the contract without depending on a participating external product. [Provisioning contract and fixture](scenario-workspace.md)

### Draft invitation

> We’re looking for one person to try [task] in [product]. Open [trial link] on [device and wallet, if needed]. Expected result: [result]. If something differs, record what you saw and share only the details you’re comfortable sharing. It should take about [estimate]. We’ll review the outcome and may invite you to retry after a fix.
