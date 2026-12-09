terraform {
  required_version = ">= 1.6"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }
}

provider "cloudflare" {}

resource "cloudflare_zone" "mippbipp" {
  account = {
    id = var.cloudflare_account_id
  }
  name = "mippbipp.com"
  type = "full"
}

variable "pewter_ip" {
  description = "Pewter public IP; must stay in sync with modules/globals.nix luksHostname and Oracle reserved IP"
  type        = string
  default     = "129.146.202.171"
}

moved {
  from = cloudflare_record.cache
  to   = cloudflare_dns_record.cache
}

resource "cloudflare_dns_record" "cache" {
  zone_id = cloudflare_zone.mippbipp.id
  name    = "cache"
  content = var.pewter_ip
  type    = "A"
  ttl     = 300
  proxied = false
  comment = "pewter attic - managed by tofu (ADR-0011)"
}
