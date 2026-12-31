terraform {
  required_version = ">= 1.6"
  required_providers {
    tailscale = {
      source  = "tailscale/tailscale"
      version = "~> 0.21"
    }
  }
}

provider "tailscale" {}

resource "tailscale_acl" "main" {
  acl = jsonencode({
    acls = [
      { action = "accept", src = ["autogroup:member"], dst = ["autogroup:member:*"] },
    ]

    grants = [
      { src = ["autogroup:member"], dst = ["autogroup:internet"], ip = ["*"] },
    ]

    ssh = [
      {
        action = "accept"
        src    = ["autogroup:member"]
        dst    = ["autogroup:self"]
        users  = ["autogroup:nonroot", "root"]
      },
    ]

    nodeAttrs = [
      {
        target = ["*"]
        attr   = ["nextdns:7b9721", "nextdns:no-device-info"]
      },
    ]
  })
}

resource "tailscale_dns_configuration" "global" {
  magic_dns          = true
  override_local_dns = true
  nameservers {
    address            = "2a07:a8c0::7b:9721"
    use_with_exit_node = true
  }
}

data "tailscale_device" "gram" {
  hostname = "gram"
}

resource "tailscale_device_key" "gram" {
  device_id           = data.tailscale_device.gram.node_id
  key_expiry_disabled = true
}
