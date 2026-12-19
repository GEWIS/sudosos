# Candidate d: time-bucketed balance checkpoints

## Design

Two new tables:

- `balance_period(grain, userId, periodStart, net, lastTransactionId, lastTransferId)`, PK
  `(userId, grain, periodStart)`, plus a covering index `(grain, periodStart, userId, net,
  lastTransactionId, lastTransferId)`. Each row holds one user's net balance change over one
  closed calendar period, and the highest transaction id and transfer id that moved it.
- `balance_period_state(id=1, grains, closedUntil, builtRowId, builtTransferId)`. `closedUntil`
  is a naive `'YYYY-MM-DD HH:MM:SS'` boundary: every event with `createdAt < closedUntil` is in
  the period table. The two ids are watermarks taken when the table was last built.

By default the grains form a chain, `month,day` (`BP_GRAINS` env var, used only for the
trade-off runs below). Every closed day has a row. Every month whose last day is closed has a
row too. A month row is the sum of its day rows.

Balance of U at T (T omitted = now, no upper bound):

```
cut_M = min(floor_month(T), floor_month(closedUntil))
cut_D = min(floor_day(T),   closedUntil)
balance = SUM(month rows, periodStart <  cut_M)
        + SUM(day rows,   cut_M <= periodStart < cut_D)
        + live ledger scan: cut_D <= createdAt [<= T]
```

All users at once is the same query without a user filter. The result goes into the same outer
select as before (user columns, fines, member_user, POS excluded, deleted/inactive/userTypes,
min/max balance, fine filters, orderBy, pagination). `calculateTotalBalances` is inherited and
calls the fast `getBalances`.

### Boundaries, ties, mid-period dates

- Periods partition events by `periodStart <= createdAt < periodEnd`. Every cut is a boundary
  of the next finer grain, and the live scan starts with `>=` at the last cut. Each event is
  therefore counted exactly once. An event exactly on a boundary belongs to the period that
  starts there. Events that share a timestamp always land in the same period. Nothing uses a
  strict `>` cursor.
