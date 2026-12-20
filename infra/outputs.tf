output "elastic_ip" {
  description = "The address your two A records point at."
  value       = aws_eip.app.public_ip
}

output "instance_id" {
  description = "The EC2 instance ID, for the console or for stopping the host."
  value       = aws_instance.app.id
}

output "region" {
  description = "The region the host was built in."
  value       = var.aws_region
}

output "ssh_command" {
  description = "How to get onto the host once it has booted (about a minute after apply)."
  value       = "ssh -i ${abspath(path.module)}/${var.private_key_path} ubuntu@${aws_eip.app.public_ip}"
}

output "dns_records_to_create" {
  description = "The exact rows to add at Namecheap (Advanced DNS). Nothing else at the registrar changes."
  value = [
    "A    @      ${aws_eip.app.public_ip}",
    "A    www    ${aws_eip.app.public_ip}",
  ]
}

output "dns_note" {
  description = "What must not be touched at the registrar."
  value       = "Add only those two A records. Leave every MX, SPF (TXT) and DKIM record alone: mail is Zoho's, and changing those breaks email from info@${var.site_domain}."
}

output "site_url" {
  description = "Where the site will answer once DNS points here and the app is deployed."
  value       = "https://${var.site_domain}"
}

output "next_steps" {
  description = "The order to do the rest in."
  value = [
    "1. Add the two A records above at Namecheap, then wait for `dig +short ${var.site_domain}` to print ${aws_eip.app.public_ip}.",
    "2. chmod 600 ${var.private_key_path}",
    "3. ssh -i ${var.private_key_path} ubuntu@${aws_eip.app.public_ip}",
    "4. Follow DEPLOY.md from step 3 (email, R2, the .env file, git clone, docker compose -f compose.prod.yml up -d --build).",
  ]
}
