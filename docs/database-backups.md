# Database backups

A dump of the production database and an archive of the photo bucket, taken once a day, **encrypted
on the server to a public key**, and written to two S3-compatible destinations with credentials that
can only put an object. `deploy/backup-db.sh` does the work; `.github/workflows/backup.yml` starts it
over SSM, the same way a deploy is started (no SSH, no new port).

The design assumes the server is the thing that gets compromised. A dump is every user's email,
phone number, address and password hash, so the host that holds it is not allowed to be able to read
it back or delete the copies of it.

## The key

**Lose the private key and every backup on both destinations is unreadable. Permanently. There is no
escrow and no recovery path.** Two people hold it, in two places, and that is the whole plan.

```bash
# Once, on a machine that is not the server. The public half goes into the deployment's .env.
age-keygen -o ~/.azbakeya/backup.key          # prints: Public key: age1...
```

- `BACKUP_AGE_RECIPIENT=age1...` in `/srv/azbakeya/.env` is the public key. The server encrypts with
  it and cannot decrypt anything.
- The private key file never goes on the server, never into `.env`, never into this repository, and
  never into a message. It belongs in the password manager of each of the two people who hold it,
  plus one offline copy each.
- Rotating the key means: generate a new pair, put the new public key in `.env`, and keep the old
  private key until every backup encrypted to it has expired. Backups encrypted to the old key do
  not become readable with the new one.

## What runs, and when

| Mode | What it does | When |
| --- | --- | --- |
| `backup` | `pg_dump` as plain SQL, gzip and age-encrypt it, encrypt a row-count manifest and a tar of every photo object, upload all three to both destinations, keep the newest 10 encrypted copies on the host | Nightly at 02:17 UTC (04:17 Cairo) |
| `restore-test` | dumps, restores into a throwaway database, compares every table's row count against live, drops it | On a push that changes the script, and by hand when you want |
| `destination-test` | writes one tiny object to each destination, with a one-day object lock on the second, and prints the admin checks | Once, when a bucket or a credential is created or changed |

The object names carry a UTC timestamp, `azbakeya-2026-12-25T0300Z.sql.gz.age`, and every upload
sends `If-None-Match: *`, so a second run in the same minute cannot replace the first one's object
even with a credential that could write it.

## The two destinations

Each is described entirely by its own variables in `.env`, so the second can be a different provider
from the first:

```bash
BACKUP_S3_ENDPOINT=  BACKUP_S3_REGION=  BACKUP_S3_BUCKET=
BACKUP_S3_ACCESS_KEY=  BACKUP_S3_SECRET_KEY=
BACKUP2_S3_ENDPOINT= BACKUP2_S3_REGION= BACKUP2_S3_BUCKET=
BACKUP2_S3_ACCESS_KEY= BACKUP2_S3_SECRET_KEY=
BACKUP2_OBJECT_LOCK_MODE=COMPLIANCE     # or GOVERNANCE
BACKUP2_OBJECT_LOCK_DAYS=30
```

**Neither destination may be the photo bucket.** That bucket answers anonymous reads (a cover can be
fetched straight from it without credentials), and the dumps used to land under `backups/` inside
it. Whether the policy that makes a cover readable also covers `backups/` has not been established,
so the script refuses to write a dump into a destination whose bucket and endpoint match
`STORAGE_BUCKET` / `STORAGE_ENDPOINT`, and says so by name. A prefix is not a permission boundary;
renaming one would only hide the problem. The dumps get their own bucket, with public access
blocked.

