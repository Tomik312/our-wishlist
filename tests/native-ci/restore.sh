#!/usr/bin/env bash
# CI-only: the image pull is public; database clients never leave the container.
set -Eeuo pipefail
export LC_ALL=C
umask 077
stage=preflight
trap 'printf "Failed at %s (shell line %s)\n" "$stage" "$LINENO" >&2' ERR
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
[[ ${RUNNER_OS:-} == Linux && -d ${RUNNER_TEMP:?} ]]
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
harness="$repo/tests/native-ci"
unset DOCKER_HOST DOCKER_CONTEXT
[[ $(docker context show) == default ]]
[[ $(docker context inspect default --format '{{.Endpoints.docker.Host}}') == unix:///var/run/docker.sock ]]
# The locked manifest is reviewed explicitly when the public SQL history changes.
expected=$(cat "$harness/baseline.txt")
actual=$(find "$repo/supabase/migrations" -maxdepth 1 -type f -name '*.sql' -printf '%f\n' | sort)
if [[ "$expected" != "$actual" ]]; then
  echo 'Migration list changed. Review the historical restore baseline.' >&2; exit 1
fi
# Docker Official Images repo-info, postgres:17.12-bookworm, linux/amd64 manifest.
image=docker.io/library/postgres@sha256:c971265bf9c7e0a53d124a8d1d08ec8ced4d51476eba8ae119301a925f8b83f5
stage=pull-pinned-public-image
docker pull --platform=linux/amd64 "$image"
stage=create-isolated-container
work=$(mktemp -d "$RUNNER_TEMP/owl-native-ci.XXXXXXXX")
cid=
log=
cleanup() {
  local status=$?
  trap - EXIT
  set +e
  if [[ -n "$cid" ]]; then
    # This log belongs to this task's synthetic cluster; never inspect environment or archives.
    if [[ "$status" != 0 && -n "$log" ]] && docker exec "$cid" test -f "$log"; then
      printf 'Local PostgreSQL server log (last 30 lines):\n' >&2
      docker exec "$cid" tail -n 30 "$log" >&2
    fi
    docker rm -fv "$cid" >/dev/null
  fi
  rm -r -- "$work"
  exit "$status"
}
trap cleanup EXIT
# Override the image entrypoint: no default database, password, URL or network bootstrap.
cid=$(docker create --platform=linux/amd64 --network=none --user=postgres --read-only \
  --cap-drop=ALL --security-opt=no-new-privileges --tmpfs /tmp:rw,nosuid,nodev,mode=1777,size=768m \
  --entrypoint /bin/sleep "$image" infinity)
docker start "$cid" >/dev/null
[[ $(docker inspect --format '{{.HostConfig.NetworkMode}}' "$cid") == none ]]
native() { docker exec -i "$cid" "$@"; }
client() { local program="$1"; shift; native "$program" -w -h "$sock" -U postgres "$@"; }
sql() { local database="$1"; shift; client psql -X -qAt -v ON_ERROR_STOP=1 -d "$database" "$@"; }
src=owl_native_source
dst=owl_native_recovered
start_fixture() {
  local phase="$1" database="$2" base="/tmp/owl-$1"
  data="$base/pgdata"; sock="$base/socket"; log="$base/server.log"
  stage="$phase-initdb"
  native mkdir -m 700 "$base" "$sock"
  native initdb -D "$data" -U postgres --locale=C --encoding=UTF8 --auth-host=reject --auth-local=trust --no-instructions
  printf '%s\n' "listen_addresses = ''" "unix_socket_directories = '$sock'" \
    "unix_socket_permissions = 0700" "wal_level = logical" | native tee -a "$data/postgresql.conf" >/dev/null
  stage="$phase-pg-ctl-start"
  native pg_ctl -D "$data" -l "$log" -w -t 25 start
  [[ $(sql postgres -c "select current_setting('server_version_num')") == 170012 ]]
  [[ $(sql postgres -c "select inet_server_addr() is null and current_setting('listen_addresses') = ''") == t ]]
  # pg_dump never includes global roles; both new physical clusters get the same explicit contract.
  sql postgres -c 'create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls'
  client createdb --template=template0 "$database"
}
check_rows() {
  local db="$1" result
  result=$(sql "$db" < "$harness/verify.sql")
  if [[ "$result" != $'catalog-ok\nowner-ok\npartner-ok\noutsider-ok\ntrash-private-ok\ntrash-snapshot-ok\ntrash-restore-ok\ntrash-fields-ok' ]]; then
    printf 'Synthetic check labels received for %s:\n%s\n' "$db" "$result" >&2; return 1
  fi
}
dump_schema() {
  # PG17 randomizes the psql restriction nonce on each dump; all other lines must match.
  client pg_dump --schema-only --dbname="$1" | sed -E '/^\\(un)?restrict [^[:space:]]+$/d'
}
start_fixture source "$src"
stage=bootstrap-repository-sql
sql "$src" <<'SQL'
create schema auth;
create schema extensions;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
create publication supabase_realtime;
SQL
sql "$src" < "$repo/supabase_setup.sql"
while IFS= read -r migration; do
  stage="apply-$migration"; sql "$src" < "$repo/supabase/migrations/$migration"
done < "$harness/baseline.txt"
stage=synthetic-fixtures
sql "$src" < "$harness/fixtures.sql"
check_rows "$src"
stage=native-dump
dump_schema "$src" > "$work/schema.before"
client pg_dump --format=custom --dbname="$src" > "$work/synthetic.dump"
[[ -s "$work/synthetic.dump" ]]
native pg_restore --list < "$work/synthetic.dump" > "$work/archive.list"
grep -q 'TABLE DATA owl_trash_private entries' "$work/archive.list"
grep -q 'TABLE DATA public wishlist_items' "$work/archive.list"
grep -q 'POLICY public wishlist_items' "$work/archive.list"
stage=shut-down-source
native pg_ctl -D "$data" -w -t 25 -m fast stop
# No process, source DB connection or persistent server survives the switch.
if native pg_ctl -D "$data" status; then echo 'Source still running' >&2; exit 1; fi
start_fixture recovery "$dst"
stage=native-restore
[[ $(sql "$dst" -c "select to_regclass('public.wishlist_items') is null and to_regnamespace('auth') is null") == t ]]
client pg_restore --exit-on-error --single-transaction --dbname="$dst" < "$work/synthetic.dump"
stage=verify-recovered-schema-and-data
dump_schema "$dst" > "$work/schema.after"
if ! cmp -s "$work/schema.before" "$work/schema.after"; then
  echo 'Native schema mismatch. Normalized dump sizes and digests:' >&2
  wc -c "$work"/schema.{before,after} >&2; sha256sum "$work"/schema.{before,after} >&2; exit 1
fi
check_rows "$dst"
native pg_ctl -D "$data" -w -t 25 -m fast stop
echo 'PASS: PostgreSQL 17.12 custom dump restored into an empty, independently initialized cluster after source shutdown.'
echo 'PASS: schema, policies, publication membership, grants and synthetic owner/partner/outsider results match.'
