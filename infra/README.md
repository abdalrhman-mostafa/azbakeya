# infra: the host, in Terraform

One Ubuntu host on AWS that can serve `azbakeya.com` over HTTPS, built by you with your own
credentials. This folder builds the machine and nothing else: no DNS change, no application, no
secrets. `DEPLOY.md` in the repository root is the step after this one, and it still is the runbook.

If you would rather not use Terraform, `DEPLOY.md` step 1 is the same thing done by hand on any VPS.
Both end at the same place: a host with Docker, a firewall, and DNS pointing at it.

---

## What it creates

| Resource | Why |
| --- | --- |
| Security group | 22 from one address (yours), 80 and 443 from everywhere, all outbound |
| EC2 instance | Ubuntu 24.04 LTS, `t3.small` by default, gp3 root volume, IMDSv2 only |
| Elastic IP + association | A stable public address, so the DNS rows stay right across a stop/start |
| Key pair + local `.pem` | Generated here, private half written to `azbakeya.pem` (gitignored) |

It uses the account's **default VPC and one of its default subnets**. No VPC, subnet, NAT or route
table is created. A default VPC already has an internet gateway and a public subnet, which is all one
host needs.

`user_data.sh` runs once on first boot and installs Docker with the compose plugin, Caddy, git, a
2 GB swap file, and a firewall (ufw: 22, 80, 443). It does not clone the repository, write any
secret, or install the application.

## What it does not do

- **DNS.** The two A records are yours to create (below). Nothing here can touch the domain, which is
  also why MX, SPF and DKIM for Zoho cannot be broken by this code.
- **The application.** `.env`, the deploy key, `git clone`, `docker compose -f compose.prod.yml up`
  are all `DEPLOY.md`, run by you over SSH.
- **Backups, monitoring, a second host.** See `DEPLOY.md` section 10 and 12.

---

## Before you start

1. **Terraform 1.5 or newer.** `terraform version`. Install from
   https://developer.hashicorp.com/terraform/install if it is missing.
2. **AWS credentials for your own account**, in one of the two standard ways:

   ```bash
   aws configure            # access key, secret, region, output
   # or
   export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=... AWS_REGION=me-south-1
   ```

   The identity needs permission to create a security group, an instance, an EIP and a key pair.
   An IAM user with `AmazonEC2FullAccess` is enough. Nothing else in the account is touched.
3. **Your current public address.** SSH is opened to exactly one address:

   ```bash
   curl -s https://ifconfig.me
   ```

   If your connection uses a dynamic address, the rule goes stale when your ISP rotates it. Fix it
   with `ssh_allowed_cidr` and `terraform apply` again. The symptom is `Connection timed out`.

## Run it

```bash
cd infra
cp terraform.tfvars.example terraform.tfvars
# edit terraform.tfvars: set ssh_allowed_cidr to your address + /32
terraform init
terraform plan      # read it: one sg, one instance, one eip, one association, one key pair
terraform apply
```

`apply` takes about a minute. It prints `elastic_ip`, `ssh_command`, `dns_records_to_create` and
`next_steps`. Then:

```bash
chmod 600 azbakeya.pem
ssh -i azbakeya.pem ubuntu@<elastic_ip>
cloud-init status --wait        # the bootstrap is still running until this returns "done"
docker --version && docker compose version && caddy version
free -h                         # the swap file shows up here
sudo ufw status
```

On Windows the `.pem` is written by Terraform and used from PowerShell. `chmod` does not exist there,
and `ssh -i .\azbakeya.pem ubuntu@<ip>` works as is. If OpenSSH complains about permissions, move the
key out of any synced folder.

## DNS: two rows, and nothing else

At Namecheap, **Domain → Advanced DNS**, add exactly:

| Type | Host | Value | TTL |
| --- | --- | --- | --- |
| A | `@` | your elastic IP | Automatic |
| A | `www` | your elastic IP | Automatic |

Remove Namecheap's parking/redirect rows for `@` and `www` if they are there. Leave every **MX**,
**TXT** (SPF, DKIM, DMARC) and any `mail`/`smtp` record untouched. Those are Zoho's, and they are what
makes `info@azbakeya.com` work.

Wait until it resolves before expecting a certificate:

```bash
dig +short azbakeya.com
```

Caddy asks Let's Encrypt for the certificate on the first HTTPS request, and Let's Encrypt has to
reach the host on port 80 to validate. If DNS still points at parking, the certificate fails and Caddy
retries with backoff (about a minute, then longer).

## The instance size, plainly

`t3.small` is the default, and it is what the live host runs. `t3.micro` is the smallest
free-tier-eligible type and it is **tight**: Postgres, the API, the worker, Next and Caddy on 1 GB.
The memory-hungry step is the Next build, which runs on the host during `docker compose up --build`,
and on 1 GB it is likely to be killed before it finishes. `DEPLOY.md` asks for 2 vCPU / 4 GB for that
reason.

So pick one of these before you launch, not after:

