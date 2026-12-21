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

## 4. Manual rollback

Connect to EC2 and run:

```bash
cd /srv/azbakeya
bash deploy/rollback.sh
```

Rollback uses locally saved previous image references. It does not rebuild images, pull new images, or intentionally modify the database.

Database migrations are forward-only. Restoring old application images does not reverse a migration.

## 5. Operational rules

- Only pushes to `main` publish and deploy.
- Pull requests run CI but do not deploy.
- Only one production deployment runs at a time.
- Do not run `docker compose down -v` on production.
- Do not delete `.env`, `.images.env`, or `.previous-images.env`.
- Do not open SSH to GitHub-hosted runners; deployment uses SSM.
- Rotate the IAM user's access key if it is exposed or no longer needed.
- Keep the IAM policy restricted to the Azbakeya EC2 instance and `AWS-RunShellScript`.