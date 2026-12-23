# Durable CKB trial environments

Phase 5 keeps the ordinary-cell workbench from [Phase 4](phase4-browser-ckb.md). The Trycove session and authenticated preview gateway still authorize each action. The worker accepts only the existing reviewed transaction recipe.

## Durable state and process ownership

The worker migrates its local SQLite store on startup. It records the owner, current generation, expiry, reviewed transaction, signed bytes and submission attempts. The signed transaction is written before the first RPC submission. On restart the worker opens the same private chain and checks the saved hash before submitting. A confirmed result and its receipt commit in one database transaction. The downloadable receipt history survives reset and chain deletion.

A worker lock permits one active worker per storage directory. Each generation has a separate supervisor and lock. The supervisor owns one CKB node and one miner. It stops both on worker disconnect or at the lease deadline. Reset reserves the operation before yielding and waits for the old supervisor to exit and its chain directory to be removed before creating the replacement. If a process recorded for a generation still exists, the worker holds that slot and refuses to overwrite the chain. A submission whose outcome remains unknown after expiry retains its journal and stops its processes for reconciliation.

## Run and qualify

Run the worker on the same host and persistent local storage across restarts, with the same server-only worker secret. The default location is `.data/ckb-workbench`. An operator can set `TRYCOVE_CKB_WORKBENCH_STORAGE` to a private dedicated directory. Keep the directory and secret under the worker account. The pinned qualification used Node.js 22.14.0 and CKB 0.210.0. [Node.js SQLite documentation](https://nodejs.org/download/release/v22.13.0/docs/api/sqlite.html)

The default limit is two active workspaces across the scenario worker. Phase 5 allows at most four active CKB workspaces even if the shared limit is higher. The worker keeps up to 128 owners and up to 16 generation journals and receipts per owner. The normal lease is 20 minutes, with a 40-second supervisor grace period for in-flight work. `TRYCOVE_CKB_WORKBENCH_LEASE_MS` permits shorter controlled expiry runs. The supervisor checks a 768 MiB per-generation disk threshold at startup and every five seconds. That threshold is an application check, and the operating system can impose a separate filesystem quota.

```powershell
node scripts/qualify-durable-workbench.mjs 'C:\absolute\path\to\ckb.exe'
```

The qualification runner uses a disposable directory, a loopback worker and the pinned binary. It opens two owners, checks both genesis hashes through node RPC, rejects a third active environment, drops the application acknowledgement after a real broadcast, and independently verifies the transaction in its canonical block. It then kills and restarts the worker, reconciles the original hash, overlaps two reset requests, verifies the prior receipt after another restart, and waits for expiry and cleanup. The durable verification scope is one worker host and its disk. The retained receipt records the independently checked canonical block and a content digest. Once the devnet is removed, the digest can still be recomputed and the recipe replayed on a new chain.

The retained run recorded one broadcast, two forced worker restarts, four reaped native processes, the overlapping reset rejection, and a different private genesis after reset. The independent reader checked the canonical block before the first restart. The prior signed journal and receipt were still present after reset and the second restart. [Runtime evidence](../evidence/phase5-durable-ckb-qualification.json)

A separate Chrome run through an isolated local Trial Room committed a transfer, downloaded and verified its receipt, reloaded, reset the chain, and retrieved the previous receipt through the room’s history link. The downloaded digest was `3c99c466a2c6beeaf6a9b21576fae73501d366e48d37bb0ccef0a65ec7e367b8`.
