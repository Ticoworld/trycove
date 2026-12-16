# TC-01 open product registry

## Production audit

On 15 December 2026, the public Account page responded on Netlify and its GitHub button reached GitHub's OAuth authorization endpoint. Neon reported a configured GitHub OAuth provider and no Data API for the production database. The read-only migration journal ended at `0027`. Production contained 58 product records, five published trial packs, and one organizer profile.

The existing application uses Neon Auth for identity, Trycove profiles for the organizer role, and project memberships for per-product access. Imported listings use the existing catalog qualification and legacy visibility rules. Claims previously granted workspace access to an existing listing. Trial Studio already stored draft and published definitions separately, and tester sessions kept their own definition snapshots.

## Implementation

- The first GitHub sign-in creates the managed account. The signed-in Account workspace lets the builder register a product and grants ownership in the same transaction that creates the draft.
- Owners can publish, edit, unpublish and republish at a stable Product Passport URL. Published listings enter Explore and the Problem Map. The existing classification rules determine map placement. Builder submissions have their own provenance label.
- Owners can request repository verification in the same workspace. Repository changes invalidate pending or approved verification. Imported listing claims continue to govern workspace access to those listings.
- The existing Trial Studio publishes versioned trials at unique room URLs. Drafts stay private. Unpublishing the product removes its rooms from public discovery and prevents new enrollment. Existing session links continue to use the original private snapshots.
- Product and trial links emit canonical URLs and page-specific Open Graph and Twitter text with Trycove artwork. Existing trial storage keeps the versioned resource references needed for prepared access.
- Registry creation is capped at ten products per account. Trial drafts, edits, verification requests and reports have per-account limits. Authenticated users can report products or trials. The organizer review controls reuse Account and can dismiss reports or hide a listing or trial.

## Verification and release

Migration `0028` ran on a temporary Neon branch cloned from production. A read-only comparison matched the original values for all 58 products, 56 source records, five opportunities, five evidence rows, five trial packs, seven trial versions, and seven historical sessions.

The local Next.js app connected to that branch and its managed Neon Auth endpoint. Microsoft Edge at 1440 and 390 pixels exercised managed email signup and sign-in against the branch auth API, followed by the real Account, builder and Trial Studio forms. Both widths covered draft creation, publish and edit, catalog and map discovery, public preview metadata, trial publication, guest enrollment, unpublishing, private session access, republishing and product reporting. A separate signed-in account exercised workspace access denial. The organizer review and hide action was checked with a test organizer on the temporary branch.

The production build completed. The test suite passed 173 checks and skipped two prepared-resource tests that require a separately configured PostgreSQL target.

Production still serves the existing release with migration `0027`. The public GitHub flow was verified through the authorization redirect. Completing GitHub consent and its callback, and proving optional repository verification with an actual linked repository, remain release checks. Next streams its unavailable pages, so a browser request can return HTTP 200 with a no-index unavailable screen. Verification checked that unpublished content was absent from the response.

The next release dependency is a hosted preview with GitHub callback configuration for its origin, followed by the additive production migration and application deployment. Future funded access, structured sessions and virtual playgrounds can build on project memberships, immutable trial versions, private session snapshots and the existing prepared-resource references. Independent adoption is a separate measure.
