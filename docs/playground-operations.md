# Trycove playground operations

## Pudge payout worker

Keep the worker on a trusted operator machine. Create a dedicated ordinary CKB Pudge signer and enroll its public address in the existing builder funding panel. Fund the address with at most the pool budget plus 1 testnet CKB for fees. Store the signer key in a restricted local file outside the checkout and outside hosted configuration. Keep the recovery wallet separate.

Set `DATABASE_URL` to the intended application database and run `pnpm exec tsx scripts/pudge-funding-worker.ts <local-config.json>` periodically using the machine's scheduler. The local JSON contains `poolId`, `expiresAt` as an ISO UTC date, and `signerKeyFile` as an absolute path. Keep the cadence moderate, such as 30 seconds. Each run prepares at most one payout, resubmits only the same signed transaction when the node cannot find it, or reconciles the result. The worker requires migration `0032`.

Only the registered pool address can sign. The worker checks the Pudge genesis, rejects typed inputs and nonstandard change, caps a transaction fee at 0.01 CKB, and binds the destination and amount to the reservation. It records signed bytes under a pool lock before submitting. The signed journal blocks concurrent sends and manual changes to that reservation. Paid status requires six confirmations and the existing on-chain proof checks. When the configured time expires, the worker continues to check for a confirmed payout and stops signing or broadcasting. For a rejected or ambiguous signed payout, keep the reservation locked while investigating the saved hash and its inputs. Builder-approved payouts and the verified sweep remain available for ordinary reservations.

On 16 December 2026, an isolated Neon pool with a 122 CKB cap completed an unattended 61 CKB payout. Separate invocations prepared, broadcast and reconciled the same hash. No process is required in Netlify and the operator host needs to be online for scheduled runs. [Observed Pudge payout](https://pudge.explorer.nervos.org/transaction/0x890f5444ab9f3ac7359676258d4e1a5a4e12d8bd66cefbac96428ff77ea5f27a)

## Counterparty

The paired-check observer can run in the room or with `pnpm exec tsx scripts/pudge-counterparty.ts <session-uuid>` on the operator machine. It uses the configured hash and existing readiness gate, authorization, cooldown and completion logic. The isolated qualification recorded a committed result with no browser open. Its automated action is read-only Pudge observation. Wallet-signed application operations require a reviewed application-specific transaction policy and signer authority.

## PostgreSQL archive and restore

`scripts/postgres-archive.ts` accepts `backup` or `restore` followed by the encrypted archive path. Set `TRYCOVE_ARCHIVE_DATABASE_URL` to a direct connection, `TRYCOVE_BACKUP_KEY_FILE` to a restricted file holding 32 random bytes, and optionally `TRYCOVE_PG_BIN` to the directory containing PostgreSQL 18 or newer utilities. Set `PGSSLROOTCERT` to a trusted root bundle where libpq cannot locate one. The backup uses TLS hostname verification and writes a fresh AES-256-GCM archive of the application schema. Keep a separate protected copy of the recovery key and place an encrypted archive on another device or trusted storage to cover workstation loss. The same command can run periodically with a date-stamped destination. [PostgreSQL logical backup](https://www.postgresql.org/docs/18/backup-dump.html)

For an exercise, restore to a fresh local PostgreSQL database with an empty public schema. The script authenticates the archive, converts Neon column-version metadata for portable PostgreSQL and restores within one transaction. Check the migration journal and the counts of products, trial versions, payout allocations, and coordinated sessions. Managed Neon Auth and provider configuration have their own recovery boundary. The existing production archive for migration `0031` is stored under `%LOCALAPPDATA%\Trycove\Backups` and restored locally with 59 products, 10 trial versions and one coordinated session. The initial SHA-256 is `588cc369cd2230d850c5c144bd1efdd0fc5a211d2af30c238ab5fe9c8c8c6447`.

The post-release archive `trycove-production-0032-20261216.pgdump.aes` also restored successfully. It contained migration `0032`, 59 products, 10 trial versions, one coordinated session and the signed-payout uniqueness index. Its SHA-256 is `14f8786299b786f66016e0690a011e448a55a8e9402471e04bfb1d9f6594ee6f`.

## Journey qualification and open dependencies

The hosted desktop builder edited and published trial version 2 without a reload. The 390 px browser pass used the tester link, started a session, probed availability, saved expected-versus-actual evidence, and published an approved report using an isolated fixture. Earlier production qualification established catalog discovery, normal funding controls and the coordinated-room journey. The unattended live payout and background observer used the isolated database. No Android device was connected for physical-device signing. The hosted organization challenge requires a public repository under an organization where the acting user can publish a proof on its default branch. The available organization repository was private. TC-06 remains the virtual environment layer.

Netlify production deploy `6b221943ee5fead314eb41ed` at `b3775c2` was ready after applying `0032`. A production browser checked public trial discovery, opened the signed-in builder workspace at 390 px, and verified funding and coordination controls and historical reports. The existing coordinated outcome and committed observation were still readable. TypeScript and all 181 tests passed, including the two isolated PostgreSQL cases.
