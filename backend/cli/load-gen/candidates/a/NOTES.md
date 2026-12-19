# Candidate a: query rewrite + covering indexes only

No new tables and no new columns. The existing `balance` table stays the cache, with new
semantics. Everything else is SQL shape and indexes.

Files: `index.ts` (the service, plus `prepare()`), `probe.ts` (per-query timings, write-path test,
SQLite smoke test; not part of the deliverable).

## Design

### 1. One pass over the ledger, aggregated per (buyer, seller) pair

The full scan (cold reads, `updateBalances`, historic snapshots) is one join
`transaction -> sub_transaction -> sub_transaction_row -> product_revision`, grouped by
`(t.fromId, st.toId)`. That gives at most users x sellers rows. Node unpacks each pair: the buyer
gets `-v`, the seller `+v`. The old query joined the same tables in two UNION branches and then
joined the cache table into every branch. Transfers are two index-ordered `GROUP BY fromId` /
`GROUP BY toId` scans over covering indexes.

The transaction scan is split into 4 id ranges that run at the same time on separate pool
connections (`SCAN_PARALLELISM`, pool size is 4). For a date filter, the chunks are weighted
towards the id range that actually matches.

### 2. Cache invariant (id cursors, tie-safe and backdate-safe)

A `balance` row with `version = 2` means:

- `amount` = the sum of the user's events with `id <= cursor` (per kind) **and**
  `createdAt < balance.createdAt`.
- `lastTransactionId` / `lastTransferId` = the user's last visible event ids when the row was
  written (NULL = none). These are real ids, so the FKs and `ON DELETE CASCADE` keep working.
- `balance.createdAt` = the settle cutoff, which is DB `NOW(6) - 60 s` at write time.

"Now" = `amount` + events with `id > cursor` + events with `id <= cursor AND createdAt >= cutoff`
(the "window"). Ids are allocated monotonically, so anything inserted later has a higher id,
whatever its `createdAt` is. Ties on the same timestamp and backdated inserts cannot be skipped or
counted twice. The window handles two cases. First, events from the last 60 s are not folded into
`amount`. Second, a transaction that was still uncommitted at write time but has a lower id than a
committed one: it has a recent `createdAt`, so the window picks it up when it commits. This was
not handled before. The only case left uncovered is a backdated insert (`createdAt` more than 60 s
in the past) that is still uncommitted while a cache row for the same user is being written.

Rows with any other `version` are ignored on read. `prepare()` deletes them, because the old
timestamp-cursor rows cannot be read under this invariant.

### 3. Warm read path

MariaDB cannot range-scan `(userId, id > b.cursor)` per joined row. I checked this: both a join
and a correlated subquery read every row of the user, and "Range checked for each record" only
considers the PK. So there are two statements:

1. One statement per scope returns each cache row plus four O(1) backward index probes
   (`ORDER BY id DESC LIMIT 1` on `(fromId,id)`, `(toId,transactionId)`, and the two transfer
   indexes). It also returns the global id watermark (`MAX(id)`) and the minimum cutoff.
2. Only users whose probe is above their cursor get a tail scan. The tail scan uses literal
   `(user = ? AND id > ?) OR ...` ranges, chunked by 500 users and bounded by the watermark. The
   window part is one `createdAt >= minCutoff` range scan, filtered per user in Node.

Rows examined in the warm path = 4 index probes per user + the rows of events after each cursor +
events inside the window. It does not depend on ledger size.

### 4. Read-repair

Users in scope without a v2 row are computed and written back on read, so the cache warms itself.
With more than 100 such users it runs the parallel full scan; otherwise it uses per-user index
scans. A write failure, such as an FK violation from a concurrently deleted cursor, never fails
the read. That user simply stays uncached. Users whose amount does not fit `int(11)` also stay
uncached.

### 5. Historic `date`

