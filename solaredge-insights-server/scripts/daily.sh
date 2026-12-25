#!/bin/bash
# Pulls the new readings and makes a backup. Run it once a day on macOS, for example with launchd.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
umask 077

BACKUP_DIR="${BACKUP_DIR:-$HOME/Energy-Readings-Backup}"
DB="$(sed -n "s/^DB_PATH=//p" .env | tr -d "\"'")"
YESTERDAY="$(date -v-1d +%F)"
failed=()

ask() { sqlite3 -readonly -cmd '.timeout 30000' "$1" "$2"; }
# The workflow continues in Temporal when this stops waiting for it.
wait_one_hour() { perl -e 'alarm 3600; exec @ARGV' "$@"; }

start_services() {
  if ! nc -z localhost 7233 2>/dev/null; then
    nohup temporal server start-dev --db-filename temporal.db >tmp/temporal.log 2>&1 &
    for _ in $(seq 30); do nc -z localhost 7233 2>/dev/null && break; sleep 1; done
  fi
  pgrep -f 'ace temporal:worker' >/dev/null || nohup node ace temporal:worker >tmp/worker.log 2>&1 &
  nc -z localhost "$(sed -n 's/^PORT=//p' .env | tr -d "\"'")" 2>/dev/null || nohup node ace serve >tmp/web.log 2>&1 &
  if uses_franklinwh && ! pgrep -f 'env-file ../solaredge-insights-server/.env worker.py' >/dev/null; then
    (cd ../franklinwh-worker && nohup uv run --env-file ../solaredge-insights-server/.env worker.py \
      >../solaredge-insights-server/tmp/franklinwh-worker.log 2>&1 &)
  fi
}

uses_zappi() { grep -qE "^MYENERGI_API_KEY=[\"']?[^\"' ]" .env; }
uses_franklinwh() { grep -qE "^FRANKLINWH_EMAIL=[\"']?[^\"' ]" .env; }

pull_solaredge() {
  wait_one_hour node ace solaredge:pull --start "$(date -v-364d +%F)" --end "$YESTERDAY"
}

pull_franklinwh() {
  local start
  # Starts at the last complete day or at an earlier gap. FranklinWH can refuse a day for ever, so a gap is tried for 30 days.
  start="$(ask "$DB" "
    with recursive
      complete(day) as (
        select day from franklin_days
        where retrieved_on > day and home is not null and day in (select day from franklin_power_samples)
      ),
      recent(day) as (
        select date('$YESTERDAY', '-29 days') union all select date(day, '+1 day') from recent where day < '$YESTERDAY'
      )
    select min(day) from (
      select max(day) as day from complete
      union all select min(day) from recent where day not in complete
      union all select date('$YESTERDAY', '-2 days')
    )")"
  wait_one_hour node ace franklinwh:pull --start "$start" --end "$YESTERDAY"
}

pull_zappi() {
  wait_one_hour node ace zappi:pull --start "$(date -v-364d +%F)" --end "$YESTERDAY"
}

# One file per month, replaced every day. A copy with fewer readings never replaces an older one.
back_up() {
  local target new count='select (select count(value) from readings) + (select count(*) from franklin_days) + (select count(*) from franklin_power_samples)'
  target="$BACKUP_DIR/readings-$(date +%Y-%m).sqlite"
  new="$target.$$.new"
  mkdir -p "$BACKUP_DIR" && ask "$DB" "vacuum into '$new'" || return 1
  [ "$(sqlite3 "$new" 'delete from solaredge_connections; vacuum; pragma integrity_check')" = ok ] || return 1
  if [ -f "$target" ] && [ "$(ask "$new" "$count")" -lt "$(ask "$target" "$count")" ]; then
    rm -f "$new"
    return 1
  fi
  chmod 400 "$new" && mv -f "$new" "$target" && echo "Backup: $target, $(ask "$target" "$count") rows"
}

echo "== $(date)"
start_services
sleep 10
pull_solaredge || failed+=(SolarEdge)
if uses_franklinwh; then pull_franklinwh || failed+=(FranklinWH); fi
if uses_zappi; then pull_zappi || failed+=(Zappi); fi
back_up || failed+=(backup)

if [ ${#failed[@]} -gt 0 ]; then
  echo "Failed: ${failed[*]}"
  osascript -e "display notification \"Failed: ${failed[*]}. See tmp/daily.log.\" with title \"Energy readings\""
  exit 1
fi
