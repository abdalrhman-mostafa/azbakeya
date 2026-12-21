# Database backups

A dump of the production database, taken once a day, stored off AWS as an asset on a **private
GitHub release** in this repository, with the newest 14 kept. `.github/workflows/backup.yml` reaches
the server the same way a deploy does (an SSM command, no SSH, no new port) and runs
`deploy/backup-db.sh` there.

The dump contains real user data. That is the whole reason for the rules below.

## What runs, and when

| Mode | What it does | When |
| --- | --- | --- |
| `backup` | `pg_dump` in custom format, sanity checks, upload as a release asset, delete the local copy, prune to the newest 14 | Nightly at 02:17 UTC (04:17 Cairo), once `BACKUP_ENABLED` is `true` |
| `restore-test` | takes a fresh dump, restores it into a throwaway database, compares the row count of every table against live, then drops both | By hand, after any change to the script or the database |
| `restore-newest` | downloads the newest uploaded dump and does the same comparison against it | By hand, to prove the artefact on GitHub is restorable |

`BACKUP_ENABLED` is a kill switch. The nightly run happens unless that repository variable
(**Settings → Secrets and variables → Actions → Variables**) is set to `false`. It was left off until
a restore had actually been proved, which the run history for the commit that added this workflow
shows.

To run one by hand: **Actions → Database backup → Run workflow**, choosing the mode. A change to
`deploy/backup-db.sh` or to the workflow also runs the whole path once, on the push that changes it.

## Where the dump lives at each step

1. **On the server**, for a few seconds: `~/.azbakeya-backups/azbakeya-<timestamp>.dump`, in a
   directory only the `ubuntu` user can read (`0700`), as a file only they can read (`0600`).
2. **On GitHub**, as the only asset of a release tagged `db-backup-<timestamp>`, inside this private
   repository. Only people who can already read the repository can see it.
3. **Deleted** from the server as soon as the upload succeeds, or as soon as a restore test has
   printed its comparison. Nothing is kept on the host, and nothing is ever committed.

The script asks the GitHub API whether the repository is private before it uploads anything. If the
repository is ever made public, backups stop with an error instead of publishing user data.

## One-time setup

Nothing, beyond the repository variable above. The workflow uses the secrets the deploy already
uses (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `DEPLOY_PATH`) and the run's own
`GITHUB_TOKEN`, which expires with the run.

## Restoring, for real

A restore is a decision, not a routine step: it replaces live data with a snapshot. The commands
below are the ones the restore test runs, without the throwaway database.

```bash
# 1. On the server, download the dump you want (the tag is listed under Releases).
ssh ubuntu@13.63.243.54
cd /srv/azbakeya
umask 077 && mkdir -p ~/.azbakeya-backups && chmod 700 ~/.azbakeya-backups

# 2. Stop the two writers so nothing changes mid-restore.
docker compose -f compose.prod.yml stop api worker

# 3. Take the dump into the postgres container and restore it over the live database.
#    (Substitute the asset's download URL from the release page.)
docker compose -f compose.prod.yml exec -T postgres \
  pg_restore -U postgres -d azbakeya --clean --if-exists --no-owner < dump.dump

# 4. Start them again and check the site answers.
docker compose -f compose.prod.yml start api worker
curl -fsS https://azbakeya.com/health
```

`--clean --if-exists` drops the objects in the dump before recreating them, which is what makes this
a restore rather than a merge. The database and role names come from the postgres container's own
environment; confirm them with
`docker compose -f compose.prod.yml exec -T postgres printenv POSTGRES_DB POSTGRES_USER`.

After a real restore, run **Actions → Database backup → Run workflow** with mode `restore-test`: it
takes a fresh dump of the restored database and proves it round-trips.

## Retention

The newest `14` releases tagged `db-backup-` are kept; older ones are deleted, tag and all, at the
end of every successful backup. Change the number in the workflow's `retention` input for a manual
run, or the `RETENTION` default in `deploy/backup-db.sh`.

## What is not covered

- **Uploaded photos** live in Cloudflare R2, not in Postgres. The dump holds their URLs, not their
  bytes. R2 needs its own backup story if those files matter as much as the rows.
- **`.env` and `compose.prod.yml` on the host** are not in the dump. They are in this repository's
  deployment notes, not in the backup.
- **Point-in-time recovery.** This is a daily snapshot, so the worst case is losing the day since the
  last dump. Continuous archiving would be a separate piece of work.