- If T falls in the middle of a day: full months before T's month, plus day rows of T's month
  before T's day, plus an exact ledger scan of `[00:00 of T's day, T]` (inclusive). If T is
  exactly on a boundary, the live scan covers only `createdAt = T`.
- Transaction-side events are keyed on the parent `transaction.createdAt`, as in the spec,
  never on `sub_transaction.createdAt`.

### Time zones / DST

Period arithmetic never converts a stored value. Boundaries are computed on the naive DATETIME
strings the DB stores. In SQL that is `DATE_FORMAT(x, '%Y-%m-01 00:00:00')` and similar. In JS
the calendar components are treated as UTC (`Date.UTC`, `setUTCDate`). So there are no DST
gaps or overlaps between periods. The only conversion is `date -> toMySQLString(date)` for the
`T` parameter, which is exactly what the baseline does. DB min dates and `closedUntil` are read
back as formatted strings, never as JS `Date`, so mysql2's local-time parsing can't shift them.
The close target uses the server's local naive "now" minus a 1 h lag.

### Builder (set-based SQL)

`prepare()` creates the tables and indexes, then builds all closed periods. It is idempotent:
it rebuilds only when the state is missing or the grain set changed. The finest grain is built
from the ledger one calendar month at a time. Chunk ends are rounded to finest-grain
boundaries, so a week is never split across chunks. Each chunk is one statement:

```sql
INSERT INTO balance_period (...)
SELECT 'D', z.userId, z.ps, SUM(z.net), MAX(z.txId), MAX(z.tfId) FROM (
  SELECT CASE WHEN k.k=0 THEN a.fromId ELSE a.toId END userId, a.ps,
         CASE WHEN k.k=0 THEN -a.v ELSE a.v END net, a.tx txId, NULL tfId
  FROM (SELECT t.fromId, st.toId, DATE_FORMAT(t.createdAt,'%Y-%m-%d 00:00:00') ps,
               SUM(str.amount*pr.priceInclVat) v, MAX(t.id) tx
        FROM transaction t JOIN sub_transaction st ... JOIN sub_transaction_row str ... JOIN product_revision pr ...
        WHERE t.createdAt >= ? AND t.createdAt < ? GROUP BY t.fromId, st.toId, ps) a
  CROSS JOIN (SELECT 0 k UNION ALL SELECT 1) k          -- one pass over rows, unpivot buyer/seller
  UNION ALL SELECT fromId, ps, -SUM(amountInclVat), NULL, MAX(id) FROM transfer ... GROUP BY fromId, ps
  UNION ALL SELECT toId,   ps,  SUM(amountInclVat), NULL, MAX(id) FROM transfer ... GROUP BY toId, ps
) z GROUP BY z.userId, z.ps
```

Coarse rows are then built from finer rows with `INSERT ... SELECT ... FROM balance_period
WHERE grain='D' ... GROUP BY userId, month(periodStart)`.

Measured on M: cold `prepare` takes 2.8-3.1 s, including creating 3 ledger indexes. That
builds 117,565 day rows and 30,391 month rows.

The other public entry point is `rebuildPeriods(from, ids?, until?)`. It deletes and rebuilds
the closed periods that overlap `[from, until]` (default: up to closedUntil), for all users or
only `ids`, in one DB transaction.

### Keeping it exact (read-time maintenance, `ensureFresh`)

Every read first does two cheap checks:

1. **Advance.** If `closedUntil < floor_day(now - 1h)`, build day rows for the newly closed
   days and month rows for the newly complete months, then move `closedUntil`. This happens
   about once a day and costs one day of ledger.
2. **Backdated-insert detection (watermark).** The check is:

   ```sql
   SELECT t.fromId, st.toId, t.createdAt FROM sub_transaction_row str JOIN sub_transaction st ... JOIN transaction t ...
   WHERE str.id > :builtRowId AND t.createdAt < :closedUntil
   UNION ALL SELECT fromId, toId, createdAt FROM transfer WHERE id > :builtTransferId AND createdAt < :closedUntil
   ```

   It is a PK range scan over the rows inserted since the last build, which is at most about one
   day of rows. Any hit means a row was inserted into closed history. That includes a backdated
   transaction and a new row on an old sub_transaction. The fix is `repair(min(createdAt),
   affected users)`: only those users are rebuilt, from that day on. After that the watermarks
   move forward. The watermark is on `sub_transaction_row`, not `transaction`, because only
   rows and transfers move balances.

Writes take `SELECT ... FOR UPDATE` on the state row, inside one DB transaction. A concurrent
reader sees either the old or the new period rows (single statement, InnoDB snapshot). It
never sees a mix. `closedUntil` only grows. Periods below it change only atomically during a
repair.

The 1 h lag covers a narrow race: an auto-increment id lower than the watermark that commits
after the build with a `createdAt` before `closedUntil`. With the lag, that insert would have
to stay uncommitted for over an hour.

### Deletes / updates (not detectable by a watermark)

`TransactionService.deleteTransaction` / `updateTransaction` and `TransferService` already call
`clearBalanceCache(userIds)` after a hard delete. This class turns that call into a rebuild of
those users' periods.

- `clearBalanceCache(ids)` as called today rebuilds the users' whole history. That costs 1.6-2.0 s
  on M for the heaviest buyer plus the biggest seller, and an estimated 30-60 s on L. Too slow
  for a request path.
- `clearBalanceCache(ids, at)` (new optional parameter; `at` = createdAt of the
  deleted/changed event) rebuilds only the day and month containing `at`. That took **6 ms**
  on M for the same users.
- `clearBalanceCache()` with no ids does a full rebuild, i.e. `prepare`. `updateBalances({})`
  runs `ensureFresh`. `updateBalances({ids})` rebuilds those users.

The legacy `balance` table is ignored. `clearBalanceCache` still deletes from it, through
`super`, so nothing else changes. It can be dropped together with the `Balance` entity later.

## Write path / migration requirements

- **Migration:** create `balance_period` and `balance_period_state`, plus the indexes
  `transaction(fromId, createdAt)`, `transfer(fromId, createdAt)` and
  `transfer(toId, createdAt)`. The backfill is the same code as `prepare()`. It can also run
  lazily on the first read, but on L that blocks the first read for minutes, so run it in the
  migration.
- **Subscribers (`src/subscriber/*`): no change needed.** Inserts through any path, including
  bulk and raw SQL, are picked up by the live window or by the watermark check.
- **Services (required for L):** pass the event's `createdAt` into the invalidation.
  - `TransactionService.invalidateBalanceCache(transaction)` should call
    `clearBalanceCache(userIds, transaction.createdAt)`.
  - `TransferService.invalidateBalanceCaches(transfer)` should do the same with
    `transfer.createdAt`.
  - `updateTransaction` already invalidates both the old version (via `deleteTransaction`) and
    the new one, so both dates are covered.
- **Cron:** the existing nightly `updateBalances({})` at 01:41 already advances the periods,
  so the first read of the day doesn't pay for it.

## SQL dialects

Everything is MariaDB/MySQL plus SQLite, from one code path with a small `Dialect` shim:

- `DATE_FORMAT` / `WEEKDAY` on MariaDB, `strftime` on SQLite.
- `information_schema` index check on MariaDB (MySQL 8 has no `CREATE INDEX IF NOT EXISTS`),
  `CREATE INDEX IF NOT EXISTS` on SQLite.
- No `FOR UPDATE` on SQLite, which serialises writers anyway.
- `periodStart` is `datetime` on MariaDB and `varchar(19)` on SQLite. Boundaries carry no
  fractional part. That matters on SQLite, which stores `createdAt` both with `.SSS` and without
  it: `'X'` and `'X.000'` both compare `>=` the boundary `'X'`.

Nothing else is dialect-specific: `INSERT ... SELECT`, `UNION ALL`, `CROSS JOIN`, `CASE`,
`GROUP BY` aliases. **Not executed on SQLite in this work.** Only MariaDB 12.3 was run.

## Correctness results (tier M, MariaDB)

- `loadgen:compare`, full oracle with no `--limit` (50 global snapshots + 862,206 deep calls):
  **911,896 comparisons, 0 mismatches** (310 expected POS misses). Took 18 min, about
  1 ms per `getBalance(user, date)`.
- `--limit 3000 --cache-clear` on a freshly restored DB: prepare 3058 ms, 52,700 comparisons,
  0 mismatches. Second run, warm: 0 mismatches. `--now`: 994 comparisons, 0 mismatches.
- `writetest.ts` diffs all users (`getBalances`) plus 3 single users (`getBalance`) against a
  brute-force SQL of the spec. It checks 7-8 instants after each mutation:
  - a backdated tx + transfer in a closed month;
  - inserts at an existing event's exact timestamp;
  - inserts at the ledger's max timestamp;
  - inserts in the live window;
  - inserts at `YYYY-MM-01 00:00:00` and `23:59:59.999`;
  - a row added to an old sub_transaction;
  - a hard delete + `clearBalanceCache(ids)`;
  - a hard delete + `clearBalanceCache(ids, createdAt)`;
  - a 3-week-stale `closedUntil` advanced on read.

  All checks passed. Two consecutive runs on the same DB both passed.

`lastTransactionId` / `lastTransferId` are the max ids of the events counted (as buyer or
seller, for transactions with at least one row), or -1 when there are none, as in the baseline.
`lastTransactionDate` joins that transaction. These fields are not checked by the oracle.

## Benchmark (tier M, `results/d-M.json`; noisy, shared MariaDB)

| scenario | d (ms) | baseline (ms) |
|---|---|---|
| prepare (cold, incl. indexes) | 2798 | - |
| cold: getBalance heavy user | 5.1 | 475 |
| cold: getBalance median user | 2.1 | 3.5 |
| cold: getBalance heavy user @mid | 2.9 | n/a (bench bug) |
| cold: getBalances all, now | 24.6 | 24,570 |
| cold: calculateTotalBalances now | 23.7 | 36,802 |
| updateBalances all | 1.4 | 14,204 |
| warm: getBalance heavy user | 2.2 | 140 |
| warm: getBalances all, now | 16.3 | 1,130 |
| warm: getBalances all @mid | 18.8 | n/a |
| warm: calculateTotalBalances now | 20.9 | 1,204 |

"Cold" and "warm" are the same for this design: the `balance` table is not used.

Rows examined, from MariaDB `ANALYZE FORMAT=JSON` on M:

| query | rows examined | breakdown |
|---|---|---|
| all users, now | ~64k | 30,391 month index entries + 7 day rows + 0 live (no events today) + per-user joins |
| all users @mid | ~40k | 15,424 month + 2,452 day rows + live day window (80 tx -> 122 st -> 298 rows) + 10 transfers |
| heavy buyer @mid | 256 | 23 month + 29 day rows + 13 tx of that day through `IDX_bp_tx_from_created` |
| heavy seller @mid | 506 | 52 period rows + the day's 80 tx -> st filtered on `toId` |

## Bucket-size trade-off (M, best of 5, ms)

| grains | period rows | prepare | all@now | all@mid | heavy buyer @mid | heavy seller @mid |
|---|---|---|---|---|---|---|
| **month,day** | 30.4k M + 117.6k D | 2.7 s | 20.8 | 11.9 | 1.2 | 1.2 |
| month | 30.4k | 2.3 s | 19.2 | 33.4 | 5.1 | 9.4 |
| week | 61.6k | 2.4 s | 33.1 | 18.3 | 1.6 | 1.7 |
| day | 117.6k | 2.4 s | 55.2 | 32.6 | 1.9 | 1.6 |
| week,day | 61.6k W + 117.6k D | 3.2 s | 34.3 | 18.7 | 1.4 | 1.3 |

The cost model is: rows read = (all coarse rows) + (fine rows inside the current coarse period)
+ (live window of at most one finest period).

- A single coarse grain makes the live window large. With month only, a mid-month query scans
  up to a whole month of ledger, which is why seller @mid is 9.4 ms here.
- A single fine grain makes the all-users sum large. With day only, every day row is read
  (55 ms here).
- `month,day` bounds both: at most ~49 + ~30 rows per user, plus at most one day of ledger.

Extrapolation to L (25x events, 5x users, same 4-year span; M has 4.2k tx/month):

| grains | all users now, rows read at L | worst single user / seller window at L | verdict |
|---|---|---|---|
| month | <=245k month rows + live month (~104k tx, 375k rows) | up to a month of ledger (~104k tx) | ~1-2 s all users; seller ~0.3-0.6 s, misses <100 ms |
| day | all day rows, est. 1.5-3M (cap 5k x 1461 = 7.3M) | <=1 day (~3.4k tx) | all users ~1-3 s; borderline on the 3 s target |
| week | <=5k x 209 = 1M (est. 0.4-0.7M) + <=1 week (~24k tx) | ~24k tx | ok but worse than month,day everywhere |
| **month,day** | est. 150-200k month + <=150k day (current month) + 1 day (~3.4k tx / 12k rows) | 49 + 30 rows + 1 day | est. 0.2-0.5 s all users now/historic; single user 5-20 ms |

Other L estimates for `month,day`:

- Full backfill: linear in rows. 2.7 s x 25 is about 70 s, plus index builds on 5M
  transactions, so an estimated 1.5-3 min, one-off in the migration.
- Daily advance: one day of ledger, under 100 ms.
- Per-read freshness check: a PK range over at most about one day of new rows (~12k at L),
  roughly 5-20 ms.

I did not generate tier L. The read path's work is bounded by the size of the period table and
of one day of ledger, not by history length, so M plus these row counts make the scaling clear.
Only the backfill time is a true extrapolation.

## Risks / trade-offs

- **The read path can write.** The first read after the daily close, or after a backdated
  insert, pays for the advance or repair, inside a lock on the state row. The cron makes the
  daily case rare.
- **`INSERT ... SELECT` under REPEATABLE READ** takes shared locks on the ledger rows it scans.
  That is fine for one day or a targeted repair. For the full backfill, run it in the migration,
  or set the session to READ COMMITTED. Under READ COMMITTED the build may see rows newer than
  the watermark. They are re-detected and repaired idempotently on the next read.
- **Deletes and updates that skip `clearBalanceCache`** go undetected: raw-SQL deletes, or edits
  to `createdAt` / amounts / `product_revision.priceInclVat` in closed history. That is the same
  contract as today's cache. Revisions are immutable, so the price case doesn't occur in the app.
  An admin can run `clearBalanceCache()` (full rebuild) or `rebuildPeriods(from)`.
- **Without the `at` argument, deletes cost a full-history rebuild of the affected users.** At L
  that is tens of seconds for a big seller. The one-line change per service listed above is
  needed before production.
- **Planner risk on L.** For a single seller, the live-window seller branch must be driven by
  `transaction.createdAt` (one day), not by `sub_transaction.toId` (the seller's whole
  history). MariaDB picked the right plan on M. If it doesn't on L, add a
  `FORCE INDEX`, or a covering `sub_transaction(transactionId, toId)` index.
- **Storage.** About 2-3M extra small rows at L, plus three secondary indexes on the ledger.

## Files

- `index.ts`: the candidate (`PeriodBalanceService`, `prepare`, `rebuildPeriods`).
- `writetest.ts`: destructive write-path test against brute-force SQL
  (`TZ=UTC pnpm exec ts-node cli/load-gen/candidates/d/writetest.ts`). Run it only on your own
  DB, then restore that DB from `cand_template`.
