#!/bin/bash
# What a fresh host needs before any application lands on it: Docker with the compose plugin, Caddy,
# git, a swap file, and a firewall. Nothing else. No application code, no secrets, no repository
# clone: DEPLOY.md step 3 onwards is where the app goes, done by you over SSH.
#
# Rendered by Terraform and run by cloud-init as root on first boot. Its output is in
# /var/log/azbakeya-bootstrap.log and in `cloud-init status --long` / /var/log/cloud-init-output.log.

set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive

exec > >(tee -a /var/log/azbakeya-bootstrap.log) 2>&1
echo "bootstrap start: $(date -Is)"

# ---------------------------------------------------------------- base packages
apt-get update
apt-get install -y --no-install-recommends ca-certificates curl gnupg git ufw openssl

# ---------------------------------------------------------------- Docker Engine + compose plugin
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc

. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" \
  > /etc/apt/sources.list.d/docker.list

apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker

# So `docker compose` works over SSH without sudo.
usermod -aG docker ubuntu

# ---------------------------------------------------------------- Caddy
# The host copy of Caddy is installed and configured but left stopped. The application's own compose
# stack (compose.prod.yml) runs its own Caddy container on 80 and 443, and two proxies cannot hold
# the same ports. This one is here so the host can serve the site on its own if you choose that
# path; the README says how to switch. See /etc/caddy/Caddyfile.
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
  | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
  > /etc/apt/sources.list.d/caddy-stable.list
apt-get update
apt-get install -y caddy

# The package starts a service that would take port 80 with its default config. Stop it first, then
# write the real config, so the two never race on the ports the application stack needs.
systemctl disable --now caddy || true

echo '${caddyfile_b64}' | base64 -d > /etc/caddy/Caddyfile
chown root:root /etc/caddy/Caddyfile
chmod 644 /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

# ---------------------------------------------------------------- swap
# t3.micro has 1 GB of RAM and the Next build is the memory-hungry step. 2 GB of swap turns an
# out-of-memory kill into a slow build. Set swap_size_mb = 0 to skip this entirely.
SWAP_MB=${swap_size_mb}
if [ "$SWAP_MB" -gt 0 ]; then
  if ! swapon --show | grep -q '/swapfile'; then
    fallocate -l "$SWAP_MB"M /swapfile
    chmod 600 /swapfile
    mkswap /swapfile
    swapon /swapfile
    echo '/swapfile none swap sw 0 0' >> /etc/fstab
    echo 'vm.swappiness=10' > /etc/sysctl.d/60-azbakeya-swap.conf
    sysctl -p /etc/sysctl.d/60-azbakeya-swap.conf
  fi
fi

# ---------------------------------------------------------------- firewall
# The security group is the real boundary. This is the second lock, and the one that keeps a mistake
# in the group from being the only thing between the internet and a port.
ufw --force reset
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable
ufw status verbose

echo "bootstrap done: $(date -Is)"
