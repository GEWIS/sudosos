# Candidate c: narrow money ledger + monthly checkpoints

## Design

Two derived tables replace the `balance` cache table. Reads do not use `balance` any more and
nothing writes it.

**`balance_entry(userId, createdAt, kind, srcId, amount)`**, one signed row per party per event:

| kind | row                                            | userId           | srcId          | amount                          |
|------|------------------------------------------------|------------------|----------------|---------------------------------|
| 0    | buyer debit, one per transaction with rows     | `transaction.fromId` | transaction id | `-SUM(row.amount * pr.priceInclVat)` |
| 1    | seller credit, one per (transaction, seller)   | `sub_transaction.toId` | transaction id | `+SUM(...)` of that seller's sub_transactions |
| 2    | transfer debit                                 | `transfer.fromId`  | transfer id    | `-amountInclVat`                |
| 3    | transfer credit                                | `transfer.toId`    | transfer id    | `+amountInclVat`                |

`createdAt` is always the parent `transaction.createdAt` or `transfer.createdAt`, so the spec's
"parent createdAt" rule for sellers is built in. NULL transfer sides have no row. Buyer == seller
and self-transfers become two rows with different kinds.

- PK (clustered) `(userId, createdAt, kind, srcId)`: one user's balance at T is one PK range SUM.
- `IDX_balance_entry_time (createdAt, amount)`: covering (InnoDB adds the PK columns), used for
  "all users, entries in (B, T]".
- `IDX_balance_entry_src (srcId, kind)`: used only by the write-path triggers.

**`balance_checkpoint(at, userId, amount, lastTransactionId, lastTransferId)`**, PK `(at, userId)`.
`at` is a month boundary (`YYYY-MM-01 00:00:00`). For every *complete* boundary B
(`balance_checkpoint_boundary.complete = 1`) there is a row for every user with any entry
`<= B`. The row holds the exact sum and the max transaction / transfer id over those entries.
A user without a row has no entries `<= B`.

**`balance_checkpoint_dirty(userId, minAt, ver)`**: users whose checkpoints at boundaries
`>= minAt` may be wrong because a ledger change at or before an existing boundary happened.

### Read

```
B = max complete boundary <= T                    (T = date, or +infinity for "now")
money(U) = checkpoint(B, U)            if U is not dirty at B
         + SUM(entries of U in (B, T])
         + SUM(entries of U <= B)       only if U is dirty at B (checkpoint skipped)
```

All three parts are one `UNION ALL ... GROUP BY userId` derived table, so the read is one
statement with one consistent snapshot. The outer query (user columns, fines, member id,
filters, ordering, pagination, POS exclusion, `-1` for missing last ids, `lastTransactionDate`
from the transaction table) mirrors the baseline. `lastTransactionId` / `lastTransferId` are the
max ids over the user's included events, which is what the baseline computes with a cold cache.

Boundaries compare on `createdAt` with `<= B` in the checkpoint and `> B` in the delta, so events
that share a timestamp, including one equal to a boundary, are counted exactly once. There is no
id cursor anywhere, so the strict-`>` and NULL-cursor pitfalls of the old cache cannot happen.

### Upkeep (`maintain`)

Run best-effort at the start of every read, and by `updateBalances` (the existing cron job).
Correctness never depends on it; it only keeps reads fast.

1. Materialise missing month boundaries up to the last month start that is more than 1 hour
   ago: insert the boundary row (incomplete), then
   `REPLACE INTO balance_checkpoint SELECT B_new, userId, SUM, MAX, MAX FROM (checkpoint at B_prev
   UNION ALL entries in (B_prev, B_new]) GROUP BY userId`, then mark it complete. One month of
   entries per boundary, once a month.
2. Rebuild each dirty user: for every boundary `>= minAt`, recompute that user's row from the
   previous boundary's row plus one month of that user's entries; then
   `DELETE FROM dirty WHERE userId = ? AND ver = ?` (a concurrent write bumps `ver`, so its
   mark survives).

