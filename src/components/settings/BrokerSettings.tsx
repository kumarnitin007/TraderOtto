"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Link2, Loader2, Plug, Unplug } from "lucide-react";
import { BrokerApiError, brokerApi, type BrokerStatus } from "@/lib/brokerApi";
import { BrokerAccountNames } from "@/components/settings/BrokerAccountNames";
import { SettingsGroup, SettingsInfoRow } from "@/components/settings/SettingsPrimitives";

/** Where SnapTrade sends the browser after the user finishes linking a brokerage. */
export const BROKER_RETURN_HASH = "#brokers";

const primaryButton =
  "flex w-full items-center justify-center gap-2 rounded-xl bg-otto-text px-4 py-3 text-[14px] font-semibold text-otto-bg disabled:opacity-60";
const secondaryButton =
  "flex w-full items-center justify-center gap-2 rounded-xl border border-otto-divider px-4 py-3 text-[14px] font-semibold text-otto-text-dim disabled:opacity-60";
const inputClass =
  "w-full rounded-xl border border-otto-divider bg-transparent px-3 py-2.5 text-[14px] outline-none focus:border-otto-text-dim";

const MODE_COPY = {
  user: "Your own SnapTrade profile",
  personal: "Owner access (server API key)",
  none: "Not connected",
} as const;

function describe(error: unknown): string {
  return error instanceof BrokerApiError || error instanceof Error ? error.message : "Something went wrong.";
}

