# TODO

Parked items to talk through later.

## Exports and cloud upload

- [ ] **Direct upload to Dropbox.** Connect once, then exports upload to an `Apps/OttoHQ` folder. Needs a Dropbox app key from the owner. Token stored encrypted. Only the encrypted `.ottovault` file should be uploaded by default.
- [ ] **Direct upload to Google Drive.** Needs a Google OAuth client ID and the narrow `drive.file` scope. Same encrypted-only default.
- [ ] **Share sheet for the other workspaces.** The Vault export has a "Share file…" button. Books, Journal, Life, Banks and User Screens still only download. They use their own download code, so each needs the same button (`saveBlob` / `shareFile` in `src/lib/saveFile.ts`).
- [ ] **Native Android save and share.** The Capacitor WebView may not support downloads or the share sheet. Fixing it needs `@capacitor/filesystem` and `@capacitor/share`, then `npx cap sync` and an APK rebuild. Not tested on a device yet.
- [ ] **Readable CSV in protected mode is password-gated, not encrypted.** Decide whether to keep it, hide it, or add a warning.

## Trader

- [ ] **Alpaca option quotes.** Option marks still come from the last SnapTrade sync, not live Alpaca quotes.
- [ ] **Unrealized vs Brokers open P&L.** Journal option marks and Brokers open P&L cover different sets of positions. Decide on one definition.
- [ ] **Refresh button for live prices.** Prices poll on a timer while the tab is visible. Decide whether to add a manual refresh or turn the timers off.

## Housekeeping

- [ ] Run `Design/supabase/price-cache.sql` in Supabase.
- [ ] Redeploy the `quotes` and `broker-portfolio` Edge Functions.
- [ ] Rotate the SnapTrade consumer key that was exposed earlier.
- [ ] Delete the empty `src/app/brokers-preview` folder.
- [ ] Delete the stray `npx` file in the repo root.
