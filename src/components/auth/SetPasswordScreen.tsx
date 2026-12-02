"use client";

import { useState } from "react";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { useAuth } from "@/hooks/useAuth";

/** Shown after the user opens a password-reset email link. */
export function SetPasswordScreen() {
  const { error, updatePassword, cancelRecovery } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  const mismatch = confirm.length > 0 && password !== confirm;
  const ready = password.length >= 6 && password === confirm && !busy;

  return (
    <div className="flex min-h-screen justify-center bg-otto-bg text-otto-text">
      <div className="flex min-h-screen w-full max-w-[380px] flex-col px-6 pb-10 pt-20">
        <h1 className="mb-2 text-[25px] font-extrabold tracking-[-0.3px]">Set a new password</h1>
        <p className="mb-7 text-sm leading-snug text-otto-text-dim">
          Choose a new password for your account. You&rsquo;ll stay signed in afterwards.
        </p>
        <label className="mb-1.5 block text-xs font-medium text-otto-text-dim">New password</label>
        <PasswordInput
          value={password}
          onChange={setPassword}
          placeholder="At least 6 characters"
          autoComplete="new-password"
          className="mb-4"
        />
        <label className="mb-1.5 block text-xs font-medium text-otto-text-dim">Confirm password</label>
        <PasswordInput
          value={confirm}
          onChange={setConfirm}
          placeholder="Type it again"
          autoComplete="new-password"
          className="mb-2"
        />
        <div className="mb-4 h-4 text-xs text-otto-red">{mismatch ? "Passwords don’t match." : ""}</div>
        <button
          type="button"
          disabled={!ready}
          onClick={async () => {
            setBusy(true);
            await updatePassword(password);
            setBusy(false);
          }}
          className={`mb-2.5 w-full rounded-full py-3.5 text-[15px] font-bold ${
            ready ? "bg-otto-green text-black" : "bg-otto-surface text-otto-text-faint"
          }`}
        >
          {busy ? "Saving…" : "Save new password"}
        </button>
        <button
          type="button"
          onClick={() => void cancelRecovery()}
          className="w-full bg-transparent py-2 text-center text-[13.5px] text-otto-text-dim"
        >
          Cancel
        </button>
        {error && <div className="mt-4 text-center text-xs font-medium text-otto-red">{error}</div>}
      </div>
    </div>
  );
}
