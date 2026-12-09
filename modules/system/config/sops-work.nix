{
  inputs,
  username,
  host,
  lib,
  globals,
  ...
}:
let
  enabled = globals.hosts.${host}.usesWorkGit;
  workFile = ../../../secrets/work.yaml;
in
{
  imports = [ inputs.sops-nix.nixosModules.sops ];
  assertions = [
    {
      assertion = !enabled || builtins.pathExists workFile;
      message = "${host} sets usesWorkGit, but secrets/work.yaml is missing.";
    }
  ];
  sops.secrets = lib.mkIf enabled {
    work_gitconfig = {
      owner = username;
      sopsFile = workFile;
    };
    work_ssh_config = {
      owner = username;
      sopsFile = workFile;
    };
    work_gitlab_host = {
      owner = username;
      sopsFile = workFile;
    };
    work_gitlab_token = {
      owner = username;
      sopsFile = workFile;
    };
  };
}
