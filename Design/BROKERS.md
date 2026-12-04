# Brokerage positions (SnapTrade)

Otto HQ reads open positions from Robinhood, Fidelity and other brokers through [SnapTrade](https://snaptrade.com),
shows them on the **Brokers** screen, and saves the last result in Supabase so the screen opens with it next time.
It is **read-only**: connections are created with `connectionType: "read"`.

```
Brokers screen ──read saved copy (RLS: own row)──▶ br_portfolio_snapshots
      │
      └─ "Sync now" ──(session JWT)──▶ Edge Function `broker-portfolio` ──(signed)──▶ SnapTrade
                                            ├─ writes br_portfolio_snapshots
                                            └─ reads br_snaptrade_users (service role only)
```

A server is involved only because SnapTrade requests are signed with a secret consumer key that cannot ship in
browser code. Supabase is already the app's backend, so the Edge Function lives there.

## The Brokers screen (`/brokers`)

- Opens instantly from the saved copy in the database. If that copy is older than 10 minutes, the screen pulls once
  automatically; otherwise it makes no SnapTrade call on open.
- **Sync now** fetches current positions from the brokers, saves them, and refreshes the screen. Syncing is
  on demand only, at most once per 10 minutes per user (so once per account). Until then the button is disabled and
  counts down ("Sync in 5:41"); the server enforces the same rule. Linking another brokerage lifts it for the next
  sync. A 429 from SnapTrade shows "Try again in Ns" and disables the button for that long. "Synced X ago" is the
  real saved pull time.
- **Where each number comes from**
  - Positions, quantities, average cost: SnapTrade, as of the last sync.
  - **Stock and ETF prices**: Alpaca, through the same `quotes` poll Positions already uses (no second poller). The
    screen only adds its tickers to that poll. Value = quantity × price; gain/loss = price versus SnapTrade's average
    cost. They move between syncs. A share with no fresh quote falls back to the broker's last price marked
    **stale**; a row also notes the broker's own price when the two differ by more than 0.5%.
  - **Options**: the broker's mark from the last sync, labelled "as of hh:mm". They only change when you sync.
  - The line under the title reads "Stocks 3:41 PM · options 3:22 PM".
- The shared price cache is `price_cache` (see below). Browsers never call Alpaca; the `quotes` function does, at
  most once per symbol per 20 s across all users.
- If one account fails to refresh, its previous positions are kept (not wiped) and a notice says so.
- Lists option structures (verticals, condors, singles) with legs, max profit/loss and % captured, plus stocks;
  flags trades not yet in the journal and can pre-fill the Log form.
- **By ticker / By account / By expiry** switch. By ticker (default) combines each ticker across accounts into
  one row (shares, avg cost, strategy chips) that expands into per-account sub-rows; attention items sort first.
- **Total $ / Gain-loss** toggle chooses which value is shown large on each row (the other sits beneath it, labelled
  "P&L" or "Value"). Total $ is market value, so options you sold are negative (what it would cost to close).
- **Sort** (button under the filters, remembered as `brokerSort`): Attention first, Ticker A–Z, Amount, Gain/loss
  worst first, Gain/loss best first, Expiry.
- Chips: All, Options, Stocks, Needs attention (7 days or less to expiry, or at least 50% of max loss), Not in
  journal, Tracked. On a phone the filter icon opens a **Filters** sheet (Group by, Account, Reset, "Show N
  positions"); desktop keeps the group switch and account menu inline.
- Rows (about 64 px, so at least five fit on a 390×844 phone): ticker, inline chips (`100 sh`, `PCS 25/20P`,
  a green check when the journal has it or an amber alert when it doesn't), then "Dec 4 · 3d left · 67% of max".
- Desktop (`desk:` breakpoint) adds a right-hand panel: options by expiry, exposure by account, and a
  "not in journal" callout whose **Review** button filters the list. Phones get a single
  **Needs attention · Review N · Not at broker N** row instead.
- **Two P&L numbers**: the app header's *Unrealized* is open marks on option trades in your journal. The Brokers
  *Open P&L* covers every position at your brokers, shares included, using live stock prices. They will differ.
- **Tracked (star)**: each row has the same star as Positions, and a **Tracked** filter lists starred rows. A holding
  already in the journal uses that trade's Tracked flag, so Positions and Brokers always agree. One that isn't in the
  journal (and every stock) keeps its star in your account preferences (`brokerStars`). A ticker-row star stars or
  unstars all of that ticker's holdings together.
- **Collapsed notices**: both amber boxes start closed. **Review N** covers trades at your broker that aren't in the
  journal; **Not at broker N** covers open journal trades the brokers don't hold (with the Close… flow inside).
- **Account names**: Settings → Brokerage connections → Account names lets you give each account a short name
  (up to 24 characters). Blank keeps the fetched "Robinhood ·4230" label. Names are stored with your account
  preferences (`brokerNicknames`), so they follow you across devices.
- Pure grouping/sorting logic lives in `src/lib/brokerGroups.ts` (tested).
- The Positions/Trades screens are untouched.

### Journal trades the brokers don't hold

The reverse check: open journal trades with no matching position in the saved sync appear in an amber
**In your journal, not at your brokers** section at the top, each with an indicator and a **Close…** button that
opens the same close form as Positions (`TradeRow`).

- Matching is per option leg (underlying, expiry, call/put, strike, long/short) summed across all linked accounts,
  so every strategy works, including strangles and covered calls. A broker position can only back one journal trade.
- **Not at your brokers**: no leg found. **Brokers hold N of M contracts** / **Only some legs**: partly closed there.
- If the expiry has passed the form opens pre-filled as *Expired*, $0, dated the expiry day.
- The check is paused if any account failed to refresh, since its positions would be out of date.
- The journal has no account field, so a trade held at a broker that isn't linked will also show here. Sync first,
  then close only what you know is gone.

## One-time setup

1. **Database**: run `Design/supabase/broker-schema.sql` and `Design/supabase/price-cache.sql` in the Supabase SQL
   editor (both safe to re-run). Redeploy `broker-portfolio` and `quotes`
   (`npx supabase functions deploy broker-portfolio` and `... quotes`). Until `price-cache.sql` is run, `quotes`
   still works; it just calls Alpaca every time.
2. **Secrets** (Supabase function secrets, *not* Netlify/Vercel variables):

   ```
   npx supabase secrets set SNAPTRADE_CLIENT_ID=... SNAPTRADE_CONSUMER_KEY=... BROKER_OWNER_EMAILS=you@example.com
   ```

3. **Deploy the function**:

   ```
   npx supabase functions deploy broker-portfolio
   ```

   `supabase/config.toml` deliberately has no `verify_jwt = false` entry for this function, so Supabase checks the
   caller's JWT first and the function then verifies the user again. If your project cannot verify the JWT at the
   gateway (the app gets a 401 even when signed in), redeploy with `--no-verify-jwt`; the function's own check keeps
   it protected.
4. Redeploy the web app. Open **Brokers → Sync now**. To link more brokerages or use a different SnapTrade user, use
   **Settings → Brokerage connections**.

## Tables

| Table | Who can access | Holds |
| --- | --- | --- |
| `br_snaptrade_users` | Edge Function only (no policies, no grants) | Each user's SnapTrade user ID + secret |
| `br_portfolio_snapshots` | User can `select` own row; Edge Function writes | Last synced accounts and positions (JSON), one row per user |
| `price_cache` | `quotes` Edge Function only (service role; no policies, no grants) | Latest Alpaca trade per symbol, shared by all users. Create with `Design/supabase/price-cache.sql` |

Saved positions are the latest snapshot only (no history yet). Removing or changing the SnapTrade user deletes the
saved snapshot, since it belonged to the old identity.

## How access is decided

For each signed-in user the function picks, in order:

1. **Their own SnapTrade user** (`br_snaptrade_users`): created by *Set up & link a brokerage*, or pasted in with
   *I already have a SnapTrade user ID and secret* (verified against SnapTrade before it is stored).
2. **The personal API key**: only when the login email is listed in `BROKER_OWNER_EMAILS`. This is for SnapTrade
   *personal* keys, which see the owner's linked brokers without a user ID.
3. Otherwise: not connected, and the Brokers screen links to Settings.

A personal key sees the owner's accounts, so never leave `BROKER_OWNER_EMAILS` broader than it needs to be.
Personal keys cannot register additional SnapTrade users; a commercial key is needed for that.

## Endpoints (`/functions/v1/broker-portfolio`)

| Method | Action | Purpose |
| --- | --- | --- |
| GET | `?action=status` | Server configured? access mode, masked user id, linked brokerages |
| POST | `sync` | Fetch positions from SnapTrade, save them, return them |
| POST | `connect` | Returns a SnapTrade connection-portal URL |
| POST | `register` | Creates a SnapTrade user for this login |
| POST | `saveCredentials` | Verifies and stores a user ID + secret |
| POST | `removeCredentials` | Deletes the stored user and the saved snapshot |

## Rate limits

SnapTrade asks for at most one poll per account every 10 minutes (and allows roughly 250 requests/min per client).
A sync pulls each account once, so the function refuses a second sync within 10 minutes and returns the saved copy
(`throttled: true`, `nextSyncAt`). `BROKER_MIN_SYNC_SECONDS` can lower the gap for testing, never below 15 s. A
sync retries a 429 twice, then answers `429 rate_limited` with `retryAfterSeconds` (SnapTrade's `Retry-After` when
sent, else 60). Accounts worth under $1 are skipped.

SnapTrade's own data freshness is per account: each account's `lastSync` is SnapTrade's
`sync_status.holdings.last_successful_sync` (when the broker last delivered holdings), which can be older than our
pull. Whether a given brokerage is real-time or daily-refreshed depends on the brokerage and the SnapTrade plan; the
API does not state it, so check it against SnapTrade's brokerage list for your plan.