`balance(T) = now - (events with createdAt > T)` or `events with createdAt <= T`. The service
picks whichever touches fewer rows, using an id-position estimate (`fractionAfter`) plus the share
of cold users. The "after" scan is bounded by the watermark that the "now" statement saw, so a
concurrent insert is never subtracted without having been added. `lastTransactionId` /
`lastTransferId` at T come from backward probes, and only for users that had events after T.
`calculateTotalBalances` is overridden to skip those probes, since it does not use them.

### Indexes (the migration this needs)

```sql
CREATE INDEX IDX_balance_str_cover        ON sub_transaction_row (subTransactionId, productProductId, productRevision, amount);
CREATE INDEX IDX_balance_st_tx_to         ON sub_transaction (transactionId, toId);
CREATE INDEX IDX_balance_st_to_tx         ON sub_transaction (toId, transactionId);
CREATE INDEX IDX_balance_t_from_id_created ON `transaction` (fromId, id, createdAt);
CREATE INDEX IDX_balance_t_created_from   ON `transaction` (createdAt, fromId);
CREATE INDEX IDX_balance_tf_from          ON transfer (fromId, id, createdAt, amountInclVat);
CREATE INDEX IDX_balance_tf_to            ON transfer (toId, id, createdAt, amountInclVat);
DELETE FROM balance WHERE version <> 2;   -- one-off cache reset
```

The `(x, id, createdAt)` order is deliberate. It serves the id-range tails, a covering date
filter, and the `ORDER BY id DESC LIMIT 1` probes without a filesort. The first version used
`(fromId, createdAt)`, and the probes did a filesort over the user's whole history. The
`balance` table schema is unchanged; only its meaning (`version`, `createdAt`) changes.

## Correctness

- `pnpm loadgen:compare --limit 3000 --cache-clear`: 52,700 comparisons, **0 mismatches**.
  This covers all 50 global snapshots (ties, just-before-tie, min, now) and 3,000 deep calls.
  Warm (no clear): 52,700 comparisons, 0 mismatches. `--now` cold and warm: 994/994, 0
  mismatches.
- Write path (`probe.ts writes`, MariaDB and SQLite): build the cache, then insert a transaction
  tied with the latest event's timestamp, two backdated transactions (buyer and seller side),
  a tied transfer, a backdated transfer, and a "now" transfer. Then: rebuild while an event is
  inside the settle window, insert again, and clear one row. All users (and scoped single users)
  were compared against brute-force SQL from the spec, now / at the backdated instant /
  now - 1 day. **0 mismatches** at every step.

## Benchmarks (tier M, shared noisy MariaDB)

| scenario | baseline | a |
|---|---|---|
| cold getBalance heavy | 475 ms | 130 ms |
| cold getBalance median | 3.5 ms | 4 ms |
| cold getBalance heavy @mid | failed | 53 ms |
| cold getBalances all, now | 24,570 ms | 336 ms |
| cold calculateTotalBalances now | 36,802 ms | 11 ms (cache already repaired by previous call) |
| updateBalances all | 14,204 ms | 307 ms |
| warm getBalance heavy | 140 ms | 2.2 ms |
| warm getBalances all, now | 1,130 ms | 9.4 ms |
| warm getBalances all @mid | failed | 230 ms |
| warm calculateTotalBalances now | 1,204 ms | 12 ms |

`prepare()` (index build) takes about 1 s at M.

## Scaling to tier L, and where this hits its floor

I did not generate tier L. The numbers below are extrapolated from M, with rows examined scaling
linearly (L ≈ 25.7x M rows, 5x users), assuming the indexes fit in the buffer pool.

- **Warm "now" (all users, single user, `calculateTotalBalances(now)`)**: O(users) probes + tail.
  Expect about 50 ms for all 5k users and a few ms for any single user, the heaviest included.
  **Meets the targets.**