export function BrokerSettings() {
  const [status, setStatus] = useState<BrokerStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [userId, setUserId] = useState("");
  const [userSecret, setUserSecret] = useState("");

  const refresh = useCallback(async () => {
    try {
      setStatus(await brokerApi.status());
      setError("");
    } catch (cause) {
      setError(describe(cause));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function run<T>(label: string, task: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setError("");
    setNotice("");
    try {
      return await task();
    } catch (cause) {
      setError(describe(cause));
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  async function openPortal() {
    const redirect = `${window.location.origin}/settings/${BROKER_RETURN_HASH}`;
    const { redirectUrl } = await brokerApi.connect(redirect);
    window.location.assign(redirectUrl);
  }

  const connect = () =>
    run("connect", async () => {
      await openPortal();
    });

  const createAndConnect = () =>
    run("register", async () => {
      await brokerApi.register();
      await openPortal();
    });

  const saveCredentials = () =>
    run("save", async () => {
      const next = await brokerApi.saveCredentials(userId, userSecret);
      setStatus(next);
      setUserId("");
      setUserSecret("");
      setShowManual(false);
      setNotice("SnapTrade user saved.");
    });

  const disconnect = () => {
    if (!window.confirm("Remove the SnapTrade user from Otto HQ? Your brokerage accounts stay connected in SnapTrade.")) {
      return;
    }
    void run("remove", async () => {
      const next = await brokerApi.removeCredentials();
      setStatus(next);
      setNotice("SnapTrade user removed.");
    });
  };

  if (!status) {
    return error ? (
      <p className="rounded-xl border border-otto-amber/30 bg-otto-amber-soft px-3 py-2.5 text-xs text-otto-amber">
        {error}
      </p>
    ) : (
      <p className="py-8 text-center text-sm text-otto-text-faint">Loading…</p>
    );
  }

  if (!status.configured) {
    return (
      <div className="rounded-2xl bg-otto-surface px-4 py-4 text-[13px] leading-relaxed text-otto-text-dim">
        <b className="block text-[14px] text-otto-text">Brokers aren&apos;t enabled on the server yet</b>
        The SnapTrade API keys must be added to the <code>broker-portfolio</code> Supabase function. See
        Design/BROKERS.md for the three commands.
      </div>
    );
  }

  const connected = status.mode !== "none";

  return (
    <div className="space-y-4">
      <p className="text-[13px] leading-relaxed text-otto-text-dim">
        Otto HQ reads your positions from Robinhood, Fidelity and other brokers through SnapTrade. It is read-only: it
        can never place trades or move money.
      </p>

      {(error || status.error) && (
        <p className="rounded-xl border border-otto-amber/30 bg-otto-amber-soft px-3 py-2.5 text-xs text-otto-amber">
          {error || status.error}
        </p>
      )}
      {notice && <p className="text-xs text-otto-green">{notice}</p>}

      <SettingsGroup title="Connection">
        <SettingsInfoRow icon={KeyRound} label="Access" detail={MODE_COPY[status.mode]} />
        {status.userId && (
          <>
            <div className="mx-3.5 border-t border-otto-divider" />
            <SettingsInfoRow icon={Plug} label="SnapTrade user" detail={status.userId} />
          </>
        )}
      </SettingsGroup>

      {connected && (
        <SettingsGroup title="Linked brokerages">
          {status.connections.length === 0 ? (
            <p className="px-3.5 py-3 text-[13px] text-otto-text-faint">No brokerage linked yet.</p>
          ) : (
            status.connections.map((connection, index) => (
              <div key={connection.id}>
                {index > 0 && <div className="mx-3.5 border-t border-otto-divider" />}
                <SettingsInfoRow
                  icon={Link2}
                  label={connection.name}
                  detail={connection.disabled ? "Needs reconnecting" : "Connected"}
                />
              </div>
            ))
          )}
        </SettingsGroup>
      )}

      {connected && <BrokerAccountNames />}

      {connected ? (
        <button type="button" onClick={() => void connect()} disabled={busy !== null} className={primaryButton}>
          {busy === "connect" ? <Loader2 size={16} className="animate-spin" /> : <Link2 size={16} />}
          {status.connections.length ? "Link another brokerage" : "Link a brokerage"}
        </button>
      ) : (
        <button type="button" onClick={() => void createAndConnect()} disabled={busy !== null} className={primaryButton}>
          {busy === "register" ? <Loader2 size={16} className="animate-spin" /> : <Link2 size={16} />}
          Set up &amp; link a brokerage
        </button>
      )}

      {status.mode !== "personal" && (
        <div>
          <button
            type="button"
            onClick={() => setShowManual((open) => !open)}
            className="text-[12.5px] font-semibold text-otto-text-dim underline-offset-2 hover:underline"
          >
            {showManual ? "Hide" : "I already have a SnapTrade user ID and secret"}
          </button>
          {showManual && (
            <div className="mt-3 space-y-2.5 rounded-2xl bg-otto-surface p-3.5">
              <label className="block text-[12px] font-semibold text-otto-text-dim">
                SnapTrade user ID
                <input
                  value={userId}
                  onChange={(event) => setUserId(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  className={`${inputClass} mt-1 font-normal`}
                />
              </label>
              <label className="block text-[12px] font-semibold text-otto-text-dim">
                User secret
                <input
                  type="password"
                  value={userSecret}
                  onChange={(event) => setUserSecret(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  className={`${inputClass} mt-1 font-normal`}
                />
              </label>
              <button
                type="button"
                onClick={() => void saveCredentials()}
                disabled={busy !== null || !userId.trim() || !userSecret.trim()}
                className={secondaryButton}
              >
                {busy === "save" && <Loader2 size={16} className="animate-spin" />}
                Verify &amp; save
              </button>
              <p className="text-[11.5px] leading-relaxed text-otto-text-faint">
                Checked against SnapTrade before saving, then stored server-side only. It is never sent back to this
                device.
              </p>
            </div>
          )}
        </div>
      )}

      {status.mode === "user" && (
        <button type="button" onClick={disconnect} disabled={busy !== null} className={secondaryButton}>
          {busy === "remove" ? <Loader2 size={16} className="animate-spin" /> : <Unplug size={16} />}
          Remove SnapTrade user
        </button>
      )}
    </div>
  );
}
