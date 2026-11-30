# Otto's World

A privacy-focused personal workspace: an **options trade journal**, a **zero-knowledge password vault**, and lightweight trackers for books, journaling, life events, bank balances and custom data. It runs as a web app and as a packaged **Android / Google TV** app from a single TypeScript codebase.

![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%7C%20Auth%20%7C%20Edge%20Functions-3ECF8E?logo=supabase&logoColor=white)
![Capacitor](https://img.shields.io/badge/Capacitor-Android-119EFF?logo=capacitor&logoColor=white)
![Tests](https://img.shields.io/badge/tests-167%20passing-brightgreen)

---

## Why this project is interesting

This is a multi-product application with a security-sensitive core, not a CRUD demo. The parts below are the ones I would want a reviewer to look at.

| Area | What it demonstrates | Where to look |
|---|---|---|
| **Client-side cryptography** | Zero-knowledge vault: Argon2id key derivation, key wrapping, AES-256-GCM with context-bound AAD, HMAC blind indexes, best-effort key zeroization | [`src/lib/vault/`](src/lib/vault) |
| **Defense in depth** | Row-level security on all 29 tables, plus `CHECK` constraints that re-validate crypto parameter shapes in the database | [`Design/supabase/`](Design/supabase) |
| **Ports-and-adapters data layer** | UI depends on repository interfaces; storage backends (IndexedDB prototype, Supabase) are swappable | [`src/lib/data/`](src/lib/data), [`src/lib/vaultRepository.ts`](src/lib/vaultRepository.ts) |
| **Serverless backend without a server** | Static-exported frontend + Supabase Edge Functions (Deno) that keep third-party API keys off the client | [`supabase/functions/`](supabase/functions), [`src/lib/apiUrl.ts`](src/lib/apiUrl.ts) |
| **Pure, tested domain logic** | Risk scoring, P&L, OCC option symbols, a formula engine, import de-duplication, notification cool-downs | [`src/lib/`](src/lib), 40 test files |
| **Structured LLM integration** | OpenAI Responses API with strict JSON-schema output, timeouts and typed results | [`supabase/functions/_shared/common.ts`](supabase/functions/_shared/common.ts) |
| **Multi-platform delivery** | One codebase → browser + Android APK + Google TV (D-pad spatial navigation) | [`capacitor.config.ts`](capacitor.config.ts), [`AndroidBridge.tsx`](src/components/app/AndroidBridge.tsx) |

---

## System architecture

```mermaid
flowchart TB
    subgraph Clients["Clients - one TypeScript codebase"]
        direction LR
        WEB["Browser<br/>Next.js static export"]
        APK["Android and Google TV<br/>Capacitor WebView"]
    end

    subgraph App["Application layer - runs in the client"]
        direction TB
        UI["React 19 components<br/>7 workspaces"]
        HOOKS["Hooks and context providers<br/>useTrades, useEncryptedVault, ..."]
        DOMAIN["Pure domain logic<br/>risk scoring, profit and loss,<br/>option pricing, formula engine"]
        PORTS["Repository interfaces - ports<br/>TradeRepository, VaultRepository, ..."]
        CRYPTO["Vault crypto module<br/>Argon2id, AES-256-GCM, HMAC"]
        BRIDGE["API bridge<br/>/api/* to Edge Function URLs"]
        UI --> HOOKS --> DOMAIN
        HOOKS --> PORTS
        PORTS --> CRYPTO
        HOOKS --> BRIDGE
    end

    subgraph Supabase["Supabase"]
        direction TB
        AUTH["Auth<br/>JWT sessions"]
        PG[("Postgres<br/>29 tables, RLS on every table")]
        EDGE["Edge Functions - Deno<br/>quotes, ticker, option-spreads,<br/>books-*, notifications-*"]
    end

    subgraph External["Third-party services - keys never reach the client"]
        direction LR
        ALPACA["Alpaca<br/>market data"]
        FINNHUB["Finnhub<br/>fundamentals, earnings"]
        OPENAI["OpenAI<br/>structured analysis"]
        OPENLIB["Open Library"]
        NOTIFY["SendGrid, Telegram, Discord"]
    end

    WEB --> UI
    APK --> UI
    PORTS -- "supabase-js, JWT, RLS-scoped" --> PG
    HOOKS -- "sign-in" --> AUTH
    BRIDGE -- "Bearer token" --> EDGE
    EDGE -- "verifies user" --> AUTH
    EDGE -- "per-user cache" --> PG
    EDGE --> ALPACA
    EDGE --> FINNHUB
    EDGE --> OPENAI
    EDGE --> OPENLIB
    EDGE --> NOTIFY
```

**Workspaces:** Trader (options journal) · Vault (password manager) · Books · Journal · Life (dates, tasks, bills) · Banks (accounts and balances) · User Screens (build-your-own trackers).

---

## Architectural principles

### 1. Dependency inversion at the data boundary
Components never talk to storage directly. They depend on interfaces such as `TradeRepository` and `VaultRepository`, and concrete adapters are injected through hooks.

```ts
export interface TradeRepository {
  list(): Promise<Trade[]>;
  add(trade: NewTrade): Promise<Trade>;
  update(id: string, trade: TradeUpdate): Promise<Trade>;
  close(id: string, closePayload: ClosePayload): Promise<Trade>;
  remove(id: string): Promise<void>;
}
```

This was a deliberate scoping decision recorded in [`Design/02-TECH-SPEC.md`](Design/02-TECH-SPEC.md): build and validate the UI against a local store first, then swap in Supabase without UI changes. The Vault shows the payoff. It started on an unencrypted IndexedDB adapter and now runs on an encrypted Supabase adapter behind the same interface, with a one-time migration path ([`migratePlaintextVault.ts`](src/lib/vault/migratePlaintextVault.ts)).

### 2. Pure functional core, thin imperative shell
Business rules live in side-effect-free modules under `src/lib/` that are trivial to unit test: `riskAnalyzer`, `pnl`, `roi`, `optionPricing`, `userScreensEngine`, `notificationSmart`, `tradeDuplicate`, `vaultCsv`. React hooks and repositories are the thin shell that wires them to I/O.

### 3. Security by construction, in layers
No single control is trusted on its own.

- **Client:** the Vault encrypts before anything leaves the device.
- **Transport/API:** Edge Functions verify the caller's JWT in-function wherever user data is read or written (a few market-data endpoints are intentionally public); third-party secrets exist only as Supabase function secrets.
- **Database:** row-level security on all 29 tables, ownership triggers that reject `user_id` changes, and `CHECK` constraints on ciphertext/nonce lengths and KDF parameters.
- **Client hardening:** the Supabase client factory refuses to initialise if it detects a `service_role` key in the public env var ([`supabase.ts`](src/lib/supabase.ts)).

### 4. Single seam for the runtime boundary
A static export has no server, but the UI was originally written against `/api/*` routes. [`apiUrl.ts`](src/lib/apiUrl.ts) is the single mapping from those logical paths to Edge Function URLs, installed once by `ApiBridge`. The same client bundle runs in a browser and inside the APK without a Next.js or Vercel server.

### 5. Explicit, versioned data contracts
Schemas are checked-in SQL ([`Design/supabase/`](Design/supabase)). Encrypted payloads carry `payload_schema_version`, `key_version` and `cipher_version`, so formats can evolve without silently breaking old rows. Vault payloads are flexible JSON, so adding a field (for example the online-login fields) needs no database migration.

---

## Deep dive: the zero-knowledge vault

The server stores **ciphertext and non-secret routing metadata only**. The master password and the unwrapped vault key never leave the browser.

### Key hierarchy

```mermaid
flowchart LR
    MP["Master password"] --> KDF["Argon2id<br/>64 MiB, 3 passes<br/>per-user random salt"]
    KDF --> KEK["Key-encryption key<br/>256-bit, in memory only"]
    KEK -- "AES-GCM unwrap" --> VK["Vault key<br/>random 256-bit"]

    VK -- "AES-256-GCM<br/>fresh nonce + AAD" --> ITEMS["Item payloads"]
    VK -- "AES-256-GCM" --> TAGS["Tag names"]
    VK -- "AES-256-GCM" --> HIST["History snapshots"]
    VK -- "HMAC-SHA-256" --> BLIND["Blind indexes<br/>dedupe and sort"]

    WRAPPED[("ov_vaults<br/>wrapped_vault_key<br/>kdf_salt, kdf_params<br/>encrypted_verifier")] -. "stored server-side" .-> KEK
    ITEMS --> DB[("ov_items, ov_tags,<br/>ov_item_history")]
    TAGS --> DB
    HIST --> DB
    BLIND --> DB
```

### Unlock flow

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant B as Browser - vault module
    participant S as Supabase - Postgres and RLS

    U->>B: Enter master password
    B->>S: SELECT envelope WHERE user_id = auth.uid()
    S-->>B: kdf_salt, kdf_params, wrapped_vault_key, verifier
    B->>B: Argon2id derives KEK
    B->>B: Unwrap vault key, decrypt verifier, constant-time compare
    alt verifier matches
        B->>S: SELECT ov_items, ov_tags
        S-->>B: Ciphertext rows
        B->>B: Decrypt in memory with row-bound AAD
        B-->>U: Vault unlocked
    else wrong password or no vault
        B-->>U: Generic "Unable to unlock vault"
    end
    Note over B: Key is destroyed on auto-lock, manual lock,<br/>or lock in another tab
```

### Design decisions

| Decision | Rationale |
|---|---|
| **Two-tier keys (KEK wraps a random vault key)** | Changing the master password re-wraps one 32-byte key. It does **not** re-encrypt every item, so the cost is O(1) and a crash mid-change can't corrupt data. |
| **Argon2id via WASM (`hash-wasm`)** | Memory-hard KDF to raise the cost of offline guessing. Parameters are stored per vault and validated against allowed ranges both in TypeScript and in a Postgres `CHECK`. |
| **AES-256-GCM with bound AAD** | Each ciphertext is authenticated against a domain-separated context (`otto-vault:v1:item-payload` + user id + item id + schema version). A row copied to another user or item fails authentication. |
| **Fresh random 96-bit nonce per encryption** | Avoids nonce reuse under a single key. The database also enforces 12-byte nonces. |
| **HMAC blind indexes** | Enables duplicate detection (for CSV import) and stable sorting without exposing plaintext. Keyed with the vault key, because an unkeyed hash of a low-entropy value would be brute-forceable. |
| **Uniform failure mode** | Missing vault and wrong password return the same error, so the response doesn't reveal whether a vault exists. |
| **Constant-time verifier comparison** | Avoids a timing side-channel on the unlock check. |
| **Session lifecycle** | Key held in memory only and zeroized on lock (best-effort in JS). Inactivity auto-lock is configurable (1/5/15/30 min), re-evaluated on tab visibility changes so throttled timers can't extend a session, and a `BroadcastChannel` locks every open tab together. |
| **Optional password-protected exports** | When the user opts in, exports are encrypted on-device with AES-256-GCM under an Argon2id key derived from the master password and a fresh random salt ([`exportFile.ts`](src/lib/vault/exportFile.ts)). The file is self-describing (KDF parameters and salt travel with it), so it opens on any device with only the master password. The password is verified against the vault before export, and tampering or a wrong password fails authentication. |
| **End-to-end encrypted sharing** | Users can send selected items to another user, who reviews a sender-supplied note and chooses to accept or decline. Each user has an ECDH P-256 keypair, with the private key wrapped by the vault key. A share uses authenticated ephemeral-static Diffie-Hellman with HKDF-SHA-256 ([`sharing.ts`](src/lib/vault/sharing.ts)), so only the recipient can decrypt it and the server cannot forge one that appears to come from someone else. The ciphertext is bound to the share, sender and recipient (replay and swap attacks fail), and is wiped on accept, decline, revoke or expiry. Database triggers enforce the allowed status transitions per party, and users appear in the directory only if they opt in ([`vault-sharing.sql`](Design/supabase/vault-sharing.sql)). Accepted items keep their tags (matched by name). Items carry a link to the sender's original plus a SHA-256 of what was last synced, so a re-share is classified as new, unchanged or an update, and a recipient's hand edits are detected and flagged before they are overwritten ([`vaultShareImport.ts`](src/lib/vaultShareImport.ts)). Senders can save a tag-based share as a repeat share, stored encrypted under the vault key ([`vaultShareRoutines.ts`](src/lib/vaultShareRoutines.ts)). |
| **Migration guard** | If legacy plaintext data exists in the browser, or its presence can't be verified, the encrypted vault is blocked until it is migrated and wiped, so secrets aren't left behind. |
| **Bounded concurrency** | Decryption and DB writes run in batches (12 crypto ops, 100 rows) so large imports don't freeze the UI or exceed request limits. |

Covered by [`crypto.test.ts`](src/lib/vault/crypto.test.ts): password policy, row-bound authenticated encryption, domain-separated blind indexes, and the wrap → verify → unlock → re-wrap lifecycle.

---

## Other engineering highlights

### Trader workspace
- **Position risk scoring** ([`riskAnalyzer.ts`](src/lib/riskAnalyzer.ts)): an explainable, additive model. Each factor (distance to the short strike, days to expiry, earnings crossing, assignment exposure) contributes points and a human-readable reason, rolled up into a risk level.
- **Strategy model** ([`types/trade.ts`](src/types/trade.ts)): multi-leg strategies (credit/debit verticals, iron condors, covered calls, cash-secured puts, strangles, long options) with type guards that drive form fields, P&L sign and risk logic.
- **Option pricing**: builds standard OCC contract symbols and derives spread marks from bid/ask midpoints and Greeks via Alpaca snapshots ([`optionPricing.ts`](src/lib/optionPricing.ts)).
- **Broker import**: Robinhood CSV and screenshot (OCR) import with duplicate detection and reconciliation of stale close records ([`tradeDuplicate.ts`](src/lib/tradeDuplicate.ts)).
- **Rate-limit-aware market data**: Edge Functions batch symbols (50 per request) and cache a per-user snapshot with a TTL to protect upstream API quotas.

### Alerts and notifications
A client-side engine evaluates position, watch-list and life-event conditions, then applies **per-day de-duplication keys, cool-downs, similar-alert grouping and quiet hours** ([`notificationSmart.ts`](src/lib/notificationSmart.ts)). Delivery goes through an Edge Function that re-checks the user's saved preferences server-side and restricts Discord targets to a webhook-host allow-list, which prevents the function from being used to make arbitrary outbound requests.

### Structured AI analysis
Portfolio, performance and book-discovery reports use the OpenAI Responses API with a **strict JSON schema** (`additionalProperties: false`, enum-constrained fields), `AbortController` timeouts, and typed parsing. Model output is treated as untrusted input, not free text.

### User Screens (no-code trackers)
Users define their own lists and columns, including computed columns (such as date differences and countdowns). A small, side-effect-free formula engine ([`userScreensEngine.ts`](src/lib/userScreensEngine.ts)) evaluates rows with explicit error results, not exceptions, and is unit tested. CSV/XLSX import and export are supported.

### Platform
- **Static export + Capacitor** produces an installable Android APK with the UI bundled in the app.
- **Google TV support**: arrow-key spatial focus navigation scores candidate elements by direction and distance ([`AndroidBridge.tsx`](src/components/app/AndroidBridge.tsx)).
- **Theming without a flash**: the theme is applied by an inline pre-hydration script that reads a cookie, so first paint never flickers.

---

## Testing

```bash
npx vitest run     # 40 test files, 167 tests
```

Tests target the logic where mistakes are expensive: cryptography, P&L and risk math, import/de-duplication, the formula engine, notification rules and CSV transfer. Pure-function design keeps them fast (about 4 seconds for the full suite) and free of mocking frameworks.

---

## Trade-offs and known limitations

- **Only the Vault is end-to-end encrypted.** Trades, journal entries, balances and other workspaces rely on TLS and row-level security, so the hosting provider could read them. Encrypting everything would break server-side features such as the AI analysis and notifications.
- **No account recovery for the Vault.** This is intentional for a zero-knowledge design. Losing the master password means losing the vault.
- **Master password floor is 5 characters** (14+ is recommended in the UI). This favours usability for a personal tool; Argon2id is the compensating control. A strength meter and a higher floor are on the roadmap.
- **Shares are one-off pushes, and public keys are trusted on first use.** Accepted items never sync live with the sender's. A later share of the same item shows as an update, and the app warns if the recipient edited it by hand. A malicious server could substitute a user's public key, so the app shows key fingerprints for users to compare out of band. Repeat shares warn if a saved recipient's key changes, but a first-time contact is still trusted on first use. Favorite recipients are stored as user ids in the vault's settings. Repeat shares are reminders: sending needs an unlocked vault, so they cannot run unattended.
- **Plain CSV export** of the Vault remains available as an opt-out for portability and should be treated as sensitive. Encrypting an export is an optional choice at export time.
- **Alerts are evaluated client-side**, so they fire while the app is open. A server-side scheduler would be needed for fully background alerts.
- **Edge Functions use a permissive CORS header** and verify the bearer token in-function (`--no-verify-jwt`) because some market-data endpoints are intentionally public. Authentication is token-based, not cookie-based, which limits the CSRF exposure.
- **The `window.fetch` bridge** is a pragmatic migration seam. A typed API client would be the cleaner long-term end state.
- **No CI pipeline yet.** Tests run locally; adding GitHub Actions (lint, type-check, test) and end-to-end tests is the next step.

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router, static export), React 19, TypeScript, Tailwind CSS |
| Backend | Supabase: Postgres, Auth, Row-Level Security, Edge Functions (Deno) |
| Crypto | Web Crypto API (AES-GCM, HMAC), `hash-wasm` (Argon2id) |
| Mobile | Capacitor 8 (Android, Google TV) |
| Integrations | Alpaca, Finnhub, OpenAI, Open Library, SendGrid, Telegram, Discord |
| Utilities | Tesseract.js (OCR), JsBarcode and `qrcode` (vault barcodes), SheetJS (XLSX) |
| Testing | Vitest |

---

## Project structure

```
src/
  app/                  Next.js routes: positions, log, performance, risk-analyzer, notifications, settings
  components/           UI by workspace: vault, books, life, banks, screens, journal, ...
  hooks/                State and data providers (useTrades, useEncryptedVault, useLiveMarket, ...)
  lib/
    vault/              Crypto primitives, key envelope, plaintext migration
    data/               Supabase repository adapters
    *.ts                Pure domain logic (+ co-located *.test.ts)
  types/                Domain types shared across layers
supabase/functions/     Edge Functions (Deno) and shared helpers
Design/
  01-PRD.md, 02-TECH-SPEC.md, 03-DESIGN-SYSTEM.md   Product and technical specs
  supabase/*.sql        Versioned schema, RLS policies and constraints
android/                Capacitor Android project
```

---

## Getting started

**Prerequisites:** a current LTS version of Node.js and a Supabase project.

```bash
npm install
cp .env.example .env        # fill in the values below
npm run dev                 # http://localhost:3000
```

1. **Database:** run the SQL files in `Design/supabase/` in the Supabase SQL editor (start with `schema.sql`, then `vault-schema.sql`, then `vault-sharing.sql` if you want vault sharing, and the other workspace schemas you need).
2. **Frontend env** (public): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Never put the service-role key here.
3. **Server secrets** (Supabase function secrets, not the client): `ALPACA_API_KEY_ID`, `ALPACA_API_SECRET_KEY`, `FINNHUB_API_KEY`, `OPENAI_API_KEY`, and optionally `SENDGRID_API_KEY` / `TELEGRAM_BOT_TOKEN`. See [`.env.example`](.env.example).
4. **Deploy Edge Functions:** `npx supabase functions deploy <name> --no-verify-jwt` (full list in [`Design/ANDROID_APK.md`](Design/ANDROID_APK.md)).

**Android APK**

```bash
npm run build:android       # static export -> cap sync -> assembleDebug
```

---

## License

All rights reserved. Shared for portfolio and evaluation purposes.