- **Cold "now", all users**: every one of the 18M rows has to be touched once. There is no way
  around that without stored aggregates. At M, a single-threaded scan of 705k rows is about
  0.75 s; with 4 chunks in parallel it is about 0.3-0.4 s. **Expected at L: roughly 8-10 s with
  4-way parallelism (about 20 s single-threaded). That is 3-7x over the 3 s target.** It only
  happens after a cache wipe, because read-repair warms the cache on that one call.
  `updateBalances` (nightly cron) costs the same: about 10 s, against 128 s for the baseline.
- **Cold single heavy user**: a scan of that user's history (780k tx at L). Expect about 3 s
  once, then ms.
- **Historic, all users, T = mid**: half the ledger is scanned either way. Expect about 6 s at L
  (M: 230 ms). Inside the 10 s target, but not by much. T near now (the common case for totals)
  costs almost nothing.
- **Historic, single heavy user at mid**: half of that user's history. Expect about 1-1.5 s at L
  (M: 53 ms for a 35k-tx user). **Misses the 500 ms target.** Per-user snapshots would fix this,
  and they need storage this candidate rules out.

## Write path / subscribers

- `src/subscriber/transaction-subscriber.ts` and `transfer-subscriber.ts`: **no change needed.**
  They call `getBalance`. `lastTransactionId < event.id` keeps its meaning (the last id counted).
- `TransactionService.invalidateBalanceCache` / `TransferService.invalidateBalanceCaches` on
  update/delete stay as they are. Deleting a counted event without invalidating would leave the
  row stale, exactly as today. The `ON DELETE CASCADE` FK covers the case where the cursor itself
  is deleted.
- Remaining race: a delete commits and invalidates *between* a repair's scan and its write. The
  stale row then survives until the nightly `updateBalances`. The current code has the same
  race. If it matters, invalidate after commit and have the repair re-check the cursor ids.
- Bulk paths and raw-SQL inserts: nothing extra is needed, because ids are monotonic.

## SQL dialects

Everything runs on MariaDB/MySQL and on SQLite (better-sqlite3). `probe.ts smoke` runs the full
write-path test on in-memory SQLite: 0 mismatches. The dialect differences are confined to:
`DATE_FORMAT(...)` vs raw text timestamps (SQLite already stores sortable strings), the settle
cutoff expression (`NOW(6) - INTERVAL` vs `strftime(..., 'now', '-60 seconds')`), and index
creation (`information_schema` check vs `CREATE INDEX IF NOT EXISTS`). On SQLite, and inside a
transaction-bound manager, the scan chunks run sequentially. `REPLACE INTO`, `UNION ALL` with
per-branch `GROUP BY`, and correlated `ORDER BY ... LIMIT 1` subqueries work in both.

## Trade-offs and risks

- Filtering on balance, ordering, and pagination now happen in Node over the user list (at most
  a few thousand rows), not in SQL. Rows with equal sort keys are ordered by id; the old SQL left
  that order unspecified.
- Reads write to the cache (read-repair). Tests that assert on `balance` contents after a read
  would see rows.
- A cold full scan uses the whole pool (4 connections) for a few seconds.
- The window scan covers events since the oldest v2 row's cutoff. Without the nightly rebuild
  that range keeps growing.
- `lastTransactionId` counts only transactions that have rows. On the historic path it comes from
  `transaction` alone, so rowless transactions are counted there. This is an edge case and does
  not affect amounts.
- `balance.amount` is `int(11)`. Users above ±21M EUR stay uncached; widening to `BIGINT` would
  fix that.

## Recommendation

This shows how far indexes and query shape can go. The warm path is O(users), with no ledger
scan, and it meets every "now" target. Cold reads are 25-70x faster than the baseline. But the
pure approach has a hard floor: every cold or all-history read has to touch every
`sub_transaction_row`. At tier L that is about 10 s for a cold all-users read, and historic
single-user queries for heavy users stay above 1 s. I would not pick this as the winner if a
candidate with persisted per-period aggregates or snapshots is also exactly correct. I would take
its index set and id-cursor invariant as the base for that candidate, or ship it as the low-risk
fallback, since it needs no schema change beyond indexes and no subscriber changes.
