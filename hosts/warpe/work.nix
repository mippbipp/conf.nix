{
  lib,
  ...
}:
let
  certFile = ./company-root.pem;
  caBundle = "/etc/ssl/certs/ca-certificates.crt";
in
{
  assertions = [
    {
      assertion = builtins.pathExists certFile;
      message = "hosts/warpe/company-root.pem is missing; the work network's TLS interception needs it.";
    }
  ];

  security.pki.certificateFiles = [ certFile ];

  nix.settings = {
    ssl-cert-file = caBundle;

    extra-sandbox-paths = [
      caBundle
    ];
  };

  systemd.services.nix-daemon.environment = {
    NIX_SSL_CERT_FILE = caBundle;

    SSL_CERT_FILE = caBundle;

    CURL_CA_BUNDLE = lib.mkForce caBundle;
    REQUESTS_CA_BUNDLE = caBundle;

    GIT_SSL_CAINFO = caBundle;
    NIX_GIT_SSL_CAINFO = caBundle;

    CARGO_HTTP_CAINFO = caBundle;
  };
}
