# Deploying on push

A push to `main` reaches the site without anyone touching the server. This folder is the operator's
side of that: the secrets to add once, the one login the server needs once, and how to put a release
back by hand.

```
push to main
  └─ frontend · backend · docker · browser · production        (the existing jobs, unchanged)
       └─ publish   builds the three images, pushes them to GHCR tagged with the commit
            └─ deploy   ssh to the host, pull, restart only what changed, wait for /health
                          └─ if it does not come up: put the previous images back
```

Nothing is built on the server. The box pulls images from the GitHub Container Registry and runs
them; the .NET publish and the Next build happen on the runner, which has the memory for them.

## 1. The secrets

Repository → Settings → Secrets and variables → Actions → **New repository secret**, five of them:

| Name | What it holds | Where it comes from |
| --- | --- | --- |
| `DEPLOY_HOST` | The Elastic IP, or the domain that resolves to it. Used for `ssh` and `scp`. | The EC2 console, or `dig +short azbakeya.com` |
| `DEPLOY_USER` | The login user on the box. `ubuntu` on an Ubuntu AMI. | The user you SSH in as |
| `DEPLOY_PATH` | The absolute path of the stack, the directory that holds `.env`. `/srv/azbakeya`. | Where you ran `docker compose` by hand |
| `DEPLOY_SSH_KEY` | A private key, whole: first line `-----BEGIN OPENSSH PRIVATE KEY-----` through the last. No passphrase: nothing in CI can type one. | Generated below |
| `DEPLOY_KNOWN_HOSTS` | Optional but worth it: the host's public key line, so the runner refuses to talk to anything that is not that host. | `ssh-keyscan -t ed25519 <the host>` |

A key of its own for this, not the one on your laptop: it can be revoked without locking you out,
and losing it costs one deploy key and not your server access.

```bash
ssh-keygen -t ed25519 -C "github-actions-deploy" -f ~/.ssh/azbakeya-ci -N ""
ssh-copy-id -i ~/.ssh/azbakeya-ci.pub ubuntu@<the host>     # appends it to ~/.ssh/authorized_keys
cat ~/.ssh/azbakeya-ci                                      # paste all of it into DEPLOY_SSH_KEY
```

**The registry needs no secret.** Pushing uses the run's own `GITHUB_TOKEN` with `packages: write`,
which the `publish` job asks for and nothing else does.

If the first `publish` run ends at `Build and push the API image` with `error from registry: denied`
after the layers have uploaded, that is the registry refusing to create the package. Two things fix
it, either one is enough:

- **Let workflows write.** Settings -> Actions -> General -> Workflow permissions -> **Read and write
  permissions**. The workflow already narrows every job back down (only `publish` asks for
  `packages: write`, and nothing asks for `contents: write`), so this changes the default, not what
  the jobs may do.
- **Or give the workflow a token that can push.** Add a repository secret `GHCR_TOKEN`: a classic
  personal access token with `write:packages`. When it exists the `publish` job uses it instead of
  the run's own token, and no repository setting changes.

The job also retries each push three times: the very first push of a brand-new package can be denied
once and then succeed unchanged, which is a known rough edge of GHCR rather than a misconfiguration.

## 2. The one-time step on the server: reading private images

The three images are private, so Docker on the host has to be logged in to `ghcr.io` once. Do it as
the user the deploy logs in as (`ubuntu`), without `sudo`, because that is the user whose Docker the
deploy uses:

```bash
echo '<token>' | docker login ghcr.io -u abdalrhman-mostafa --password-stdin
```

The token is a **classic personal access token with `read:packages` and nothing else** (Settings →
Developer settings → Personal access tokens → Tokens (classic)). A fine-grained token works too:
repository access to `azbakeya`, permission **Packages: Read**. Either way it can pull images and do
nothing else, and it lives only in `~/.docker/config.json` on the host.

The other way is to make the three packages public (GitHub → your profile → Packages → the package →
Settings → Change visibility), which removes the login. Do that only if you are happy for anyone to
download the built site and the compiled API: the images are the application. The packages do not
exist until the first `publish` run, so this choice comes after the first push either way.

## 3. The first push

The push that adds this workflow is itself the first run. In the Actions tab you should see, in
order: **Frontend**, **Backend on PostgreSQL 16**, **Docker image**, **Browser journeys**, **Production
stack**, then **Publish images**, then **Deploy to production**.

- **Publish images** ends with a summary listing the three references and their digests:
  `ghcr.io/abdalrhman-mostafa/azbakeya-api:<sha>`, `-worker:<sha>`, `-frontend:<sha>`.
- **Deploy to production** prints one line per service and finishes with
  `healthy: <sha> is serving`, then an informational line with the answer from
  `https://azbakeya.com/health`. The site is on the new commit at that point.
- **Missing secrets** stop it in a few seconds with `Missing repository secret(s): …`, before
  anything is sent to the host. The site keeps running.
- **Host not logged in to the registry** stops at the pull with `the pull failed`, exit 2, and the
  site keeps running. That is the one error that means "do step 2".
- Expect 15–20 minutes the first time (every image is cold) and roughly ten after that.

## 4. Putting a release back by hand

If a deploy wedges, or you want the previous release back without pushing anything:

```bash
ssh ubuntu@<the host> 'cd /srv/azbakeya && ./rollback.sh'
```

It reads the image set the last deploy recorded in `.previous-images.env`, recreates `api`, `worker`
and `frontend` from it without building or pulling, waits for `/health` and `/health/ready` through
Caddy, and swaps the two records so running it a second time takes you forward again. It prints the
image set it is going back to before it does anything.

It does not touch the database. Migrations are forward-only (DEPLOY.md, "Keeping it running"), so
the older code runs against the newer schema; that is safe for migrations that only add things, which
is how this project writes them. If the schema itself is the problem, restore a dump.

`./rollback.sh` is copied to the host by every deploy, so it exists after the first one. Before that,
DEPLOY.md step 7 is the hand-built equivalent.

## 5. What this does and does not do

- **Deploys only from `main`.** Both jobs require a push to `main`; a pull request runs the tests and
  nothing else. Neither job has `contents: write`, so nothing can push to the repository.
- **Only one deploy at a time.** A second push to main queues behind the first run instead of
  cancelling it: a run cancelled between the pull and the restart leaves a host nobody has looked at.
- **`.env` never leaves the host.** The deploy sends `compose.prod.yml`, `Caddyfile` and
  `rollback.sh` from the commit it is deploying, and nothing else. Settings and secrets stay in
  `/srv/azbakeya/.env`, which is never read, sent or overwritten.
- **The checkout on the host is no longer how the site is updated.** The three files above are
  replaced on every deploy, so a `git pull` there is now only for reading; running it changes nothing
  about what is deployed.
- **Migrations still run on boot**, in the API, exactly as they did when this was done by hand.
  Nothing runs `--migrate` a second time from the outside.
- **Caddy and Postgres are never restarted by a deploy.** They are not in the image set; changing
  their version means editing the pin in `compose.prod.yml`, which is a normal deploy.
- **The host keeps two releases, not all of them.** After a deploy comes up healthy, dangling layers
  and tags from older deploys are removed, and the set that is running plus the set before it stay:
  those two are everything a rollback can reach, and on a small disk that is the difference between
  months of deploys and a full volume.
