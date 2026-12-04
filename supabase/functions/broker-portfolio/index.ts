// Read-only brokerage positions via SnapTrade.
//
// Secrets (set with `supabase secrets set`):
//   SNAPTRADE_CLIENT_ID, SNAPTRADE_CONSUMER_KEY   SnapTrade API credentials (never sent to the browser)
//   BROKER_OWNER_EMAILS                           comma-separated login emails allowed to use the
//                                                 personal API key directly (no SnapTrade user needed)
//
// Every caller must be signed in. A user sees data only through (a) their own saved SnapTrade user
// (table br_snaptrade_users, service-role only) or (b) the personal API key when their email is an owner.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { env, json, preflight, requireUser } from "../_shared/common.ts";
import {
  asList,
  maskUserId,
  MIN_FETCH_VALUE,
  normalizeAccount,
  normalizeConnection,
  normalizePosition,
  signRequest,
  type NormalizedAccount,
  type NormalizedConnection,
  type SnapTradeUser,
} from "../_shared/snaptradeCore.ts";

class SnapTradeError extends Error {
  constructor(public status: number, message: string, public retryAfterSeconds: number | null = null) {
    super(message);
  }
}

type Access =
  | { mode: "user"; user: SnapTradeUser }
  | { mode: "personal" }
  | { mode: "none" };

type Portfolio = {
  fetchedAt: string;
  accounts: NormalizedAccount[];
  connections: NormalizedConnection[];
  /** Set when the user is about to link another brokerage, so the next sync may skip the minimum interval. */
  syncUnlocked?: boolean;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function configured() {
  return Boolean(env("SNAPTRADE_CLIENT_ID") && env("SNAPTRADE_CONSUMER_KEY"));
}

function describeError(payload: unknown): string {
  const body = payload as { detail?: unknown; message?: unknown } | string | null;
  const text =
    typeof body === "string"
      ? body
      : typeof body?.detail === "string"
        ? body.detail
        : typeof body?.message === "string"
          ? body.message
          : "SnapTrade request failed";
  return text.slice(0, 200);
}

async function snaptrade(
  method: "GET" | "POST" | "DELETE",
  path: string,
  options: { user?: SnapTradeUser | null; query?: Record<string, string>; body?: unknown } = {},
): Promise<unknown> {
  const clientId = env("SNAPTRADE_CLIENT_ID");
  const consumerKey = env("SNAPTRADE_CONSUMER_KEY");
  for (let attempt = 0; ; attempt++) {
    // Re-sign every attempt: the signature covers a fresh timestamp.
    const { url, init } = await signRequest({ clientId, consumerKey, method, path, ...options });
    const response = await fetch(url, init);
    if (response.status === 429 && attempt < 2) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    const text = await response.text();
    let payload: unknown = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = text;
    }
    if (!response.ok) {
      const retryAfter = Number(response.headers.get("retry-after"));
      throw new SnapTradeError(
        response.status,
        describeError(payload),
        response.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : null,
      );
    }
    return payload;
  }
}

function adminClient(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function ownerEmails(): string[] {
  return env("BROKER_OWNER_EMAILS")
    .toLowerCase()
    .split(",")
    .map((email) => email.trim())
    .filter(Boolean);
}

async function resolveAccess(
  admin: SupabaseClient,
  user: { id: string; email?: string | null },
): Promise<Access | { error: "schema_missing" }> {
  const { data, error } = await admin
    .from("br_snaptrade_users")
    .select("snaptrade_user_id,snaptrade_user_secret")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) {
    // 42P01 = undefined_table: Design/supabase/broker-schema.sql has not been run yet.
    return error.code === "42P01" || error.code === "PGRST205" ? { error: "schema_missing" } : { mode: "none" };
  }
  if (data) {
    return { mode: "user", user: { userId: data.snaptrade_user_id, userSecret: data.snaptrade_user_secret } };
  }
  if (user.email && ownerEmails().includes(user.email.toLowerCase())) return { mode: "personal" };
  return { mode: "none" };
}

const snapUser = (access: Access) => (access.mode === "user" ? access.user : null);

async function listConnections(access: Access): Promise<NormalizedConnection[]> {
  return asList(await snaptrade("GET", "/authorizations", { user: snapUser(access) })).map(normalizeConnection);
}

