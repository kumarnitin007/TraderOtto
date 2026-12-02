"use client";

import { useState } from "react";
import { SettingsGroup } from "@/components/settings/SettingsPrimitives";
import { useBrokerPortfolio } from "@/hooks/useBrokerPortfolio";
import { useScreenOption } from "@/hooks/useScreenOption";
import { accountLabel } from "@/lib/brokerGroups";
import { MAX_NICKNAME_LENGTH, withNickname } from "@/lib/brokerNames";
import type { BrokerAccount } from "@/lib/brokerPortfolio";

function NameRow({ account, saved, onSave }: { account: BrokerAccount; saved: string; onSave: (name: string) => void }) {
  const [draft, setDraft] = useState(saved);
  const fetched = accountLabel(account);

  const commit = () => {
    if (draft.trim() === saved) return;
    onSave(draft);
  };

  return (
    <div className="px-3.5 py-3">
      <label className="block">
        <span className="block text-[13px] font-semibold text-otto-text">{fetched}</span>
        <span className="mb-1.5 block text-[11.5px] text-otto-text-faint">{account.name}</span>
        <input
          value={draft}
          maxLength={MAX_NICKNAME_LENGTH}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          placeholder={`Short name (shows "${fetched}" if blank)`}
          autoComplete="off"
          className="w-full rounded-xl border border-otto-divider bg-transparent px-3 py-2.5 text-[14px] outline-none focus:border-otto-text-dim"
        />
      </label>
    </div>
  );
}

/** Lets the user give each linked broker account a short name; blank keeps the name fetched from the broker. */
export function BrokerAccountNames() {
  const { data, loaded } = useBrokerPortfolio();
  const [nicknames, setNicknames] = useScreenOption("brokerNicknames");
  const accounts = data?.accounts ?? [];

  return (
    <SettingsGroup title="Account names">
      {!loaded ? (
        <p className="px-3.5 py-3 text-[13px] text-otto-text-faint">Loading…</p>
      ) : accounts.length === 0 ? (
        <p className="px-3.5 py-3 text-[13px] text-otto-text-faint">
          Accounts appear here after your first sync on the Brokers screen.
        </p>
      ) : (
        accounts.map((account, index) => (
          <div key={account.id}>
            {index > 0 && <div className="mx-3.5 border-t border-otto-divider" />}
            <NameRow
              account={account}
              saved={nicknames[account.id] ?? ""}
              onSave={(name) => setNicknames((current) => withNickname(current, account.id, name))}
            />
          </div>
        ))
      )}
    </SettingsGroup>
  );
}