On MariaDB both steps run under `GET_LOCK('sudosos_balance_checkpoint', 0)`. A read that does
not get the lock skips upkeep and is still exact.

`clearBalanceCache(ids?)` marks those users (or everyone) dirty from the beginning of time.
`updateBalances({ ids })` does that, then runs upkeep.

## Why it is exact

- Ledger = source, by construction: every trigger recomputes the whole entry set of the touched
  transaction or transfer from the source rows (delete the entries, re-insert the aggregate).
  This is idempotent, so the order triggers fire in does not matter. It also does not matter
  whether FK cascades fire triggers: they do not on MariaDB (verified on 12.3: the parent's
  AFTER DELETE trigger sees the children gone) and they do on SQLite.
- Checkpoint invariant: each checkpoint row is exact, or its user is dirty with `minAt <= at`.
  The triggers mark dirty in the same DB transaction as the ledger change, before the delete
  and after the re-insert, using `createdAt <= MAX(boundary.at)` over complete and incomplete
  boundaries.
- Reads skip checkpoints of dirty users, so the result is exact even before a repair.
- One rollover race: a write that runs its trigger before a new boundary row is committed but
  commits after that boundary's fill reads. The 1-hour grace on new boundaries covers normal
  writes. A backdated transfer committed in that window is still covered on MariaDB: under
  REPEATABLE READ, `INSERT ... SELECT` takes shared next-key locks on what it reads, so it waits
  for the uncommitted row. `checkCheckpointDrift()` would also catch it.

### Correctness results

- `loadgen:compare` tier M, `--limit 3000`: 52,700 comparisons, **0 mismatches**, 300 expected
  POS misses (11 s total, including prepare).
- `loadgen:compare` tier M, full deep set (862k getBalance calls), `--cache-clear`, fresh
  backfill: 911,896 comparisons, **0 mismatches**. A rerun with warm prepare and `--limit 3000`
  also gave 0 mismatches.
- Drift checks verified to detect an altered entry, a missing entry and an altered checkpoint.

### Benchmark, tier M (`results/c-M.json`, shared noisy DB)

| scenario                          | baseline  | c       |
|-----------------------------------|-----------|---------|
| cold getBalance heavy user        | 475 ms    | 2.5 ms  |
| cold getBalance median user       | 3.5 ms    | 1.5 ms  |
| cold getBalance heavy @mid        | error     | 2.5 ms  |
| cold getBalances all, now         | 24,570 ms | 6.1 ms  |
| cold calculateTotalBalances       | 36,802 ms | 5.1 ms  |
| updateBalances all                | 14,204 ms | 0.4 ms  |
| warm getBalance heavy user        | 140 ms    | 1.0 ms  |
| warm getBalances all, now         | 1,130 ms  | 4.1 ms  |
| warm getBalances all @mid         | error     | 12 ms   |
| warm calculateTotalBalances       | 1,204 ms  | 4.4 ms  |

"Cold" and "warm" are the same for c, because it does not use the `balance` table. Migration at
M (fresh `prepare`): buyer backfill 1.7 s, seller 2.1 s, transfers 0.08 s, 48 checkpoint months
0.43 s, 4.4 s total. Linear extrapolation to L (×25 rows) gives about 2 min, or a few minutes
once the working set exceeds the 2 GB buffer pool.
- `writepath-check.ts` (MariaDB, raw SQL): tie with an existing event, backdated first event of
  an idle user, transfer tied with a transaction of the same user, backdated transfer exactly on
  a boundary, present-day transfer, transfer amount update, cascaded transaction delete, direct
  row delete, row amount update, transaction moved to another month, transfer delete, direct
  sub_transaction delete, transaction left without rows. Compared against brute-force SQL from
  the spec (amount, lastTransactionId, lastTransferId) at every mutation instant ±1 ms and at
  boundaries, once with upkeep off (dirty fallback) and once after upkeep. Both drift checks
  return 0 rows.
