# Provider and Terraform versions.
#
# Nothing here is pinned to a floating "latest": the AWS provider is held to 5.x so a future 6.0
# cannot change behaviour under you, and the lock file (.terraform.lock.hcl) records the exact
# build that was validated, so `terraform init` reproduces it.

terraform {
  required_version = ">= 1.5.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.60"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.0"
    }
    local = {
      source  = "hashicorp/local"
      version = "~> 2.5"
    }
  }

  # State stays on this machine, in infra/terraform.tfstate, and .gitignore keeps it out of git.
  # It is not only infrastructure: it holds the private key generated below, so treat the file as a
  # secret. If you ever move to remote state, use an encrypted backend with locking.
  # backend "s3" {}
}
