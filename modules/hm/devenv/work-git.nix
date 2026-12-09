{
  lib,
  pkgs,
  host,
  globals,
  sopsSecrets,
  ...
}:
let
  flagged = globals.hosts.${host}.usesWorkGit;
  provisioned = sopsSecrets ? work_gitconfig;
  enabled = flagged && provisioned;
in
{
  config = lib.mkMerge [
    {
      warnings =
        lib.optional (flagged && !provisioned)
          "usesWorkGit is set but secrets/work.yaml is not provisioned; the work identity is inert (see ADR-0019 rollout)";
    }
    (lib.mkIf enabled {
      home.packages = [ pkgs.glab ];

      programs = {
        git.includes = [
          {
            condition = "gitdir:~/work/";
            path = sopsSecrets.work_gitconfig.path;
          }
        ];

        ssh.includes = [ sopsSecrets.work_ssh_config.path ];

        zsh.initContent = ''
          if [ -f ${sopsSecrets.work_gitlab_token.path} ]; then
            export GITLAB_TOKEN="$(< ${sopsSecrets.work_gitlab_token.path})"
          fi
          if [ -f ${sopsSecrets.work_gitlab_host.path} ]; then
            export GITLAB_HOST="$(< ${sopsSecrets.work_gitlab_host.path})"
          fi
        '';
      };
    })
  ];
}
