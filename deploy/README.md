# Production deployment

A push to `main` runs CI, publishes three SHA-tagged Docker images to GHCR, and deploys them to EC2 through AWS Systems Manager (SSM).

```text
push to main
  └─ frontend · backend · docker · browser · production
       └─ publish: build and push three images to GHCR
            └─ deploy: AWS SSM sends a command to EC2
                 └─ EC2 fetches the commit and pulls the images
                      └─ health checks; rollback if deployment fails
```

All images are built on GitHub-hosted runners. EC2 only pulls and runs them.

## 1. GitHub repository secrets

Configure these under Settings → Secrets and variables → Actions:

| Secret | Purpose |
|---|---|
| `AWS_ACCESS_KEY_ID` | Access key for IAM user `azbakeya-github-deploy` |
| `AWS_SECRET_ACCESS_KEY` | Secret access key for that IAM user |
| `DEPLOY_PATH` | `/srv/azbakeya` |
| `GHCR_TOKEN` | Optional publishing token if `GITHUB_TOKEN` cannot write packages |

The IAM user must have the `Azbakeya-GitHub-SSM-Deploy` policy.

That policy must allow:
- `ssm:SendCommand` on the Azbakeya EC2 instance and `AWS-RunShellScript` document.
- `ssm:GetCommandInvocation` and `ssm:ListCommandInvocations`.
- `ssm:DescribeInstanceInformation` for the deployment preflight check.

The EC2 instance must have an instance role with `AmazonSSMManagedInstanceCore` and show as Online in Systems Manager.

The workflow uses AWS region `eu-north-1` and instance `i-02e762676660f5521`.

Never put the EC2 `.env`, database password, or GHCR pull token in GitHub deployment secrets.

## 2. EC2 one-time requirements

The EC2 host needs:
- SSM Agent running and registered.
- An instance role with `AmazonSSMManagedInstanceCore`.
- Git access to the repository through its SSH deploy key.
- Docker and Docker Compose installed.
- The `ubuntu` user able to run Docker.
- A GHCR login saved under the `ubuntu` user's Docker configuration.

For private GHCR packages, log in once as `ubuntu`:

```bash
echo '<read-only-token>' | docker login ghcr.io \
  -u abdalrhman-mostafa --password-stdin
```

Use a GitHub classic PAT with `read:packages` only, or make the packages public if that is acceptable.

## 3. Deployment behavior

The publish job creates:
- `ghcr.io/abdalrhman-mostafa/azbakeya-api:<commit-sha>`
- `ghcr.io/abdalrhman-mostafa/azbakeya-worker:<commit-sha>`
- `ghcr.io/abdalrhman-mostafa/azbakeya-frontend:<commit-sha>`

The deploy job sends one SSM Run Command to EC2. The remote command:
1. Runs as `ubuntu`.
2. Fetches `main` from GitHub.
3. Checks out the exact commit being deployed.
4. Runs `deploy/deploy-remote.sh`.
5. Pulls the published images.
6. Recreates only changed services.
7. Waits for `/health` and `/health/ready`.
8. Restores previous image references if deployment fails and a previous release is available.

The `.env` file is never committed, transferred, or overwritten. `.images.env` and `.previous-images.env` are local deployment state and must remain on the server.

## 4. Before a deploy: the database check

`deploy/preflight.sh` proves that the migrations a build carries do not take data away, before that
build serves anything, and confirms afterwards that the deploy landed and lost nothing.

```bash
cd /srv/azbakeya
API_IMAGE=ghcr.io/abdalrhman-mostafa/azbakeya-api:<commit-sha> DEPLOY_SHA=<commit-sha> \
  bash deploy/preflight.sh
```

It dumps the live database, restores that dump into a scratch database on the same server, runs the
migrations **with the api image itself** (`--migrate`, the same entry point `Database__AutoMigrate`
uses on boot), and compares every table's row count and columns before and after. A table that lost
rows, or a column or table that disappeared, fails the run with `verdict DO NOT DEPLOY`. A deletion
that is intended is not a silent pass: it has to be named in `PREFLIGHT_ACCEPT_ROW_LOSS` (or
`PREFLIGHT_ACCEPT_SCHEMA_LOSS`), and the summary still prints it.

After the deploy, the same file checks the other end:

```bash
MODE=post-deploy DEPLOY_SHA=<commit-sha> bash deploy/preflight.sh
```

It compares the live database against the counts preflight recorded, and reads `/health` for the
commit that is actually serving. A table that gained rows is the site being used and passes; only a
loss fails.

| Variable | Meaning |
|---|---|
| `API_IMAGE` | the api image of the build being deployed; pulled if it is not on the host |
| `DEPLOY_SHA` | the commit being deployed; names the baseline post-deploy compares against |
| `PREFLIGHT_ACCEPT_ROW_LOSS` | comma-separated tables whose row loss is intended |
| `PREFLIGHT_ACCEPT_SCHEMA_LOSS` | comma-separated `table` or `table.column` removals that are intended |
| `DUMP_RETENTION` | dumps kept in `~/.azbakeya-preflight` (default 10) |
| `HEALTH_URL` | what post-deploy reads (default `http://127.0.0.1/health`) |

The scratch database is dropped by a trap on every exit path, so a run that dies does not leave a
copy of the database on the disk. It reads the live database and never writes to it, never runs
`docker compose down`, and never prunes a volume.

It is not wired into `deploy-remote.sh` yet: today it is a step a person or a workflow runs.

## 5. Manual rollback

Connect to EC2 and run:

```bash
cd /srv/azbakeya
bash deploy/rollback.sh
```

Rollback uses locally saved previous image references. It does not rebuild images, pull new images, or intentionally modify the database.

Database migrations are forward-only. Restoring old application images does not reverse a migration.

## 6. Operational rules

- Only pushes to `main` publish and deploy.
- Pull requests run CI but do not deploy.
- Only one production deployment runs at a time.
- Do not run `docker compose down -v` on production.
- Do not delete `.env`, `.images.env`, or `.previous-images.env`.
- Do not open SSH to GitHub-hosted runners; deployment uses SSM.
- Rotate the IAM user's access key if it is exposed or no longer needed.
- Keep the IAM policy restricted to the Azbakeya EC2 instance and `AWS-RunShellScript`.