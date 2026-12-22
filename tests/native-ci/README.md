# Disposable native PostgreSQL restore

This check runs only on a standard public GitHub-hosted Ubuntu runner. It uses no secrets, Supabase CLI, project configuration, cloud database or Telegram service. A single immutable [official PostgreSQL image](https://github.com/docker-library/repo-info/blob/master/repos/postgres/remote/17.12-bookworm.md) supplies PostgreSQL 17.12 and matching native clients. The runner downloads the public image; the container itself has **no network interface except loopback**, no published ports, no host mounts, and starts PostgreSQL with TCP disabled. All test connections use a private Unix socket.

**Procedure:** initialize a source cluster with synthetic roles and an Auth identity stub. Apply the unmodified root bootstrap followed by the reviewed migrations listed in baseline.txt. Create a test room, an active wish and an explicitly archived wish using both participants' normal database roles; check isolation for a third identity. Verify the archive can restore the original UUID, timestamp, category, date, and zero price before and after the dump. Roll the test restoration back so the source archive survives for the cold-restore check. Produce a complete native fixture-database archive (schema, ACLs, RLS policies and rows). Shut down the source server. Initialize another cluster and an empty database from `template0`, recreate the cluster-level roles, and restore with `pg_restore --exit-on-error --single-transaction`. Compare normalized schema dumps and run the same visibility checks on the recovered database.

No files from production are backed up. This is a **logical restore, not disaster recovery for a hosted Supabase project**, not physical WAL/PITR, not GoTrue authentication and not a Realtime delivery test. Publication membership alone does not demonstrate event delivery. Docker/DB startup errors are visible in Actions; on failure the private synthetic server's final log lines are printed. Neither archives nor caches are uploaded.

**Trigger:** manually, or for pull requests changing the workflow, harness, bootstrap or migrations. No schedule or unrelated-push checks. Future schema changes deliberately require reviewing the baseline manifest. Check the “Native database restore (synthetic)” job on the pull request. After merge, to run it once on main:

```sh
gh workflow run native-db-restore.yml --repo Tomik312/our-wishlist --ref main
gh run list --repo Tomik312/our-wishlist --workflow native-db-restore.yml --limit 3
gh run view RUN_ID --repo Tomik312/our-wishlist
```

Only a successful job with both PASS messages is a completed restore. [Billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions): standard hosted runners for public repositories are free; this job excludes private repositories.