- `sqlite-check.ts` (better-sqlite3, unit-test seeders, writes through TransactionService /
  TransferService and raw SQL): 6,280 comparisons against the cold-cache baseline, 0 mismatches,
  0 drift.

## Write path

### What has to exist (one migration)

1. The five tables above (`balance_ledger_meta` only tracks the candidate's version for
   `prepare`; a real migration does not need it).
2. Ten `AFTER` triggers, all generated by `triggers()` in `index.ts`:

| table               | event  | condition                                         | effect |
|---------------------|--------|---------------------------------------------------|--------|
| sub_transaction_row | INSERT | always                                            | resync parent transaction |
| sub_transaction_row | DELETE | always (direct delete; cascades do not fire on MariaDB) | resync parent transaction |
| sub_transaction_row | UPDATE | amount / product / revision / subTransactionId changed (not `invoiceId`) | resync old and new transaction |
| sub_transaction     | DELETE | always                                            | resync `OLD.transactionId` |
| sub_transaction     | UPDATE | toId or transactionId changed                     | resync both |
| transaction         | DELETE | always (children already cascaded)                | resync, which removes all entries |
| transaction         | UPDATE | fromId / createdAt / id changed                   | resync |
| transfer            | INSERT / DELETE | always                                   | resync transfer |
| transfer            | UPDATE | fromId / toId / amountInclVat / createdAt changed (NULL-safe) | resync |

   No trigger is needed on transaction or sub_transaction INSERT: entries only exist once rows
   exist. "Resync" = mark dirty, delete entries, re-insert the aggregate from source, mark dirty.
3. Backfill: four `INSERT ... SELECT` statements (`backfillSql()`), then one checkpoint fill per
   month. Install the triggers first. Writes during the backfill then land in the ledger, and the
   backfill's locking reads wait for them. Running it in a maintenance window is simpler still.

### Why triggers and not `src/subscriber/*`

The codebase writes money through several paths that a TypeORM subscriber would not see, or
would see incompletely:

- `TransactionService.createTransaction`: cascade save of transaction → sub_transactions → rows.
  A subscriber `afterInsert` on Transaction fires before the rows exist in some orders.
- `TransactionService.deleteTransaction` / `updateTransaction`: `manager.delete(Transaction, id)`
  (no entity listeners for `delete()`) plus DB-level `ON DELETE CASCADE` to sub_transaction and
  rows, which no ORM hook sees.
- `TransferService.createTransfer` (can be backdated through `request.createdAt`),
  `TransferService.deleteTransfer`, `InvoiceService` changing `transfer.amountInclVat` with
  `manager.update(Transfer, ...)` (no listener), inactive-administrative-cost and fine handling.
- Seeders, CLI scripts, manual SQL fixes.

Triggers see all of these, in the same DB transaction. With triggers no `src/subscriber` change
is required. Optional cleanups that become possible:

- `TransactionService.invalidateBalanceCache` and `TransferService.invalidateBalanceCaches` call
  `clearBalanceCache(userIds)`. With this design that marks those users dirty from the start and
  makes the next read rebuild their checkpoints, which is correct but wasted work. Those calls
  can be removed.
- `TransactionSubscriber` / `TransferSubscriber` call `getBalance` inside the write. They work
  unchanged: they read on another connection, do not see the uncommitted entries, and add the
  new amount manually, just like the baseline. They become cheap: a few ms instead of a full scan.

If triggers are not acceptable, the same recompute statements can run from a service-level
`LedgerService.syncTransaction(id)` / `syncTransfer(id)`, called in `createTransaction`,
`deleteTransaction`, `updateTransaction`, `createTransfer`, `deleteTransfer` and
`InvoiceService`'s amount update, in the same `manager`. Every raw-SQL path would then need
the call too. The drift check below is then mandatory, not optional.

### Drift checks

- `checkLedgerDrift(sinceTransactionId, sinceTransferId)`: exact entry-by-entry diff of the
  ledger against the source aggregate. With recent ids it is a few index range scans (cheap
  enough for every cron tick). With `(0, 0)` it costs about one backfill (weekly).
