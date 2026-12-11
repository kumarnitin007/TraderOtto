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

const PARSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    series: { type: "string" },
    value: { type: "number" },
    value2: { type: ["number", "null"] },
    recordedAt: { type: "string" },
    confidence: { type: "number" },
  },
  required: ["series", "value", "value2", "recordedAt", "confidence"],
};

Deno.serve(async (request) => {
  const pre = preflight(request);
  if (pre) return pre;

  const started = Date.now();
  const auth = await requireUser(request);
  if (!auth.ok) return auth.response;

  if (!checkRateLimit(auth.user.id)) {
    return json({ error: "Rate limit exceeded (20/hour)." }, 429);
  }

  const apiKey = env("OPENAI_API_KEY");
  if (!apiKey) {
    return json({ error: "AI parsing is not configured on the server." }, 503);
  }
  const model = env("OPENAI_MODEL", "gpt-4o-mini");

  let body: { text?: string; seriesNames?: string[] };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  const text = String(body.text ?? "").trim().slice(0, 200);
  const seriesNames = Array.isArray(body.seriesNames)
    ? body.seriesNames.slice(0, 30).map((s) => String(s).slice(0, 60))
    : [];

  if (!text) return json({ error: "Text is required." }, 400);

  try {
    const res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        input: [
          {
            role: "system",
            content:
              "Extract a numeric reading from the user's short note. Match series to one of seriesNames. Return ISO-8601 recordedAt using the current date if relative. Output JSON only.",
          },
          {
            role: "user",
            content: JSON.stringify({
              text,
              seriesNames,
              now: new Date().toISOString(),
            }),
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "readings_parse",
            strict: true,
            schema: PARSE_SCHEMA,
          },
        },
      }),
    });
    if (!res.ok) throw new Error(`OpenAI error (${res.status})`);
    const payload = await res.json();
    const out =
      payload.output_text ??
      payload.output?.[0]?.content?.find((c: { type?: string }) => c.type === "output_text")
        ?.text;
    if (!out) throw new Error("Empty AI response");
    console.log(JSON.stringify({ route: "readings-parse", status: 200, ms: Date.now() - started }));
    return json(JSON.parse(out), 200);
  } catch (e) {
    console.log(JSON.stringify({ route: "readings-parse", status: 502, ms: Date.now() - started }));
    return json(
      { error: e instanceof Error ? e.message : "Could not parse reading." },
      502
    );
  }
});
