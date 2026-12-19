#!/bin/bash
# Re-load tier L and oracle-compare each candidate. Usage: run-compare-L.sh c d b a
cd "$(dirname "$0")/../.." || exit 1
source cli/load-gen/env.sh
export TYPEORM_DATABASE=balance_lt
for n in "$@"; do
  echo "=== $n: loading L $(date +%T)"
  pnpm loadgen --tier L --seed 1 --reset > /tmp/L-gen-$n.log 2>&1 || { echo "gen failed"; exit 1; }
  echo "=== $n: compare $(date +%T)"
  pnpm loadgen:compare --oracle /tmp/oracle-L-seed1 --limit 1500 --impl cli/load-gen/candidates/$n/index.ts > /tmp/L-compare-$n.log 2>&1
  echo "compare exit $?"
done
echo "=== ALL DONE $(date +%T)"
