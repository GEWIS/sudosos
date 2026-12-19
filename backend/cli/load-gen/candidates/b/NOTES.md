# Candidate b: always-warm head cache + checkpoints

Files: `index.ts` (service + `prepare`), `writepath-test.ts` (mutating brute-force test, own DB only).

## Idea in one paragraph

Keep `balance` as a delta cache but make the cursor an **id** (not a timestamp) and make every
refresh/read a set-based query over the *id tail only*. For historic `date` reads keep **checkpoints**
(`balance_snapshot`): per-user sums as of a time `A`, bounded by id cursors, so a read at `T` is
`checkpoint(A<=T) + events in (A, T]` instead of a full ledger scan. Both are plain tables; both are
exact for any insert order (back-dated rows, equal timestamps) because exactness comes from *set
predicates*, not from cursor arithmetic on timestamps.

## Tables (all created by `prepare()` / `ensureSchema()`)

| table | content |
|---|---|
| `balance` (existing, 2 columns added) | `userId, amount, lastTransactionId, lastTransferId` as before, plus `cursorTransactionId`, `cursorTransferId` (default -1 = invalid row). `amount` = sum of **all** events of the user with `transaction.id <= cursorTransactionId` and `transfer.id <= cursorTransferId`, no time condition. `lastTransactionId/lastTransferId` keep their old meaning (user's highest event id) so the subscribers' `lastTransactionId < entity.id` check still works. |
| `balance_snapshot_meta(asOf PK, cursorTransactionId, cursorTransferId, anchor)` | one row per checkpoint |
| `balance_snapshot(asOf, userId, amount, lastTransactionId, lastTransferId)` PK(asOf,userId) | checkpoint `(A, cx, cy)` holds, per user, the sum of events with `createdAt <= A AND id <= cx` (transfers: `<= cy`). Missing row = 0. |
| `balance_dirty(userId, markedAt)` | users whose history was edited/deleted (see below) |
| index `sub_transaction(toId, transactionId)` | makes "seller's rows after id X" a range scan (the FK index on toId alone cannot) |

## Semantics / why it is exact

Event set of user U at instant T is `S(T) = {e : e.createdAt <= T}` (inclusive, ties all included).

* **Head (T = now / >= every createdAt):** `S = {e : id <= c} ∪ {e : id > c}`. Cached amount covers the first set,
  the live tail query covers the second. There is no time predicate, so back-dated and same-timestamp
  rows can neither be skipped nor double counted. The tail is read per user with its own cursor
  (`t.id > bc.cursorTransactionId`), so even partially refreshed caches are exact.
  `getBalances({date})` with `date >= max(createdAt)` takes this path (tie at the boundary is fine: inclusive).
* **Historic (T < max createdAt):** pick the newest checkpoint `(A, cx, cy)` with `A <= T`. Then
  `S(T) = {createdAt<=A, id<=cx}  ⊎  {A < createdAt <= T}  ⊎  {createdAt <= A, id > cx}`.
  The three sets are disjoint and their union is exactly `{createdAt <= T}` (first and third split
  `createdAt<=A` by id; second is the rest). The checkpoint stores the first, a createdAt-index range
  scan gives the second, an id-tail scan with `createdAt <= A` gives the third (back-dated rows that arrived after the
  checkpoint was cut). No cursor ever compares timestamps, so ties cannot be skipped:
  `createdAt > A` and `createdAt <= A` are complementary predicates.
* Pair trick: all-users passes group the rows per `(buyer, seller)` (<= users x sellers groups) once and fan out
  to both parties through a 2-row helper, so the 18M-row join is done once instead of twice.
* Straggler safety: the cache only ever absorbs ids `<= safe watermark` = highest id whose `updatedAt <= NOW() - 10s`
  (`GRACE_SECONDS`). Reads add the **live** tail beyond the cursor, so reads never depend on the watermark.
  Risk: an id allocated early whose transaction commits more than 10 s later than a higher id would be
  missed by the cache. (Bulk imports that hold a transaction open longer: call `refreshBalances` after them, or
  `clearBalanceCache()` for a full recompute.)

## Algorithms

* `refreshBalances({ids?, headOnly?, graceSeconds?})`: single entry point, serialised by `GET_LOCK`.
  Full run: (1) checkpoints with `cursor < W` are rebased: only checkpoints with `asOf >= min(createdAt of the new rows)`
  can contain late rows, all others just get their cursor bumped (one UPDATE, normally *all* of them);
  (2) dirty users' checkpoint rows are recomputed; (3) a new checkpoint is cut when >= 25000 new events
  arrived (`SNAPSHOT_EVERY`) so a historic window never exceeds that; (4) head: rows missing/invalid are rebuilt from the newest
  checkpoint plus a window (one statement, set-based), valid rows get `amount += delta(cursor, W]` and
  `cursor = W`. Cost = O(new events + users). Nothing scans history except the very first build.
* First build (`prepare()` on an empty cache): choose K=ceil(events/25000) checkpoint times from id quantiles, then one
  incremental pass in K createdAt windows (`checkpoint_k = checkpoint_{k-1} + window`), so total work = one ledger scan.
* `getBalances`: if any user in scope has a missing/invalid head row it first runs a head-only refresh for just those users
  (single user or cold cache repaired in one set-based pass from the newest checkpoint, never from zero), then one SQL:
  `user LEFT JOIN balance LEFT JOIN (tail delta)` / `user LEFT JOIN balance_snapshot LEFT JOIN (window ∪ late)`.
  Output columns/filters/ordering/pagination/fines/memberId/POS-exclusion are the same as the original.
* `updateBalances(params)` = `refreshBalances({ids})`. `calculateTotalBalances`/`getBalance` are inherited unchanged.
* `clearBalanceCache(ids)`: deletes head rows and marks the users dirty (their checkpoints are ignored on reads, using the ledger for
  their share, until the next full refresh repairs them). `clearBalanceCache()` wipes head and checkpoints.
  Needed only for edit/delete of history (exactly what `TransactionService.invalidateBalanceCache` / `TransferService.invalidateBalanceCaches` already call);
  inserts never need it.

## Cron / subscribers / migration

* `cron.ts`: replace the nightly `updateBalances({})` (and the startup call) by `refreshBalances()` **every few minutes (e.g. `*/5 * * * *`)**
  plus once at startup (it builds the checkpoints on first run: one ledger pass). A refresh of 5 minutes of traffic is a few ms of index range scans.
  Optional nightly `clearBalanceCache()` + `refreshBalances()` = full self-heal / audit (cost = one ledger pass).
  `maintenance.ts` calls `updateBalances({})` which now does the same thing.
* `src/subscriber/*`: **no change required.** They call `getBalance(user)` (head path, a single-user tail) and
  `getBalance(user, createdAt - 1ms)` (historic path: checkpoint + <= 25k-event window, constant in table size).
  `balance.lastTransactionId < event.entity.id` keeps its meaning. No write-time hook, no triggers, nothing to keep in sync on insert,
  bulk inserts, back-dated imports or equal timestamps; they are picked up by the live tail and absorbed at the next refresh.
* Migration (real repo): TypeORM migration adding the two `balance` columns (`INT NOT NULL DEFAULT -1`), the three tables,
  the `sub_transaction(toId, transactionId)` index; update the `Balance` entity (new columns) and add entities (or raw SQL) for snapshot tables.
  Because the default is -1 (= invalid), any old row is rebuilt automatically. The old positional `REPLACE INTO balance select ...` in
  `updateBalances` must go (it is overridden). Then run `refreshBalances()` once (first build).
  `CREATE TEMPORARY TABLE` privilege is needed for the refresh.
* `prepare()` here does DDL + first build, idempotent (re-running only refreshes).

## SQL dialect

MariaDB/MySQL only (`GET_LOCK`, `INSERT IGNORE`, multi-table `UPDATE .. JOIN`, `ON DUPLICATE KEY`, `FORCE INDEX`, `DATE_FORMAT`, `ALTER .. IF NOT EXISTS`).
Under SQLite (unit tests, better-sqlite3) every public method delegates to the unchanged `BalanceService` (`super`), so the existing tests keep
covering the original code path and do not need the new tables. The honest downside: unit tests do not exercise this SQL; it is covered by
`pnpm loadgen:compare` and `writepath-test.ts` against MariaDB (it could also be put in CI with a MariaDB service container).

## Results (tier M, seed 1, `cand_b`)

* `loadgen:compare --limit 3000`: 52700 comparisons, **0 mismatches** (warm, `--cache-clear`, and `--now`). Includes tie and just-before-tie instants.
* `writepath-test.ts`: 105525 comparisons against brute force (all users, ~10 instants incl. tie, tie-1ms, back-dated, "now", 20+ single-user reads each), **0 failures** after: live inserts,
  ties with existing timestamps, back-dated rows (before every checkpoint), refresh with and without grace, new checkpoint cut, history edit (transaction delete + `clearBalanceCache(ids)`, before and after repair),
  transfer delete, raw `DELETE FROM balance`, `clearBalanceCache()` and full rebuild. It also compares `lastTransactionId/lastTransferId`.
* bench (noisy, shared DB): see `results/b-M.json`. baseline -> b: cold all 24.6 s -> 33 ms; warm all 1.1 s -> 5 ms; cold total 36.8 s -> 5.5 ms; heavy user cold 475 ms -> 13 ms, warm 140 -> 1.3 ms; `updateBalances` 14.2 s -> 7.5 ms (steady state);
  all-users `@mid` ~20-95 ms (was failing), heavy user `@mid` 21 ms. `prepare` (first build, M) 1.6 s.

## Why it scales to tier L (rows examined; EXPLAIN / ANALYZE verified at M)

* Head read, all users: user scan 5k + per user `balance` PK lookup + tail range scan `id > min(cursor)` (PK range) -> examined rows = tail size (events since the last refresh) + users. With a 5-minute refresh that is
  a few thousand events, independent of the 5M history. ANALYZE at M: `t range PRIMARY rows 0`, `st range IDX_sub_transaction_to_transaction`, `tr range PRIMARY`.
  (An initial version without the constant lower bound let the planner scan all 200k transactions; the `lb` constant fixes that.)
* Head read, one user: `balance` PK + range on `(fromId, id)` / `(toId, transactionId)` / transfer `(fromId|toId)`: milliseconds even for the heaviest buyer, since only the tail is touched (heavy user 1.3 ms warm, 13 ms cold at M).
* Historic read: examined = window `(A, T]` (<= 25k events by construction, K checkpoints = events/25k, i.e. ~220 at L, 5k x 220 = 1.1M snapshot rows) + the id tail since the checkpoint was last rebased + users.
  The window uses `FORCE INDEX (createdAt)` ranges; at M the all-users mid read examined 2688 tx / ~9.5k rows / 239 transfers.
  Constant in table size; at L expect ~tens of ms single user, well under a second for all users (rows examined ~ 25k tx x 3.6 rows).
* Cold cache: head rebuilt from the newest checkpoint plus the window after it (not from 0): 33 ms at M for all users, similar at L. A cold *checkpoint chain* (never built / cleared) is one ledger pass (K windows, each a createdAt range): M 1.6 s -> L estimated 1-3 min, once, in `prepare()`/startup.
* Refresh steady state: O(new events + users), not scaling with history. Rebase is skipped for all checkpoints older than the oldest new row (normal case).

I did not generate tier L (the scaling argument is structural: all per-read scans are bounded by tail/window sizes; the only O(history) step is the one-time first build); the lead's L run should confirm the first-build time and that the planner keeps the same plans.

## Trade-offs / risks

* More state (3 tables, ~users x events/25k snapshot rows; L: ~1.1M rows ~ 60 MB) and one more cron job. Correctness does not depend on the cron: if it stops, reads get slower (tail grows) but stay exact.
* Edit/delete of history must go through `clearBalanceCache(ids)` (already the case in the existing services) or checkpoints/head for those users are wrong until a full `clearBalanceCache()`.
  Direct SQL edits of history are not detected (same as the old cache).
* The straggler grace (10 s) is a heuristic (see above). Mitigated by the nightly full rebuild if desired.
* Planner dependence: the tail/window scans rely on constant range bounds (`lb`, `FORCE INDEX` on createdAt); verified at M, needs a glance at L.
* Needs `CREATE TEMPORARY TABLES` + DDL migration; first request after a cache wipe pays the repair (tens of ms at M) inside the read (under a DB lock).
* Single-user historic reads right after a transaction (`getBalance(user, createdAt - 1ms)` in the subscriber) use the newest checkpoint window, so up to 25k events; fine but not O(1). Alternative if wanted: `head - events in (T, now]`.

## Recommendation

Strong candidate: exact by construction, tiny steady-state cost, no write-path hooks, and it preserves the existing `balance` concept. Choose it unless the lead prefers a design without any periodic job
or without the extra snapshot tables; combine its predicate-based exactness argument with whatever write-time ledger the other candidates use if the winner needs historic reads.
