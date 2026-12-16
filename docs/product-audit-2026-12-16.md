# Product audit · 16 December 2026

## Scope and evidence

The product contract is **Explore → Connect → Try → Results**. The original vision also names a missing-piece radar, DAO promise-to-proof review, optional AI assistance, multiplayer playgrounds and optional CKBoost campaigns. [TC-01](TC-01.md) and the [product contract](TRYCOVE_PRODUCT_CONTRACT.md) distinguish implemented behavior from longer-term ideas.

The preceding qualified production code was `24367ac`, documented in the [funding register](funding-dependency-register.md). The audit started from `5a2b44f`, whose changes from that code were documentation only. The audit release left the database, workflow configuration and existing funding slots unchanged. No paid infrastructure, schema migration or TC-06 implementation was introduced.

The live pass covered the main public routes, representative product and trial detail pages, navigation, and the signed-in product workspace. A 390 CSS-pixel viewport pass checked the main routes and a mobile menu. Browser measurements found no horizontal overflow on the sampled pages. Protected and token-based routes were reviewed in source and through existing tests and qualification records. This audit did not create production accounts, payments, sessions, reports or endorsements. A viewport check does not establish physical-device wallet support.

## Page and journey coverage

| Surface | Audit result and boundary |
| --- | --- |
| `/` | Discover, test, connections and builder entry points are visible. Fiber now opens its exact catalog purpose filter. The shared map area remains available through Payments. |
| `/map`, `/map/[slug]` | Area browsing, search, unclassified products, source reasons, product previews and return links connect to Passports. Legacy slugs redirect to the map. Fixed stale selection after navigating back to the full map. |
| `/projects` | Search and purpose and need filters lead to source-backed product records. Fixed stale controls after returning through the main navigation. Filter changes retain newer input while an earlier search completes. |
| `/projects/[id]` | Passport exposes listing provenance, external links, connections, trials and evidence. Added an Overview tab so readers can return from any section while retaining the map area. Historical availability stays unknown. |
| `/projects/[id]/footprints/[footprintId]` | Linked from Passport evidence. Source notes have dimension filters and pagination, and retain the source-review limitation. Access follows product visibility. |
| `/opportunities` | Search, need and proposed relationship groups, and reviewed copies lead to their evidence. Added a visible link to the existing bounded CKB data-query discovery study. |
| `/opportunities/[id]`, `/connections/reviewed/[id]` | Opportunity views separate source claims, hypotheses, compatibility unknowns and follow-up. Reviewed public copies expose approved fields. Private records retain their access controls. |
| `/functional-discovery` | The study shows the frozen cohort, source observations, rejected comparisons and why no pair was selected. Its findings do not establish a working integration or adoption. |
| `/trials`, `/trials/rooms/[packId]` | Published rooms lead to application, version, prerequisites, network, safety guidance and task previews. An unavailable application closes new enrollment. Guest entry remains available where supported. |
| `/trials/rooms/[packId]/sessions/[sessionId]` | Private cookie-bound sessions retain their original version and append step outcomes and receipts. Application availability, Pudge checks, funding and device guidance appear when applicable. Report sharing requires deliberate selection. |
| `/trials/coordinated/[id]` | Authorized participants can claim roles, share a start and record outcomes. The Pudge observer is read-only. Invitations and participant data retain their access and expiry boundaries. |
| `/trials/[id]` | Technical receipt detail is separate from human testing. Visibility follows the linked opportunity. |
| `/share/[token]` | A separately approved, revocable handoff exposes its public copy and explicitly public follow-up. Private session material stays private. The session report route exports only the authorized copy. |
| `/results` | Product feedback, builder connections and technical executions have separate views. Fixed stale tabs after returning to Results. Empty technical results now describe records available in the current view. |
| `/about` | Explains the four stages and links to their existing destinations. |
| `/account`, `/auth/complete` | Guests can browse trials or sign in. Signed-in builders manage products and access requests. The callback returns to Account. |
| `/builder/[id]` | Product permission gates the workspace. Owners can publish or unpublish, verify a repository, manage trials and configure funding. Builders can declare needs and review approved feedback. |
| `/organizer`, `/organizer/connections`, `/organizer/connections/[id]`, `/organizer/trial-packs` | Organizer review and builder-scoped trial management retain their authorization checks. Drafts stay private, and publication creates versioned rooms. |
| `/map/fixture`, error and not-found pages | The synthetic map fixture is development-only. Recovery pages offer navigation back to the product. The auth and playground API routes remain server endpoints. |

