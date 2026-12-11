import { env, json, preflight, requireUser } from "../_shared/common.ts";

const RATE_LIMIT_MAX = 20;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const hits = (rateBuckets.get(userId) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) return false;
  hits.push(now);
  rateBuckets.set(userId, hits);
  return true;
}

const TRIGGERS = [
  "in_range",
  "above_range",
  "below_range",
  "back_in_range",
  "new_low",
  "new_high",
  "streak_in_range",
  "change_30d_up",
  "change_30d_down",
  "stale",
] as const;

const PERSONALIZE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    name: { type: "string" },
    unit: { type: "string" },
    decimals: { type: "integer" },
    range: {
      type: "object",
      additionalProperties: false,
      properties: {
        min: { type: "number" },
        max: { type: "number" },
        reason: { type: "string" },
      },
      required: ["min", "max", "reason"],
    },
    reminder: {
      type: "object",
      additionalProperties: false,
      properties: {
        cadence: { type: "string", enum: ["daily", "weekly", "monthly", "none"] },
        time: { type: "string" },
      },
      required: ["cadence", "time"],
    },
    suggestedPin: { type: "string", enum: ["pinned", "high", "normal"] },
    messages: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          trigger: { type: "string", enum: [...TRIGGERS] },
          text: { type: "string" },
        },
        required: ["trigger", "text"],
      },
    },
  },
  required: ["name", "unit", "decimals", "range", "reminder", "suggestedPin", "messages"],
};

const SYSTEM_PROMPT = `You are a setup assistant for a generic numeric tracking app.
Propose ranges only from what the user wrote or common reference values and say which in range.reason.
Never give medical, financial, or other advice. Never use words like "normal", "healthy", "dangerous", "should", or "recommend".
Messages must be neutral, descriptive, and <= 80 characters.
Output exactly 20 messages covering every trigger at least once.
Output JSON only.`;

async function callOpenAi(apiKey: string, model: string, userPrompt: string) {
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      input: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "readings_personalize",
          strict: true,
          schema: PERSONALIZE_SCHEMA,
        },
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI error (${res.status})`);
  }
  const payload = await res.json();
  const text =
    payload.output_text ??
    payload.output?.[0]?.content?.find((c: { type?: string }) => c.type === "output_text")
      ?.text;
  if (!text) throw new Error("Empty AI response");
  return JSON.parse(text);
}

Deno.serve(async (request) => {
  const pre = preflight(request);
  if (pre) return pre;

  const started = Date.now();
  const auth = await requireUser(request);
  if (!auth.ok) return auth.response;

  if (!checkRateLimit(auth.user.id)) {
    return json({ error: "Rate limit exceeded (20/hour). Set up manually instead." }, 429);
  }

  const apiKey = env("OPENAI_API_KEY");
  if (!apiKey) {
    return json({ error: "AI setup is not configured on the server." }, 503);
  }
  const model = env("OPENAI_MODEL", "gpt-4o-mini");

  let body: { name?: string; unit?: string; userText?: string; templateSlug?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  // Strictly allowlist only non-reading setup fields
  const name = String(body.name ?? "").trim().slice(0, 80);
  const unit = String(body.unit ?? "").trim().slice(0, 24);
  const userText = String(body.userText ?? "").trim().slice(0, 400);
  const templateSlug = body.templateSlug ? String(body.templateSlug).trim().slice(0, 40) : undefined;

  if (!name) return json({ error: "Series name is required." }, 400);

  const prompt = JSON.stringify({ name, unit, userText, templateSlug });

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await callOpenAi(apiKey, model, prompt);
      if (Array.isArray(result.messages)) {
        result.messages = result.messages.slice(0, 20).map((m: { trigger: string; text: string }) => ({
          trigger: m.trigger,
          text: String(m.text ?? "").trim().slice(0, 80),
        }));
      }
      console.log(JSON.stringify({ route: "readings-personalize", status: 200, ms: Date.now() - started }));
      return json(result, 200);
    } catch (e) {
      lastErr = e;
    }
  }

  console.log(JSON.stringify({ route: "readings-personalize", status: 502, ms: Date.now() - started }));
  return json(
    { error: lastErr instanceof Error ? lastErr.message : "AI setup failed." },
    502
  );
});
