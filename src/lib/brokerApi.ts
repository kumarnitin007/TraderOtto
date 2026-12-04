import { authHeaders } from "@/lib/authHeaders";
import type { BrokerPortfolio } from "@/lib/brokerPortfolio";

export type BrokerConnection = {
  id: string;
  name: string;
  disabled: boolean;
};

/** `user` = this login has its own SnapTrade user, `personal` = owner API key, `none` = not connected. */
export type BrokerMode = "user" | "personal" | "none";

export type BrokerStatus = {
  configured: boolean;
  mode: BrokerMode;
  /** Masked SnapTrade user id, never the secret. */
  userId: string | null;
  connections: BrokerConnection[];
  error: string | null;
};

export class BrokerApiError extends Error {
  constructor(
    public code: string,
    message: string,
    /** For `rate_limited`: how long SnapTrade asked us to wait. */
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

const FRIENDLY: Record<string, string> = {
  not_configured: "Broker access is not set up on the server yet.",
  not_connected: "No brokerage is connected for this login.",
  schema_missing: "The broker database table is missing. Run Design/supabase/broker-schema.sql in Supabase.",
  invalid_credentials: "SnapTrade rejected that user ID and secret.",
  invalid_input: "Enter both the SnapTrade user ID and the user secret.",
  already_connected: "This login already has a SnapTrade user.",
  snaptrade_failed: "SnapTrade could not complete the request.",
  save_failed: "Could not save the change. Try again.",
};

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/broker${path}`, {
      cache: "no-store",
      ...init,
      headers: { "Content-Type": "application/json", ...(await authHeaders()), ...init?.headers },
    });
  } catch {
    throw new BrokerApiError("offline", "Could not reach the server. Check your connection and that the broker-portfolio function is deployed.");
  }
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    retryAfterSeconds?: number;
  };
  if (!response.ok) {
    const code = body.error ?? `http_${response.status}`;
    if (code === "rate_limited") {
      const wait = Number(body.retryAfterSeconds) > 0 ? Math.ceil(Number(body.retryAfterSeconds)) : 60;
      throw new BrokerApiError(code, `SnapTrade is busy. Try again in ${wait}s.`, wait);
    }
    const detail = body.message && code === "snaptrade_failed" ? ` ${body.message}` : "";
    throw new BrokerApiError(
      code,
      (response.status === 404
        ? "The broker-portfolio function is not deployed yet."
        : response.status === 401
          ? "Sign in again to use brokers."
          : (FRIENDLY[code] ?? body.message ?? `Request failed (${response.status}).`)) + detail,
    );
  }
  return body as T;
}

const post = <T>(action: string, extra: Record<string, unknown> = {}) =>
  call<T>("", { method: "POST", body: JSON.stringify({ action, ...extra }) });

export const brokerApi = {
  status: () => call<BrokerStatus>("?action=status"),
  /** Fetches fresh positions from the brokers, saves them, and returns them. */
  sync: () => post<BrokerPortfolio>("sync"),
  /** Returns a SnapTrade connection-portal URL to send the user to. */
  connect: (redirect: string) => post<{ redirectUrl: string }>("connect", { redirect }),
  /** Creates a fresh SnapTrade user for this login (commercial/multi-user flow). */
  register: () => post<BrokerStatus>("register"),
  saveCredentials: (userId: string, userSecret: string) => post<BrokerStatus>("saveCredentials", { userId, userSecret }),
  removeCredentials: () => post<BrokerStatus>("removeCredentials"),
};
