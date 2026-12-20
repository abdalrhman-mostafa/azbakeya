variable "aws_region" {
  description = "AWS region to build in. me-south-1 (Bahrain) is the closest region to Cairo; eu-south-1 (Milan) and eu-central-1 (Frankfurt) are the next best."
  type        = string
  default     = "me-south-1"
}

variable "project" {
  description = "Name used for tags and for the key pair."
  type        = string
  default     = "azbakeya"
}

variable "site_domain" {
  description = "The apex domain this host will serve. Used for the Caddyfile and printed in the DNS rows."
  type        = string
  default     = "azbakeya.com"
}

variable "instance_type" {
  description = "EC2 instance type. t3.micro is the smallest free-tier-eligible type, but Postgres + API + Next + Caddy on 1 GB of RAM is tight; t3.small (2 GB) is the realistic choice and the README explains why."
  type        = string
  default     = "t3.micro"

  validation {
    condition     = can(regex("^(t3|t8i|c7i-flex|m7i-flex)\\.", var.instance_type))
    error_message = "Use an x86_64 free-tier-eligible family (t3, t8i, c7i-flex, m7i-flex), for example t3.micro or t3.small. The ARM families (t4g, t9g) are cheaper but need an arm64 AMI; see the README."
  }
}

variable "ssh_allowed_cidr" {
  description = "Your public address in CIDR form, the only source allowed to reach port 22. Find yours with `curl -s https://ifconfig.me` and append /32. Required: there is deliberately no default."
  type        = string

  validation {
    condition     = can(cidrhost(var.ssh_allowed_cidr, 0)) && var.ssh_allowed_cidr != "0.0.0.0/0"
    error_message = "Set ssh_allowed_cidr to your own address, for example 197.51.12.34/32. Leaving SSH open to 0.0.0.0/0 is refused on purpose."
  }
}

variable "key_name" {
  description = "Name of the EC2 key pair created in your account."
  type        = string
  default     = "azbakeya"
}

variable "private_key_path" {
  description = "Where the generated private key is written, relative to this folder. It is gitignored."
  type        = string
  default     = "azbakeya.pem"
}

variable "root_volume_gb" {
  description = "Root EBS volume size in GB. 30 GB is the free-tier ceiling."
  type        = number
  default     = 30

  validation {
    condition     = var.root_volume_gb >= 8
    error_message = "The root volume has to be at least 8 GB."
  }
}

variable "swap_size_mb" {
  description = "Swap file to create, in MB. 2048 makes t3.micro usable for the Next build; set 0 to skip it entirely."
  type        = number
  default     = 2048

  validation {
    condition     = var.swap_size_mb >= 0 && var.swap_size_mb <= 8192
    error_message = "swap_size_mb must be between 0 and 8192."
  }
}