| Choice | What you get |
| --- | --- |
| `t3.small` (2 GB, the default, and what is deployed) | The realistic minimum. Comfortable with the swap file as headroom. |
| `instance_type = "t3.micro"` (1 GB) | Works, slowly. The build leans on swap. Expect minutes, not seconds. |
| `instance_type = "t3.medium"` (4 GB) | What `DEPLOY.md` describes as comfortable, with no swap pressure. |

The ARM types (`t4g.micro`, `t4g.small`) are about 20% cheaper for the same memory, but the AMI here is
x86_64. They need an arm64 image, which this folder does not build.

## What it costs

On-demand list prices in **me-south-1 (Bahrain)**, December 2026, for a host left running:

| Line | Monthly |
| --- | --- |
| `t3.micro` compute (730 h × $0.0125) | ~$9.13 |
| Public IPv4 address, in use (730 h × $0.005) | ~$3.65 |
| 30 GB gp3 root volume ($0.0968/GB-month) | ~$2.90 |
| **Total, `t3.micro`** | **~$15.7** |
| `t3.small` instead | ~$24.9 |
| `t3.medium` instead | ~$43.2 |

The public IPv4 charge applies whether the address is attached or not, so an Elastic IP left behind
after `terraform destroy` keeps costing $0.005/hour until it is released. `destroy` releases it.

**On the AWS Free plan.** A new account gets $100 in credits plus up to $100 more from console
activities, and the Free plan lasts 6 months or until the credits run out, whichever comes first. You
are not charged on it, and the account closes when it ends (data kept 90 days). Against that:

- `t3.micro` for 6 months is about **$94**, which fits inside the first $100.
- `t3.small` for 6 months is about **$150**, which needs some of the extra credits.
- `t3.medium` for 6 months is about **$260**, more than both credit pools together.

So the free plan covers one small host for its whole life, and nothing larger. After the 6 months,
the account has to be upgraded to Paid to keep the site up. Budget ~$16/month for `t3.micro` and
~$25/month for `t3.small` from then on. Outbound traffic beyond the free allowance is billed per GB.
This site will not come close in normal use.

## Caddy: which one holds 80 and 443

There are two Caddys in the picture, and only one of them can hold the ports.

- **The application's Caddy**, a container in `compose.prod.yml`. It is the documented path: it
  terminates TLS for the domain, sends `/api/*` and `/health*` straight to the API container and
  everything else to Next, and the API trusts exactly its fixed compose address for `X-Forwarded-For`.
  That is what makes the rate limiter see real client addresses.
- **This host's Caddy**, installed by `user_data.sh` with a config at `/etc/caddy/Caddyfile`
  (rendered from `Caddyfile` in this folder) that reverse-proxies `azbakeya.com` and `www` to
  `127.0.0.1:3000`. It is installed **stopped and disabled**: the package's service would otherwise
  take port 80 and the compose stack's Caddy would fail to start.

So the default deployment is: leave the host Caddy off and let the compose stack serve the site. Do
not enable both. If you ever want the host Caddy instead, you would publish `3000` from the frontend
container, drop the `caddy` service from `compose.prod.yml` (or stop it), and
`sudo systemctl enable --now caddy`. That path gives up the direct `/api/*` split and the fixed-proxy
address the API relies on, which is why it is not the recommended one.

`www`: the compose Caddyfile at the repository root has its `www` block written but commented out. To
serve `https://www.azbakeya.com` on the compose path, uncomment that block and redeploy, otherwise the
`www` A record points at a host that will not answer for that name.

## After the host exists

Continue with `DEPLOY.md` from **step 3** (email, R2, the `.env` file, the deploy key, `git clone`,
first boot, checks). Steps 1 and 2, the server and DNS, are what this folder just did.

## Destroying it

```bash
cd infra
terraform destroy
```

That deletes the instance, the volume, the security group, the key pair and releases the Elastic IP.
Anything you deployed on the host goes with it, including the database volume, so take a dump first
(`DEPLOY.md` section 10). The `.pem` and the state file stay on disk. Delete both when you are done
with them.

## The state file is a secret

`terraform.tfstate` holds the private key generated for the host, not just resource IDs. It is
gitignored, and it should stay that way. Do not paste it anywhere, and if you move to remote state
later, use an encrypted backend with locking.

## If something goes wrong

| Symptom | Cause |
| --- | --- |
| `InvalidParameterValue: The requested instance type is not supported` | The type is not offered in that region. Try `t3.micro`, or another region. |
| `ssh: connect to host ... port 22: Connection timed out` | `ssh_allowed_cidr` no longer matches your address. Update it and `terraform apply`. |
| `ssh: ... Permission denied (publickey)` | Wrong user (`ubuntu`, not `root`) or the wrong `.pem`. |
| HTTPS fails, `caddy` logs say it cannot solve the challenge | DNS does not point here yet, or port 80 is closed. Check `dig +short azbakeya.com` and the security group. |
| `docker compose up` is killed during the Next build | Out of memory on `t3.micro`. Use `t3.small`, or confirm the swap file exists (`free -h`). |
| Port 3000 is reachable from the internet even though ufw says no | Docker publishes ports in its own chains, ahead of ufw. The security group is the real boundary; do not rely on ufw for published container ports. |
