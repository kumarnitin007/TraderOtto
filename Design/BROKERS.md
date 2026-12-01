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

- Opens instantly from the saved copy in the database. No SnapTrade call on open.
- **Sync now** fetches current positions from the brokers, saves them, and refreshes the screen. Syncing is
  on demand only.
- If one account fails to refresh, its previous positions are kept (not wiped) and a notice says so.
- Lists option structures (verticals, condors, singles) with legs, max profit/loss and % captured, plus stocks;
  flags trades not yet in the journal and can pre-fill the Log form.
- The Positions/Trades screens are untouched.

## One-time setup

1. **Database**: run `Design/supabase/broker-schema.sql` in the Supabase SQL editor (safe to re-run).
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

SnapTrade allows roughly 10 requests/min per account and 250/min per client. A sync retries a 429 twice, skips
accounts worth under $1, and a second tap within 15 s returns the saved copy instead of calling SnapTrade again.
