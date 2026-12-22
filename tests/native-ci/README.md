# Disposable native PostgreSQL restore

This workflow runs only on a standard GitHub-hosted Ubuntu runner in a **public** repository. It has read-only repository permissions, no secrets, no cloud project or bot connection and no stored CI artifacts/caches. It starts an unlinked local Supabase CLI PostgreSQL 17 container with Docker. It does **not** copy or use the application's Supabase configuration.

**Scope:** two separate native databases on one disposable server, an archive produced by `pg_dump -Fc`, and a fresh `template0` recovery target. No connections to the source are possible during `pg_restore`. The test restores the complete **fixture database** (including its application schema, ACLs, RLS policies and rows), compares native normalized schema dumps, and checks visibility as both fixture members and as a separate user. Identity lookup is simulated with a tiny local `auth.uid()`; neither real Auth tokens nor Realtime transport nor live Telegram or hosted backup/PITR are tested here. A publication-membership check is not a Realtime delivery test.

Only the original unmodified root bootstrap and the nine reviewed migrations listed in `baseline.txt` are used. A changed migration list intentionally stops the exercise until the manifest/expectations are reviewed. Application files and private candidate migrations are not deployed. The output shows phase and pass/fail, never a connection string or an archive. All rows are synthetic, and the archive dies with the runner.

**When it runs:** manual dispatch, or pull requests touching the harness/workflow/SQL paths. No schedule; unrelated changes and direct pushes do not launch the job. Inspect the “Native database restore (synthetic)” check on the pull request. After the workflow is on the default branch, a one-off run can also be requested:

```sh
gh workflow run native-db-restore.yml --repo Tomik312/our-wishlist --ref main
gh run list --repo Tomik312/our-wishlist --workflow native-db-restore.yml --limit 3
gh run view RUN_ID --repo Tomik312/our-wishlist
```

A syntax check is not a successful cold restore. Treat this check as green **only** after this job exits successfully on the pinned runner/CLI combination. See [Supabase CLI in CI](https://supabase.com/docs/guides/deployment/ci/testing) and [GitHub runner billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions). Standard public runners are currently free; the job refuses non-public repositories.