- `checkCheckpointDrift()`: checkpoints at the newest complete boundary against an index-only
  `SUM ... GROUP BY userId` of the ledger. One pass over `balance_entry`, no joins.

Things only a drift check would catch: someone changing `product_revision.priceInclVat` in
place (revisions are immutable by design, so there is no trigger), triggers disabled or dropped,
or `SET @@session.sql_log_bin`-style bypasses on a replica. Repair = resync the reported ids,
which happens automatically if you `UPDATE` the source row to itself with a changed column, or
call `clearBalanceCache` after re-running the backfill for them.

### Operational notes

- On MariaDB with binary logging, `CREATE TRIGGER` needs the `TRIGGER` privilege. With
  binlog, it may also need SUPER or `log_bin_trust_function_creators=1`.
- Bulk raw inserts of rows (like `load-gen/generate.ts`) become much slower with the triggers,
  because every row resyncs its transaction. Drop the triggers, bulk load, then backfill.
- Size at tier L (about 12.9M entries): about 0.5 GB clustered, plus about 1 GB for the two
  secondary indexes. Checkpoints: 5k users × 48 months = 240k rows.

## SQL dialects

All SQL in `index.ts` runs on MariaDB/MySQL and on SQLite (better-sqlite3). Only these differ,
through `dialectFor()`:

- DDL: `WITHOUT ROWID` and separate `CREATE INDEX` on SQLite.
- Upserts into the dirty table: `ON DUPLICATE KEY UPDATE ... LEAST/VALUES()` versus
  `ON CONFLICT DO UPDATE ... MIN/excluded`.
- `INSERT IGNORE` versus `INSERT OR IGNORE`, and `CAST(x AS CHAR)` to read datetimes as strings.
- Triggers: `BEGIN IF cond THEN ... END IF; END` versus `WHEN (cond) BEGIN ... END`.
  `<=>` versus `IS NOT` for nullable transfer sides.
- `GET_LOCK` only on MariaDB.

`REPLACE INTO`, `UNION ALL`, `NOT EXISTS` and `CASE` are shared. No window functions and no
LATERAL joins are used. In the unit tests (`TYPEORM_SYNCHRONIZE=true`), these tables would be
TypeORM entities so `synchronize` creates them, plus the triggers from a migration or a
test-setup hook. `sqlite-check.ts` shows the whole thing working on SQLite.

## Alternative considered: stored `sub_transaction.totalInclVat`

Measured on tier M with a scratch `(id, transactionId, toId, totalInclVat)` table and covering
indexes:

| query                       | stored column | ledger, no checkpoints | ledger + checkpoint |
|-----------------------------|---------------|------------------------|---------------------|
| heaviest buyer, now (37k tx)  | 18.7 ms       | 5.6 ms                 | ≈1 ms               |
| heaviest seller, at date (93k)| 46.4 ms       | 9.5 ms                 | ≈1 ms               |
| all users, now              | 241 ms        | 63 ms                  | 4 ms                |

The stored column removes the `sub_transaction_row ⨝ product_revision` join. It still needs
`transaction ⨝ sub_transaction` to get `fromId` and `createdAt`, and still scans every event of
a user. Scaling linearly to L (×25), a heavy user costs about 0.5–1 s and all users about 6 s,
which misses the targets. Fixing that means denormalising `fromId` and `createdAt` too, and then
you have built the ledger. I prefer the ledger.

## Are checkpoints needed?

Ledger-only reads scale with a user's total event count. At tier L, the heaviest buyer has about
780k entries and each of the 12 sellers about 600k. At the measured 6–8M entries/s, that is
about 100–130 ms per heavy user. All users is about 1.6–2 s for 12.9M entries. Both are at or
over target, and both grow with history. With monthly checkpoints, any read touches at most one
checkpoint row per user plus one month of entries. That is about 16k entries for the heaviest
user and about 270k for everyone at L, roughly 3 ms and under 100 ms. It stays flat as history
grows. A shorter interval (weekly) is a one-line change if XL-size sellers need it.
