"use client";

import { useState } from "react";
import { X } from "lucide-react";
import type { PersonalizeProposal } from "@/lib/readingsAi";

export type AiAcceptedSelection = {
  acceptRange: boolean;
  acceptReminder: boolean;
  acceptPin: boolean;
  acceptMessages: boolean;
};

export function AiReviewModal({
  open,
  userNote,
  proposal,
  templateRangeLabel,
  onClose,
  onEditManually,
  onAccept,
}: {
  open: boolean;
  userNote: string;
  proposal: PersonalizeProposal | null;
  templateRangeLabel?: string | null;
  onClose: () => void;
  onEditManually: () => void;
  onAccept: (selection: AiAcceptedSelection) => Promise<void>;
}) {
  const [acceptRange, setAcceptRange] = useState(true);
  const [acceptReminder, setAcceptReminder] = useState(true);
  const [acceptPin, setAcceptPin] = useState(true);
  const [acceptMessages, setAcceptMessages] = useState(true);
  const [saving, setSaving] = useState(false);

  if (!open || !proposal) return null;

  const hasRange = Boolean(proposal.range);
  const hasReminder = Boolean(
    proposal.reminder && proposal.reminder.cadence !== "none"
  );
  const hasPin = Boolean(proposal.suggestedPin);
  const hasMessages = proposal.messages.length > 0;

  const acceptedCount =
    (hasRange && acceptRange ? 1 : 0) +
    (hasReminder && acceptReminder ? 1 : 0) +
    (hasPin && acceptPin ? 1 : 0) +
    (hasMessages && acceptMessages ? 1 : 0);

  const sampleIn = proposal.messages.find((m) => m.trigger === "in_range");
  const sampleAbove = proposal.messages.find((m) => m.trigger === "above_range");

  async function handleConfirm() {
    setSaving(true);
    try {
      await onAccept({
        acceptRange: hasRange && acceptRange,
        acceptReminder: hasReminder && acceptReminder,
        acceptPin: hasPin && acceptPin,
        acceptMessages: hasMessages && acceptMessages,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Review your setup"
      onClick={onClose}
    >
      <div
        className="readings-root max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[28px] border border-[var(--rd-border-strong)] bg-[var(--rd-card)] p-5 shadow-2xl sm:rounded-[28px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">Review your setup</h2>
            <p className="text-xs text-[var(--rd-muted)]">
              Suggested from your note. Turn off anything you do not want.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--rd-border)] text-[var(--rd-muted)]"
          >
            <X size={18} />
          </button>
        </div>

        {userNote && (
          <div className="mb-3 rounded-2xl border border-[var(--rd-border)] bg-[var(--rd-bg)] p-3">
            <div className="text-[11px] text-[var(--rd-muted)]">Your note</div>
            <div className="mt-0.5 text-sm text-[var(--rd-text)]">{userNote}</div>
          </div>
        )}

        <div className="space-y-2 rounded-2xl border border-[var(--rd-border)] bg-[var(--rd-bg)] p-3">
          {hasRange && proposal.range && (
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1">
              <input
                type="checkbox"
                checked={acceptRange}
                onChange={(e) => setAcceptRange(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[var(--rd-accent)]"
              />
              <div>
                <div className="text-sm font-semibold">
                  Range {proposal.range.min}–{proposal.range.max} {proposal.unit}
                </div>
                <div className="text-xs text-[var(--rd-muted)]">
                  {templateRangeLabel
                    ? `Starting range was ${templateRangeLabel}`
                    : proposal.range.reason}
                </div>
              </div>
            </label>
          )}

          {hasReminder && proposal.reminder && (
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1">
              <input
                type="checkbox"
                checked={acceptReminder}
                onChange={(e) => setAcceptReminder(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[var(--rd-accent)]"
              />
              <div>
                <div className="text-sm font-semibold capitalize">
                  {proposal.reminder.cadence} reminder, {proposal.reminder.time}
                </div>
                <div className="text-xs text-[var(--rd-muted)]">
                  Adds to your Events
                </div>
              </div>
            </label>
          )}

          {hasPin && proposal.suggestedPin && (
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1">
              <input
                type="checkbox"
                checked={acceptPin}
                onChange={(e) => setAcceptPin(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[var(--rd-accent)]"
              />
              <div>
                <div className="text-sm font-semibold">Pin near the top</div>
                <div className="text-xs capitalize text-[var(--rd-muted)]">
                  Priority: {proposal.suggestedPin}
                </div>
              </div>
            </label>
          )}

          {hasMessages && (
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1">
              <input
                type="checkbox"
                checked={acceptMessages}
                onChange={(e) => setAcceptMessages(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[var(--rd-accent)]"
              />
              <div>
                <div className="text-sm font-semibold">
                  {proposal.messages.length} messages
                </div>
                <div className="text-xs text-[var(--rd-muted)]">
                  Replace the template ones for matching triggers
                </div>
              </div>
            </label>
          )}
        </div>

        {(sampleIn || sampleAbove) && (
          <div className="mt-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--rd-muted)]">
              Sample messages
            </div>
            {sampleIn && (
              <div className="rounded-xl bg-[var(--rd-accent-tint)] px-3 py-2 text-xs text-[var(--rd-accent)]">
                In range: {sampleIn.text}
              </div>
            )}
            {sampleAbove && (
              <div className="rounded-xl bg-[var(--rd-warn-tint)] px-3 py-2 text-xs text-[var(--rd-warn)]">
                Above range: {sampleAbove.text}
              </div>
            )}
          </div>
        )}

        <div className="mt-4 space-y-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleConfirm()}
            className="min-h-[48px] w-full rounded-full bg-[var(--rd-accent)] text-sm font-semibold text-[var(--rd-on-accent)] disabled:opacity-50"
          >
            {saving
              ? "Saving…"
              : acceptedCount === 0
                ? "Save without AI changes"
                : `Accept ${acceptedCount} ${acceptedCount === 1 ? "change" : "changes"}`}
          </button>
          <button
            type="button"
            onClick={onEditManually}
            className="min-h-[40px] w-full text-xs font-semibold text-[var(--rd-muted)] hover:text-[var(--rd-text)]"
          >
            Edit manually instead
          </button>
        </div>
      </div>
    </div>
  );
}
