import { apiUrl } from "@/lib/apiUrl";
import { getSupabaseClient } from "@/lib/supabase";
import type {
  ReadingPinLevel,
  ReadingReminder,
  ReadingTrigger,
} from "@/types/readings";

export type PersonalizeProposal = {
  name: string;
  unit: string;
  decimals: number;
  range?: { min: number; max: number; reason: string };
  range2?: { min: number; max: number; reason: string };
  reminder?: ReadingReminder;
  suggestedPin?: ReadingPinLevel;
  messages: { trigger: ReadingTrigger; text: string }[];
};

export type ParsedNlReading = {
  series: string;
  value: number;
  value2?: number | null;
  recordedAt?: string;
  confidence?: number;
};

async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const client = getSupabaseClient();
  if (client) {
    const { data } = await client.auth.getSession();
    if (data.session?.access_token) {
      headers.Authorization = `Bearer ${data.session.access_token}`;
    }
  }
  return headers;
}

/**
 * Privacy guard: only sends name, unit, userText, and optional templateSlug.
 * Never includes readings, user IDs, or emails.
 */
export async function personalizeReadingSeries(input: {
  name: string;
  unit: string;
  userText: string;
  templateSlug?: string;
}): Promise<PersonalizeProposal> {
  const payload = {
    name: input.name.trim().slice(0, 80),
    unit: input.unit.trim().slice(0, 24),
    userText: input.userText.trim().slice(0, 400),
    ...(input.templateSlug ? { templateSlug: input.templateSlug } : {}),
  };

  const res = await fetch(apiUrl("/api/readings/personalize"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as PersonalizeProposal & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || "AI setup unavailable. You can set up manually.");
  }
  return data;
}

export async function parseNaturalLanguageReading(
  text: string,
  seriesNames: string[]
): Promise<ParsedNlReading> {
  const res = await fetch(apiUrl("/api/readings/parse"), {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({
      text: text.trim().slice(0, 200),
      seriesNames: seriesNames.slice(0, 30),
    }),
  });
  const data = (await res.json()) as ParsedNlReading & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || "Could not parse text.");
  }
  return data;
}
