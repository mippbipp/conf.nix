{ model }:
let
  provider = builtins.head (builtins.split "/" model);
  blocked = builtins.fromJSON (builtins.readFile ./blocked-paths.json);
  deny = resource: {
    action = "tool.use";
    inherit resource;
    effect = "deny";
  };
in
{
  "$schema" = "https://opencode.ai/config.json";
  update = "disable";
  snapshots = false;
  default_agent = "flake-fixer";
  agents.flake-fixer = {
    description = "Repairs failed weekly flake updates for the Updater";
    mode = "primary";
    inherit model;
    permissions = [
      {
        action = "*";
        resource = "*";
        effect = "ask";
      }
    ];
  };
  policies = [
    {
      action = "provider.use";
      resource = "*";
      effect = "deny";
    }
    {
      action = "provider.use";
      resource = provider;
      effect = "allow";
    }
    {
      action = "integration.use";
      resource = "mcp:*";
      effect = "deny";
    }
    {
      action = "integration.use";
      resource = "skill:*";
      effect = "deny";
    }
  ]
  ++ map deny [
    "webfetch:*"
    "websearch:*"
    "subagent:*"
    "question:*"
    "shell:* --impure*"
    "shell:git *"
    "shell:gh *"
    "shell:curl *"
    "shell:wget *"
    "shell:ssh *"
    "shell:scp *"
    "shell:sudo *"
    "shell:nix build *"
    "shell:nix run *"
    "shell:nix shell *"
    "shell:nix develop *"
    "shell:nix profile *"
    "shell:nix copy *"
    "shell:nix-shell *"
    "read:secrets/*"
  ]
  ++ map (prefix: deny "edit:${prefix}*") blocked.prefixes
  ++ map (file: deny "edit:${file}") blocked.files
  ++ map (substring: deny "edit:*${substring}*") blocked.substrings;
}
