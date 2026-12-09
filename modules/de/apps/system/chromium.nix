_: {
  programs.chromium = {
    enable = true;
    extensions = [
      "nngceckbapebfimnlniiiahkandclblb"
      "dbepggeogbaibhgnhhndojpepiihcmeb"
      "kgcjekpmcjjogibpjebkhaanilehneje"
    ];
    extraOpts = {
      AutofillAddressEnabled = true;
      AutofillCreditCardEnabled = false;
      UserFeedbackAllowed = false;
      FeedbackSurveysEnabled = false;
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