## Integrated capabilities

- Discovery connects canonical product records, map placements, repository observations and the bounded compatibility study. Source labels and unknowns remain visible. A rejected comparison is a useful result.
- Builders can register or request access, publish a listing, prepare and publish a versioned trial, share its tester link, pause enrollment and review approved feedback. Ownership verification and moderation retain their existing gates.
- Testers can inspect requirements, open the real application, record expected and actual outcomes, and optionally publish a separate report. A session or self-reported outcome does not establish independent participation.
- Pudge readiness estimates, manual pools, operator-prepared hosted slots, capped reservations, revocation, signed-payout reconciliation and recovery remain in the existing workflow. [The funding qualification](funding-dependency-register.md) records signer isolation and the production testnet payout and sweep.
- Coordinated sessions and prepared application handoffs remain bounded to their existing configurations. [TC-05](TC-05.md) records the paired Pudge test. [PG04B](PG04B.md) distinguishes isolated QuotaCell staging, owner reports and verified handoff behavior.
- Results and follow-up preserve distinct evidence levels. A public report, a source review, a successful synthetic run, a live transaction and adoption each require their own evidence.

## Navigation and mobile

The main navigation exposes Map, Projects, Connections, Guided trials, Results, About and For builders. The mobile menu opens and closes on navigation, including a link to the current page. Map controls and Passport sections wrap at narrow widths. The sampled live views used the existing visual design. The fixes add no new infrastructure or schema.

## Remaining dependencies

| Dependency | Current boundary |
| --- | --- |
| Scheduled operation | The workflow is configured for minutes 17 and 47. A GitHub Actions query after 09:47 UTC on 16 December returned no `schedule` runs. Successful manual dispatches qualify the worker path only. Recheck a genuine scheduled event on the default branch. |
| Independent human acceptance | A separate willing tester and physical-device wallet signing remain unverified. The production funding pass used one account for both roles. Viewport emulation does not prove wallet compatibility. |
| Organization ownership | Hosted positive verification still needs an authorized public organization repository and a default-branch proof. Personal repository verification was qualified separately. |
| Application-specific signing | Hosted Pudge payouts use a dedicated signer and scoped role. Third-party contract signing, recovery and permission policies require application-specific authorization and evidence. |
| Funding operations | Hosted enrollment requires an operator-prepared signer, scoped database role and protected workflow. Unknown signed payouts stay locked until resolved. Preserve the recovery address, encrypted backup and separately held key. |
| Adoption and external outcomes | No adoption is inferred from a listing, source claim, brief, receipt or testnet transaction. Maintainer replies, real use, DAO promise-to-proof and broader missing-piece conclusions require external evidence. |
| Longer-term features | TC-06 remains deferred. General virtual environments, arbitrary code execution, broad AI assistance and optional CKBoost rewards remain outside this audit. |

See the [engineering closure](TC-01-through-TC-05-closure.md) and [funding register](funding-dependency-register.md) for the earlier qualification details and the [playground operations](playground-operations.md) for recovery procedures.

## Verification

The full regression suite passed 189 tests in 47 files, including the existing isolated PostgreSQL checks. TypeScript and the Next.js production build passed. A local production build connected to the verification database confirmed Map, catalog and Results resets, Passport Overview, the discovery study link and the 390-pixel mobile menu. The navigation tests also cover newer catalog input during an in-flight search.

## Production release

The audit was fast-forwarded to `main` as `8ff88fe`. [Netlify production deploy](https://app.netlify.com/sites/trycove/deploys/6b2266671fd84ba95b593c7f) published successfully on 16 December 2026. The prior deploy `6b22582aa0533dd34715d750` is the rollback reference.

Read-only production browser checks covered the Fiber catalog entry and reset, Map selection and reset, Passport Evidence and Overview, the capability study link, Results tabs and mobile menu closure. The same journeys were checked at 390 CSS pixels with no horizontal overflow on the sampled pages. No production sessions, payments or reports were submitted.

The [Playground operations workflow](https://github.com/Ticoworld/trycove/actions/workflows/playground-operations.yml) returned no scheduled runs when checked after 10:17 UTC on 16 December. The three latest funding qualification runs were manual dispatches. Scheduled execution remains unverified. The dependency table above and the [funding register](funding-dependency-register.md) remain the consolidated handoff for external evidence and recovery.