Both credentials must be **PutObject and nothing else**. That is what makes a stolen host key a
nuisance rather than a disaster: it cannot erase the backups that exist, and it cannot read them.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject"],
      "Resource": "arn:aws:s3:::azbakeya-backups/*"
    }
  ]
}
```

No `s3:DeleteObject`, no `s3:GetObject`, no `s3:ListBucket`. The script checks the delete half of
this on every run: it deletes a key that does not exist, which S3 answers `204` for when the
credential may delete and `403` when it may not. A `204` fails the run at the end with the policy
named, because that is the one mistake that is silent until the day it matters.

**Nothing on the server deletes a backup.** Retention belongs to the destination, not to the machine
being protected: a write-only token could not prune even if the script asked it to. The only
deletion in this system is the server's own local copies, pruned to the newest ten.

## Object Lock on the second destination

The second destination is the copy that survives a mistake by the first one, so it is the one that
holds its objects against deletion:

1. **At bucket creation**, and only then: versioning and Object Lock. Neither can be turned on for a
   bucket that already exists. `aws s3api create-bucket --bucket <name> --object-lock-enabled-for-bucket`
   (plus the region flags your provider wants), and versioning on.
2. **Retention 30 days, not years.** In `COMPLIANCE` mode nobody can delete an object early, not
   even support, and the storage is billed until the retention ends. Thirty days is enough to
   survive a bad afternoon and short enough that a mistake costs one month of storage, not five
   years. `GOVERNANCE` mode can be lifted early by an identity with `s3:BypassGovernanceRetention`;
   choose it if being unable to delete anything for a month is worse than the protection.
3. **Try it on one small file first.** `MODE=destination-test` writes a 43-byte object with a
   one-day lock and prints the key. Then, with an admin credential:

   ```bash
   aws s3api get-bucket-versioning --bucket <bucket>            # Status: Enabled
   aws s3api get-object-lock-configuration --bucket <bucket>    # ObjectLockEnabled: Enabled
   aws s3api delete-object --bucket <bucket> --key <the key destination-test printed>
   # must be refused while the lock holds
   ```

   The delete has to be tried with an admin key: the backup credential is refused for the wrong
   reason (no permission), which would tell you nothing about the lock.

A bucket without Object Lock rejects the upload outright, and the backup fails with the bucket's
`InvalidRequest: Bucket is missing ObjectLockConfiguration`. That is deliberate: a second copy that
can be deleted is not the copy that survives a compromised server.

## The monthly restore drill

Run from the machine that holds the private key, never from the server. It is the only thing that
proves the key, the encryption and the restore together.

```bash
export AGE_IDENTITY=$HOME/.azbakeya/backup.key
export DRILL_S3_ENDPOINT=https://s3.eu-north-1.amazonaws.com
export DRILL_S3_REGION=eu-north-1
export DRILL_S3_BUCKET=azbakeya-backups
export DRILL_S3_ACCESS_KEY=...        # a credential that can read, on this machine only
export DRILL_S3_SECRET_KEY=...
export DRILL_PSQL="psql -h localhost -U postgres"
export DRILL_EXPECT_RECIPIENT=age1... # optional: fails if you are holding the wrong key

./deploy/restore-drill.sh
```

It finds the newest `*.sql.gz.age`, decrypts it with the key in hand, restores it into a scratch
database on the local server, and compares every table against the manifest the backup wrote. It
prints `THE BACKUP RESTORES` or the tables that came back short, then drops the scratch database.
`--key <object>` drills a specific backup; `--keep` leaves the restored database behind.

Put it in the calendar for the first of the month. It takes a few minutes and it is the difference
between having backups and believing you have backups.

## Restoring for real

A restore is a decision, not a routine step: it replaces live data with a snapshot.

```bash
# 1. On the machine with the private key, fetch and decrypt the dump you want.
age --decrypt --identity ~/.azbakeya/backup.key azbakeya-2026-12-25T0300Z.sql.gz.age | gunzip > restore.sql

# 2. Stop the two writers so nothing changes mid-restore.
ssh ubuntu@<host> 'cd /srv/azbakeya && docker compose -f compose.prod.yml stop api worker'

# 3. Restore over the live database. The dump carries --clean --if-exists, so this replaces the
#    objects in it rather than merging with them.
docker compose -f compose.prod.yml exec -T postgres psql -U azbakeya -d azbakeya -v ON_ERROR_STOP=1 < restore.sql

# 4. Start them again and check the site answers.
docker compose -f compose.prod.yml start api worker
curl -fsS https://azbakeya.com/health
```

After a real restore, run the drill again: it proves the database that is now live is the one the
backup describes.

## Retention

- **On the host:** the newest `LOCAL_RETENTION` (default 10) encrypted dumps, manifests and photo
  archives, in `~/.azbakeya-backups`, directory `0700`, files `0600`.
- **At the destinations:** whatever the object lock holds, plus whatever an administrator chooses to
  delete after that. Nothing in this repository deletes a backup.

## What is not covered

- **`.env` and `compose.prod.yml` on the host** are in neither the dump nor the archive. The age
  private key especially: it is not in the backup, by design.
- **Point-in-time recovery.** This is a daily snapshot, so the worst case is losing the day since
  the last dump.
- **A photo bucket past the size limit.** Past 512 MB the run warns and skips the photo archive until
  it is replaced by an incremental sync.
- **The `age` binary.** It has to be installed on the server; the backup refuses to run without it
  rather than uploading anything unencrypted.