async function loadPortfolio(access: Access, previous: Portfolio | null): Promise<Portfolio> {
  const user = snapUser(access);
  const [accountsRaw, connections] = await Promise.all([
    snaptrade("GET", "/accounts/all", { user }),
    listConnections(access),
  ]);
  const brokerByConnection = new Map(connections.map((connection) => [connection.id, connection.name]));
  const accounts = asList(accountsRaw).map((raw) => normalizeAccount(raw, brokerByConnection));

  await Promise.all(
    accounts.map(async (account) => {
      if (account.netValue < MIN_FETCH_VALUE) {
        account.skipped = true;
        return;
      }
      try {
        const raw = await snaptrade("GET", `/accounts/${encodeURIComponent(account.id)}/positions/all`, { user });
        account.positions = asList(raw).map(normalizePosition);
      } catch {
        // Keep this account's last saved positions rather than wiping them with an empty list.
        account.error = "positions_unavailable";
        account.positions = previous?.accounts.find((saved) => saved.id === account.id)?.positions ?? [];
      }
    }),
  );
  return { fetchedAt: new Date().toISOString(), accounts, connections };
}

type SavedSnapshot = { portfolio: Portfolio; fetchedAtMs: number };

/** Returns null when nothing is saved, or `schema_missing` when broker-schema.sql has not been run. */
async function readSnapshot(admin: SupabaseClient, userId: string): Promise<SavedSnapshot | null | "schema_missing"> {
  const { data, error } = await admin
    .from("br_portfolio_snapshots")
    .select("payload,fetched_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return error.code === "42P01" || error.code === "PGRST205" ? "schema_missing" : null;
  return data ? { portfolio: data.payload as Portfolio, fetchedAtMs: Date.parse(data.fetched_at) } : null;
}

async function writeSnapshot(admin: SupabaseClient, userId: string, portfolio: Portfolio): Promise<boolean> {
  const { error } = await admin
    .from("br_portfolio_snapshots")
    .upsert({ user_id: userId, payload: portfolio, fetched_at: portfolio.fetchedAt });
  if (error) console.error("snapshot save failed", error.code);
  return !error;
}

/** Saved positions belong to one SnapTrade identity, so drop them whenever that identity changes. */
async function clearSnapshot(admin: SupabaseClient, userId: string) {
  const { error } = await admin.from("br_portfolio_snapshots").delete().eq("user_id", userId);
  if (error) console.error("snapshot clear failed", error.code);
}

// SnapTrade asks for no more than one poll per account every 10 minutes. Every sync pulls each account once, so
// the minimum gap per user is also the gap per account. Until it passes, a sync returns the saved copy.
// BROKER_MIN_SYNC_SECONDS can lower it (for testing) but never below 15 seconds.
const SYNC_MIN_INTERVAL_MS = Math.max(15, Number(env("BROKER_MIN_SYNC_SECONDS", "600")) || 600) * 1000;

function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" || url.protocol === "com.traderotto.app:"
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

async function statusBody(access: Access) {
  let connections: NormalizedConnection[] = [];
  let error: string | null = null;
  if (access.mode !== "none") {
    try {
      connections = await listConnections(access);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "Could not reach SnapTrade.";
    }
  }
  return {
    configured: true,
    mode: access.mode,
    userId: access.mode === "user" ? maskUserId(access.user.userId) : null,
    connections,
    error,
  };
}

Deno.serve(async (request) => {
  const early = preflight(request);
  if (early) return early;

  const auth = await requireUser(request);
  if (!auth.ok) return auth.response;
  const { user } = auth;

  const url = new URL(request.url);
  const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
  const action = String(request.method === "POST" ? (body.action ?? "") : (url.searchParams.get("action") ?? "portfolio"));

  if (!configured()) {
    return action === "status"
      ? json({ configured: false, mode: "none", userId: null, connections: [], error: null })
      : json({ error: "not_configured" }, 503);
  }

  const admin = adminClient();
  const resolved = await resolveAccess(admin, user);
  if ("error" in resolved) return json({ error: resolved.error }, 500);
  const access = resolved;

  try {
    if (request.method === "GET") {
      if (action === "status") return json(await statusBody(access));
      return json({ error: "unknown_action" }, 400);
    }

    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);

    if (action === "sync") {
      if (access.mode === "none") return json({ error: "not_connected" }, 409);
      const saved = await readSnapshot(admin, user.id);
      if (saved === "schema_missing") return json({ error: "schema_missing" }, 500);
      if (saved && !saved.portfolio.syncUnlocked && Date.now() - saved.fetchedAtMs < SYNC_MIN_INTERVAL_MS) {
        return json({
          ...saved.portfolio,
          throttled: true,
          nextSyncAt: new Date(saved.fetchedAtMs + SYNC_MIN_INTERVAL_MS).toISOString(),
        });
      }

      const portfolio = await loadPortfolio(access, saved?.portfolio ?? null);
      await writeSnapshot(admin, user.id, portfolio);
      return json({ ...portfolio, throttled: false, nextSyncAt: new Date(Date.now() + SYNC_MIN_INTERVAL_MS).toISOString() });
    }

    if (action === "connect") {
      if (access.mode === "none") return json({ error: "not_connected" }, 409);
      const payload = (await snaptrade("POST", "/snapTrade/login", {
        user: snapUser(access),
        body: { connectionType: "read", customRedirect: safeRedirect(body.redirect) },
      })) as { redirectURI?: string };
      if (!payload?.redirectURI) return json({ error: "snaptrade_failed", message: "No connection link returned." }, 502);
      // Linking another brokerage changes what a sync returns, so allow the next sync immediately.
      const current = await readSnapshot(admin, user.id);
      if (current && current !== "schema_missing") {
        await writeSnapshot(admin, user.id, { ...current.portfolio, syncUnlocked: true });
      }
      return json({ redirectUrl: payload.redirectURI });
    }

    if (action === "register") {
      if (access.mode === "user") return json({ error: "already_connected" }, 409);
      const registered = (await snaptrade("POST", "/snapTrade/registerUser", { body: { userId: user.id } })) as {
        userId?: string;
        userSecret?: string;
      };
      if (!registered?.userId || !registered?.userSecret) {
        return json({ error: "snaptrade_failed", message: "SnapTrade did not return a user." }, 502);
      }
      const { error } = await admin.from("br_snaptrade_users").upsert({
        user_id: user.id,
        snaptrade_user_id: registered.userId,
        snaptrade_user_secret: registered.userSecret,
      });
      if (error) return json({ error: "save_failed" }, 500);
      await clearSnapshot(admin, user.id);
      return json(await statusBody({ mode: "user", user: { userId: registered.userId, userSecret: registered.userSecret } }));
    }

    if (action === "saveCredentials") {
      const userId = typeof body.userId === "string" ? body.userId.trim() : "";
      const userSecret = typeof body.userSecret === "string" ? body.userSecret.trim() : "";
      if (!userId || !userSecret || userId.length > 200 || userSecret.length > 400) {
        return json({ error: "invalid_input" }, 400);
      }
      // Prove the pair works before storing it.
      try {
        await listConnections({ mode: "user", user: { userId, userSecret } });
      } catch (cause) {
        return json(
          { error: "invalid_credentials", message: cause instanceof Error ? cause.message : "SnapTrade rejected them." },
          400,
        );
      }
      const { error } = await admin.from("br_snaptrade_users").upsert({
        user_id: user.id,
        snaptrade_user_id: userId,
        snaptrade_user_secret: userSecret,
      });
      if (error) return json({ error: "save_failed" }, 500);
      await clearSnapshot(admin, user.id);
      return json(await statusBody({ mode: "user", user: { userId, userSecret } }));
    }

    if (action === "removeCredentials") {
      const { error } = await admin.from("br_snaptrade_users").delete().eq("user_id", user.id);
      if (error) return json({ error: "save_failed" }, 500);
      await clearSnapshot(admin, user.id);
      const fallback = await resolveAccess(admin, user);
      return json(await statusBody("error" in fallback ? { mode: "none" } : fallback));
    }

    return json({ error: "unknown_action" }, 400);
  } catch (cause) {
    if (cause instanceof SnapTradeError) {
      if (cause.status === 429) {
        const wait = cause.retryAfterSeconds ?? 60;
        return json(
          { error: "rate_limited", retryAfterSeconds: wait, message: `SnapTrade is busy. Try again in ${wait}s.` },
          429,
        );
      }
      return json({ error: "snaptrade_failed", status: cause.status, message: cause.message }, 502);
    }
    return json({ error: "broker_failed", message: cause instanceof Error ? cause.message : "Unexpected error." }, 500);
  }
});
