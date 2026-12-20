# One host that can serve azbakeya.com over HTTPS.
#
# What this builds: a security group, an Ubuntu 24.04 instance in your account's default VPC, and
# an Elastic IP attached to it. Nothing else. The application is not installed here; DEPLOY.md in the
# repository root is the step after this one.
#
# What it deliberately does not touch: DNS. The domain stays at the registrar and you create two A
# records by hand from the outputs, so MX, SPF and DKIM for Zoho are never in reach of this code.

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project   = var.project
      ManagedBy = "terraform"
    }
  }
}

locals {
  name = "${var.project}-app"
}

# The account's default VPC and one of its subnets. No VPC build-out: a default VPC already has an
# internet gateway, a public route table and a public subnet, which is all one host needs.
data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

# Ubuntu 24.04 LTS (Noble), Canonical's own image. Pinned by name filter rather than by AMI ID so it
# keeps resolving in whichever region var.aws_region names.
data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }

  filter {
    name   = "architecture"
    values = ["x86_64"]
  }
}

# The key pair. Generated locally so you never have to make one in the console: the private half is
# written to a gitignored .pem, the public half is registered with EC2.
resource "tls_private_key" "ssh" {
  algorithm = "RSA"
  rsa_bits  = 4096
}

resource "local_file" "private_key" {
  content         = tls_private_key.ssh.private_key_openssh
  filename        = "${path.module}/${var.private_key_path}"
  file_permission = "0600"
}

resource "aws_key_pair" "ssh" {
  key_name   = var.key_name
  public_key = tls_private_key.ssh.public_key_openssh

  tags = {
    Name = var.key_name
  }
}

resource "aws_security_group" "app" {
  name        = "${local.name}-sg"
  description = "SSH from one address, HTTP and HTTPS from everywhere"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description = "SSH, restricted to var.ssh_allowed_cidr"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = [var.ssh_allowed_cidr]
  }

  ingress {
    description = "HTTP: Let's Encrypt validation, and the www redirect"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTP/3 (QUIC), which Caddy enables by default"
    from_port   = 443
    to_port     = 443
    protocol    = "udp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description = "Everything out: package installs, image pulls, SMTP to Zoho, R2"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${local.name}-sg"
  }
}

resource "aws_instance" "app" {
  ami                    = data.aws_ami.ubuntu.id
  instance_type          = var.instance_type
  subnet_id              = sort(data.aws_subnets.default.ids)[0]
  vpc_security_group_ids = [aws_security_group.app.id]
  key_name               = aws_key_pair.ssh.key_name

  # The bootstrap script: Docker, the compose plugin, Caddy and git, a swap file, and the firewall.
  # No application code, no secrets, no repository clone. Replacing the script replaces the host.
  user_data = templatefile("${path.module}/user_data.sh", {
    swap_size_mb  = var.swap_size_mb
    caddyfile_b64 = base64encode(templatefile("${path.module}/Caddyfile", { domain = var.site_domain }))
  })
  user_data_replace_on_change = true

  root_block_device {
    volume_type           = "gp3"
    volume_size           = var.root_volume_gb
    encrypted             = true
    delete_on_termination = true
  }

  # IMDSv2 only. The API on this host has no business asking the instance metadata service for
  # credentials, and a token-only service is the setting that keeps a request from reaching it.
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  tags = {
    Name = local.name
  }
}

# A stable public address: the DNS rows you create point at it, and it survives a stop/start.
resource "aws_eip" "app" {
  domain = "vpc"

  tags = {
    Name = local.name
  }

  depends_on = [aws_instance.app]
}

resource "aws_eip_association" "app" {
  instance_id   = aws_instance.app.id
  allocation_id = aws_eip.app.id
}
