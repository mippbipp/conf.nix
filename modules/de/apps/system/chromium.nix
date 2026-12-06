_: {
  programs.chromium = {
    enable = true;
    extensions = [
      "nngceckbapebfimnlniiiahkandclblb" # Bitwarden
      "dbepggeogbaibhgnhhndojpepiihcmeb" # Vimium
      "kgcjekpmcjjogibpjebkhaanilehneje" # Karakeep
    ];
    # https://chromeenterprise.google/policies/
    extraOpts = {
      AutofillAddressEnabled = true;
      AutofillCreditCardEnabled = false;
      UserFeedbackAllowed = false;
      FeedbackSurveysEnabled = false;
      # 1 keeps critical-fix variations; 2 blocks those too.
      ChromeVariations = 1;
      MetricsReportingEnabled = false;
      UrlKeyedAnonymizedDataCollectionEnabled = false;
      DefaultBrowserSettingEnabled = false;
      PasswordManagerEnabled = false;
      BlockThirdPartyCookies = true;
      # Chromium can't turn the disk cache off.
      ClearBrowsingDataOnExitList = [ "cached_images_and_files" ];
      NTPCardsVisible = false;
      QuicAllowed = true;
      HardwareAccelerationModeEnabled = true;
    };
  };
}
