# Database backups

A dump of the production database and an archive of the photo bucket, taken once a day, written to the
site's own private S3 bucket under `backups/`, and, while this repository is private, copied again
onto a GitHub release. `deploy/backup-db.sh` does the work. `.github/workflows/backup.yml` starts it
over SSM, the same way a deploy is started: no SSH, no new port.

## What runs today

The script is the one at `a34fe89`, restored byte for byte by `77e427c`. It has three modes:

| Mode | What it does |
| --- | --- |
| `backup` | `pg_dump` in custom format, refuse a dump that is empty or implausibly small, tar the photo objects, upload both, delete the local copies, keep the newest 14 releases |
| `restore-test` | take a fresh dump, restore it into a throwaway database, compare the row count of every table against the live one, then drop both |
| `restore-newest` | download the newest uploaded dump and restore that, which is what proves the artefact is a backup and not just a file |

It runs nightly at 02:17 UTC (04:17 Cairo), and once more whenever the backup itself changes.

**Where the copies live.** The dump and the photo archive go to the bucket the site already uploads
photographs to, under `backups/`, encrypted by the bucket with S3's default encryption rather than a
key the host would have to manage. A second copy is written as an asset on a private GitHub
release while the repository is private. While it is public no release is made, and the S3 copy is
the only off-site
copy. Both files are written to a 0700 directory as 0600 files on the host before they leave it.

**What protects them.** The bucket's own policy. It answers anonymous reads with `403`, which is the
property to check whenever anything about it changes:

```bash
curl -s -o /dev/null -w '%{http_code}\n' 'https://<bucket-host>/<a real object key>'   # 403
```

**What that does not protect.** A compromised host can read the dumps back and can delete them: the
encryption is at rest, and the credentials that write them can also read and delete. The host is the
thing that holds the plaintext database, so this is not a new exposure, but it is the threat the
deferred design below exists to answer, and today's path does not answer it.

## The deferred design

A better backup was designed and merged on 25 December, then set aside until after launch because the
host was not ready for it. It lives in history at `8138d8c`:

```bash
git show 8138d8c:deploy/backup-db.sh
git show 8138d8c:.github/workflows/backup.yml
```

It assumes the server is the thing that gets compromised, and it makes three changes to that end:

- **The dump leaves the server encrypted to a key the server does not hold.** An age public key in
  `BACKUP_AGE_RECIPIENT`. The private half lives offline with the two people who run the site. The
  server can write a backup and cannot read one back. Lose the key and every backup on both
  destinations is unreadable. There is no escrow and no recovery path.
- **Two destinations, neither of them the photo bucket.** Both credentials are `s3:PutObject` and
  nothing else, so a stolen host credential cannot read the backups or erase them. The script proves
  the delete half on every run by deleting a key that does not exist: `204` means the credential may
  delete and fails the run, `403` means it may not.
- **A 30-day Object Lock on the second destination**, in `COMPLIANCE` mode, so the copy that survives
  a mistake by the first one cannot be deleted early, not even by support. A bucket without Object
  Lock rejects the upload rather than quietly storing something deletable.

Plus `deploy/restore-drill.sh`, which runs where the key is: it finds the newest backup, decrypts it,
restores it into a local PostgreSQL and compares every table against an encrypted row-count manifest.

**What it needs before it can come back**, from `739dc31`: the `age` binary on the host, the age
public key in the deployment's `.env`, and two destinations with credentials of their own. Until
those exist the scheduled backup is the one described above.

## Restoring from today's backup

`MODE=restore-newest bash deploy/backup-db.sh` on the host, or download the newest `db-backup-*`
release asset and restore it by hand:

```bash
pg_restore --clean --if-exists --no-owner -d azbakeya azbakeya-<stamp>.dump
```

`MODE=restore-test` is the cheaper check: it proves the dump restores and every table's row count
matches, without touching the live database.

## Where it lives

| Piece | File |
| --- | --- |
| The script and its three modes | `deploy/backup-db.sh` |
| The schedule, and the run after any change to the backup | `.github/workflows/backup.yml` |
| The deferred design | `8138d8c` in this repository's history |
