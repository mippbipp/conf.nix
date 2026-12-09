{
  nixpkgs,
  nixosConfigurations,
  globals,
}:
let
  systems = [
    "x86_64-linux"
    "aarch64-linux"
  ];
in
nixpkgs.lib.genAttrs systems (
  system:
  let
    pkgs = nixpkgs.legacyPackages.${system};
    username = globals.user.name;
    records = globals.hosts;
    hosts = builtins.filter (h: !(records ? ${h}) || !records.${h}.external) (
      builtins.attrNames nixosConfigurations
    );
    cfgOf = host: nixosConfigurations.${host}.config;
    hmOf = host: (cfgOf host).home-manager.users.${username};
    assertRole =
      {
        name,
        flag,
        present,
        subject,
      }:
      let
        offenders = builtins.filter (h: present h != records.${h}.${flag}) hosts;
        summarise = builtins.map (h: "${h}: ${subject}=${builtins.toJSON (present h)}") offenders;
      in
      if offenders == [ ] then
        pkgs.runCommand name { } "touch $out"
      else
        throw "${flag} mismatch on ${builtins.toJSON offenders}: ${builtins.concatStringsSep ", " summarise}";
    profile = globals.nextdns.id;
    profHi = builtins.substring 0 2 profile;
    profLo = builtins.substring 2 4 profile;
    sentinel = "2a07:a8c0::${profHi}:${profLo}";
  in
  {
    dns-profile-sync = pkgs.runCommand "dns-profile-sync" { } ''
      tf=${./terraform/tailscale/main.tf}
      grep -Fq '"nextdns:${profile}"' "$tf" || (echo "nodeAttrs profile mismatch: globals.nextdns.id ${profile} absent from Tailnet policy file" >&2; exit 1)
      grep -Fq '"${sentinel}"' "$tf" || (echo "sentinel mismatch: expected profile-linked IPv6 ${sentinel} in Tailnet policy file" >&2; exit 1)
      touch $out
    '';
    fleet-correspondence =
      let
        declared = builtins.attrNames nixosConfigurations;
        missing = builtins.filter (h: !(records ? ${h}) || records.${h}.external) declared;
        liveRecords = nixpkgs.lib.filterAttrs (_: r: !r.external) records;
        phantom = builtins.filter (h: !(builtins.elem h declared)) (builtins.attrNames liveRecords);
      in
      if missing == [ ] && phantom == [ ] then
        pkgs.runCommand "fleet-correspondence" { } "touch $out"
      else
        throw "host records mismatch: missing records for ${builtins.toString missing}; phantom records for ${builtins.toString phantom}";
    fleet-strictness =
      let
        evalBad =
          extra:
          builtins.tryEval (
            builtins.deepSeq
              (nixpkgs.lib.evalModules {
                modules = [
                  ./modules/globals.nix
                  { hosts.strictness-probe = extra; }
                ];
              }).config.hosts
              false
          );
      in
      if !(evalBad { isExitNod = true; }).success && !(evalBad { isExitNode = "yes"; }).success then
        pkgs.runCommand "fleet-strictness" { } "touch $out"
      else
        throw "host records are not strict: a typo'd Role flag or a mistyped flag evaluated successfully, so records could regress to `or false` semantics";
    oci-ssh-port-sync =
      let
        tf = builtins.readFile ./terraform/oci/main.tf;
        rules = builtins.tail (nixpkgs.lib.splitString "ingress_security_rules {" tf);
        sshRules = builtins.filter (r: builtins.match ''.*description *= *"ssh".*'' r != null) rules;
        portsOf =
          rule:
          builtins.concatMap (
            line:
            let
              m = builtins.match " *(min|max) *= *([0-9]+) *" line;
            in
            if m == null then [ ] else [ (nixpkgs.lib.toInt (builtins.elemAt m 1)) ]
          ) (nixpkgs.lib.splitString "\n" rule);
        opened = nixpkgs.lib.unique (builtins.concatMap portsOf sshRules);
        wanted = records.pewter.sshPort;
      in
      if opened == [ wanted ] then
        pkgs.runCommand "oci-ssh-port-sync" { } "touch $out"
      else
        throw "OCI security list ssh rule opens ${builtins.toJSON opened}, but globals.hosts.pewter.sshPort is ${toString wanted}";
    fixer-blocked-paths-sync =
      let
        dir = ./hosts/pewter/flake-updater;
        blocked = builtins.fromJSON (builtins.readFile (dir + "/blocked-paths.json"));
        expected = map (glob: "edit:${glob}") (
          map (prefix: "${prefix}*") blocked.prefixes
          ++ blocked.files
          ++ map (substring: "*${substring}*") blocked.substrings
        );
        policies = (import (dir + "/opencode-config.nix") { model = "probe/model"; }).policies;
        rendered = map (policy: policy.resource) (
          builtins.filter (
            policy: policy.effect == "deny" && nixpkgs.lib.hasPrefix "edit:" policy.resource
          ) policies
        );
      in
      if nixpkgs.lib.naturalSort rendered == nixpkgs.lib.naturalSort expected then
        pkgs.runCommand "fixer-blocked-paths-sync" { } "touch $out"
      else
        throw "opencode-config.nix denies edits to ${builtins.toJSON rendered}, but blocked-paths.json globbed as src/scope.ts blockedGlobs does gives ${builtins.toJSON expected}";
    build-matrix-sync =
      let
        gate = builtins.readFile ./.github/workflows/build-gate.yml;
        closureSection = builtins.head (nixpkgs.lib.splitString "\n  checks:" gate);
        matrixSystems = nixpkgs.lib.unique (
          nixpkgs.lib.concatMap (
            line:
            let
              m = builtins.match " *- system: ([a-z0-9_.-]+) *" line;
            in
            if m == null then [ ] else m
          ) (nixpkgs.lib.splitString "\n" closureSection)
        );
        hostSystems = nixpkgs.lib.mapAttrs (_: c: c.config.nixpkgs.hostPlatform.system) nixosConfigurations;
        declared = builtins.attrNames nixosConfigurations;
        uncovered = builtins.filter (h: !(builtins.elem hostSystems.${h} matrixSystems)) declared;
        usedSystems = nixpkgs.lib.unique (builtins.attrValues hostSystems);
        phantom = builtins.filter (s: !(builtins.elem s usedSystems)) matrixSystems;
      in
      if uncovered == [ ] && phantom == [ ] then
        pkgs.runCommand "build-matrix-sync" { } "touch $out"
      else
        throw "build gate matrix mismatch: hosts without an arch job ${builtins.toJSON uncovered}; arch jobs without hosts ${builtins.toJSON phantom}";
    work-identity-wiring = assertRole {
      name = "work-identity-wiring";
      flag = "usesWorkGit";
      subject = "work git include";
      present =
        h:
        let
          hm = hmOf h;
        in
        (builtins.any (i: i.condition == "gitdir:~/work/") hm.programs.git.includes)
        && builtins.length hm.programs.ssh.includes > 0;
    };
    sshd-wiring =
      let
        present =
          h:
          let
            o = (cfgOf h).services.openssh;
          in
          o.enable && o.ports == [ records.${h}.sshPort ];
      in
      assertRole {
        name = "sshd-wiring";
        flag = "acceptsSsh";
        subject = "sshd enabled on the record's port";
        inherit present;
      };
    personal-secrets-wiring = assertRole {
      name = "personal-secrets-wiring";
      flag = "isPersonalHost";
      subject = "personal secrets";
      present = h: (cfgOf h).sops.secrets ? git_config;
    };
    attic-cache-sync =
      let
        inherit (globals) cache;
        gate = builtins.readFile ./.github/workflows/build-gate.yml;
        lines = nixpkgs.lib.splitString "\n" gate;
        collect =
          prefix:
          nixpkgs.lib.concatMap (
            line:
            let
              m = builtins.match "^ *${prefix} =(.*)$" line;
            in
            if m == null then [ ] else m
          ) lines;
        splitWords = s: builtins.filter (w: w != "") (nixpkgs.lib.splitString " " s);
        subRows = map splitWords (collect "extra-substituters");
        keyRows = map splitWords (collect "extra-trusted-public-keys");
        pushLines = builtins.filter (line: builtins.match "^ *attic (login|push) .*" line != null) lines;
        pushWords = nixpkgs.lib.concatMap splitWords pushLines;
        subsOk = subRows != [ ] && builtins.all (row: row == cache.substituters) subRows;
        keysOk = keyRows != [ ] && builtins.all (row: row == cache.trustedKeys) keyRows;
        pushOk =
          pushLines != [ ]
          && builtins.elem cache.endpoint pushWords
          && builtins.elem "cache:${cache.cacheName}" pushWords;
      in
      if subsOk && keysOk && pushOk then
        pkgs.runCommand "attic-cache-sync" { } "touch $out"
      else
        throw "attic cache sync mismatch: extra-substituters rows ${builtins.toJSON subRows} (expected ${builtins.toJSON cache.substituters}); extra-trusted-public-keys rows match=${builtins.toString keysOk}; push endpoint+cache ref present=${builtins.toString pushOk}";
  }
)
