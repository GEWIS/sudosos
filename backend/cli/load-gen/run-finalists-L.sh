#!/bin/bash
# Reload tier L from scratch for every candidate (so none benefits from another's indexes),
# then bench and oracle-compare it. Usage: run-finalists-L.sh c d b a
cd "$(dirname "$0")/../.." || exit 1
source cli/load-gen/env.sh
export TYPEORM_DATABASE=balance_lt
OUT=cli/load-gen/results
ORACLE=/tmp/oracle-L-seed1
for n in "$@"; do
  echo "=== $n: loading L $(date +%T)"
  pnpm loadgen --tier L --seed 1 --reset > /tmp/L-gen-$n.log 2>&1 || { echo "gen failed"; exit 1; }
  if [ ! -f $ORACLE/meta.json ]; then
    echo "=== oracle L $(date +%T)"
    pnpm loadgen:oracle --db balance_lt --out $ORACLE > /tmp/L-oracle.log 2>&1 || { echo "oracle failed"; exit 1; }
  fi
  echo "=== $n: bench $(date +%T)"
  pnpm loadgen:bench --label $n-L --timeout 900 --impl cli/load-gen/candidates/$n/index.ts --out $OUT/$n-L.json > /tmp/L-bench-$n.log 2>&1
  echo "=== $n: compare $(date +%T)"
  pnpm loadgen:compare --oracle $ORACLE --limit 1500 --impl cli/load-gen/candidates/$n/index.ts > /tmp/L-compare-$n.log 2>&1
  echo "compare exit $?"
done
echo "=== ALL DONE $(date +%T)"
