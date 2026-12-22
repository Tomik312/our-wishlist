#!/usr/bin/env bash
# Intended only for a fresh standard GitHub-hosted Linux runner. No remote DB inputs.
set -Eeuo pipefail
export LC_ALL=C
umask 077
stage=preflight
trap 'printf "Failed at %s (line %s)\n" "$stage" "$LINENO" >&2' ERR
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]]
[[ ${RUNNER_OS:-} == Linux && -d ${RUNNER_TEMP:?} ]]
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
harness="$repo/tests/native-ci"
[[ $(supabase --version 2>/dev/null) == 2.75.0 ]]
unset SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_PROJECT_ID SUPABASE_URL PGHOST PGPORT PGDATABASE PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSWORD
unset DOCKER_HOST DOCKER_CONTEXT
[[ $(docker context show) == default ]]
[[ $(docker context inspect default --format '{{.Endpoints.docker.Host}}') == unix:///var/run/docker.sock ]]
project=owl-ci-local
db_container="supabase_db_$project"
network=owl-ci-local-fixture
src=owl_native_source
dst=owl_native_recovered
# Refuse to reuse or remove a preexisting project, network or volume, even an empty one.
[[ -z $(docker ps -aq --filter "label=com.supabase.cli.project=$project") ]]
[[ -z $(docker volume ls -q --filter "label=com.supabase.cli.project=$project") ]]
if docker container inspect "$db_container" >/dev/null 2>&1 ||
   docker volume inspect "$db_container" >/dev/null 2>&1 ||
   docker network inspect "$network" >/dev/null 2>&1; then
  echo 'Expected a fresh runner; refusing to reuse Docker state.' >&2; exit 1
fi
expected=$(cat "$harness/baseline.txt")
actual=$(find "$repo/supabase/migrations" -maxdepth 1 -type f -name '*.sql' -printf '%f\n' | sort)
if [[ "$expected" != "$actual" ]]; then
  echo 'Historical baseline changed; review and explicitly update this restore exercise.' >&2; exit 1
fi
work=$(mktemp -d "$RUNNER_TEMP/owl-native-ci.XXXXXXXX")
mkdir -m 700 "$work/supabase"
cp -- "$harness/config.toml" "$work/supabase/config.toml"
cd "$work"
# No service keys, project refs, remote URLs, repository config, functions or seed files.
stage=local-postgres-start
docker network create --internal --driver bridge --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$network" >/dev/null
cleanup() {
  set +e
  supabase stop --project-id "$project" --no-backup >/dev/null 2>&1
  docker network rm "$network" >/dev/null 2>&1
  # The entire temp directory belongs to this run (only static config and synthetic data).
  rm -r -- "$work"
}
trap cleanup EXIT
# Suppress CLI status/connection strings. Errors are reported by phase, never by dumping the environment.
supabase db start --network-id "$network" >"$work/cli-start.log" 2>&1
[[ $(docker inspect "$db_container" --format '{{index .Config.Labels "com.supabase.cli.project"}}') == "$project" ]]
native() {
  # All native clients run INSIDE this exact local DB container, over its own loopback.
  docker exec -i -e PGPASSWORD=postgres "$db_container" "$@"
}
as_sql() {
  local rolename="$1" database="$2"; shift 2
  native psql -X -qAt -v ON_ERROR_STOP=1 -w -h 127.0.0.1 -p 5432 -U "$rolename" -d "$database" "$@"
}
pg() { as_sql supabase_admin postgres "$@"; }
sql() { local db="$1"; shift; as_sql postgres "$db" "$@"; }
client() { local role="$1"; shift; native "$@" -w -h 127.0.0.1 -p 5432 -U "$role"; }
[[ $(pg -c "select current_setting('server_version_num')::integer / 10000") == 17 ]]
[[ $(native pg_dump --version) == *" 17."* && $(native pg_restore --version) == *" 17."* ]]
[[ $(pg -c "select count(*) from pg_database where datname in ('owl_native_source','owl_native_recovered')") == 0 ]]
stage=bootstrap-repository-sql
pg -c "CREATE DATABASE owl_native_source OWNER postgres TEMPLATE template0"
pg -c "CREATE DATABASE owl_native_recovered OWNER postgres TEMPLATE template0"
# Synthetic platform contract only. This is native *application* recovery, not GoTrue or PITR.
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
while IFS= read -r migration; do sql "$src" < "$repo/supabase/migrations/$migration"; done < "$harness/baseline.txt"
stage=synthetic-fixtures
sql "$src" < "$harness/fixtures.sql"
check_rows() {
  local db="$1" result
  result=$(sql "$db" < "$harness/verify.sql")
  [[ "$result" == $'catalog-ok\nowner-ok\npartner-ok\noutsider-ok' ]]
}
check_rows "$src"
stage=native-dump
dump_schema() {
  client supabase_admin pg_dump --schema-only --dbname="$1" | sed -E '/^\\(un)?restrict [^[:space:]]+$/d'
}
dump_schema "$src" > "$work/schema.before"
client supabase_admin pg_dump --format=custom --dbname="$src" > "$work/synthetic.dump"
[[ -s "$work/synthetic.dump" ]]
native pg_restore --list < "$work/synthetic.dump" > "$work/archive.list"
grep -q 'TABLE DATA public wishlist_items' "$work/archive.list"
grep -q 'POLICY public wishlist_items' "$work/archive.list"
stage=cold-restore
# No new connections allowed on the source while the target is opened and recovered.
pg -c "alter database owl_native_source allow_connections false"
[[ $(pg -c "select count(*) from pg_stat_activity where datname='owl_native_source'") == 0 ]]
[[ $(sql "$dst" -c "select to_regclass('public.wishlist_items') is null and to_regnamespace('auth') is null") == t ]]
client supabase_admin pg_restore --exit-on-error --single-transaction --dbname="$dst" < "$work/synthetic.dump"
stage=verify-recovered-schema-and-data
dump_schema "$dst" > "$work/schema.after"
cmp -s "$work/schema.before" "$work/schema.after"
check_rows "$dst"
echo 'PASS: PostgreSQL 17 native dump restored into an empty database with source connections disabled.'
echo 'PASS: schema, policies, publication membership, grants and synthetic owner/partner/outsider results match.'
