import { env } from "@/lib/env.server";

/**
 * OpenAI-compatible chat providers for TeliTol AI, in the order we try them.
 * Free tiers first: Groq (console.groq.com) and Google AI Studio (Gemini).
 * Any provider whose key is set joins the chain; if one fails or is rate
 * limited, the next one answers. Model ids can be overridden per provider.
 */
type Provider = {
  name: string;
  keyEnv: string;
  modelEnv: string;
  defaultModel: string;
  /** A model that can look at photos, or null when this provider can't. */
  visionModelEnv: string;
  visionDefault: string | null;
  endpoint: string;
};

const PROVIDERS: Provider[] = [
  {
    name: "groq",
    keyEnv: "GROQ_API_KEY",
    modelEnv: "GROQ_MODEL",
    // llama-3.3-70b-versatile was shut down on 2026-08-16.
    defaultModel: "openai/gpt-oss-120b",
    visionModelEnv: "GROQ_VISION_MODEL",
    visionDefault: "qwen/qwen3.6-27b",
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
  },
  {
    name: "gemini",
    keyEnv: "GEMINI_API_KEY",
    modelEnv: "GEMINI_MODEL",
    // 2.5 models only serve keys that used them before; new keys need 3.x.
    defaultModel: "gemini-3.8-flash",
    visionModelEnv: "GEMINI_VISION_MODEL",
    visionDefault: "gemini-3.8-flash",
    endpoint:
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  },
  {
    name: "openai",
    keyEnv: "OPENAI_API_KEY",
    modelEnv: "OPENAI_MODEL",
    defaultModel: "gpt-4.1-mini",
    visionModelEnv: "OPENAI_VISION_MODEL",
    visionDefault: "gpt-4.1-mini",
    endpoint: "https://api.openai.com/v1/chat/completions",
  },
  {
    name: "xai",
    keyEnv: "XAI_API_KEY",
    modelEnv: "XAI_MODEL",
    defaultModel: "grok-3-mini",
    visionModelEnv: "XAI_VISION_MODEL",
    visionDefault: null,
    endpoint: "https://api.x.ai/v1/chat/completions",
  },
];

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
};

export const NO_VISION_ERROR =
  "TeliTol AI can't look at photos yet. Add GROQ_API_KEY or GEMINI_API_KEY to the server environment.";

/** Hide a reasoning model's thinking if it comes back in the answer. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*?<\/think>/i, "").trim();
}
export type CompletionResult =
  { ok: true; text: string } | { ok: false; error: string };

export const NO_PROVIDER_ERROR =
  "AI isn't set up yet. Add GROQ_API_KEY (free at console.groq.com) or GEMINI_API_KEY (free at aistudio.google.com) to the server environment.";

/** Configured providers, in fallback order. */
export function configuredProviders(vision = false): (Provider & {
  apiKey: string;
  model: string;
})[] {
  return PROVIDERS.flatMap((provider) => {
    const apiKey = env(provider.keyEnv);
    if (!apiKey) return [];
    const model = vision
      ? (env(provider.visionModelEnv) ?? provider.visionDefault)
      : (env(provider.modelEnv) ?? provider.defaultModel);
    if (!model) return [];
    return [{ ...provider, apiKey, model }];
  });
}

/** Ask each configured provider in turn until one answers. */
export async function complete(
  messages: ChatMessage[],
  options: { vision?: boolean } = {},
): Promise<CompletionResult> {
  const vision = options.vision === true;
  const providers = configuredProviders(vision);
  if (providers.length === 0) {
    if (vision && configuredProviders().length > 0) return { ok: false, error: NO_VISION_ERROR };
    return { ok: false, error: NO_PROVIDER_ERROR };
  }

  for (const provider of providers) {
    try {
      const res = await fetch(provider.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${provider.apiKey}`,
        },
        signal: AbortSignal.timeout(vision ? 40_000 : 25_000),
        body: JSON.stringify({
          model: provider.model,
          // Reasoning models spend part of this budget thinking before they answer.
          max_tokens: 2000,
          temperature: 0.6,
          messages,
        }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        console.error(
          `[ai] ${provider.name} returned ${res.status}:`,
          detail.slice(0, 300),
        );
        continue;
      }
      const body = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = stripThinking(body.choices?.[0]?.message?.content ?? "");
      if (text) return { ok: true, text: text.slice(0, 4000) };
      console.error(`[ai] ${provider.name} returned an empty answer`);
    } catch (error) {
      console.error(
        `[ai] ${provider.name} failed:`,
        error instanceof Error ? error.message : "unknown",
      );
    }
  }
  return {
    ok: false,
    error: "AI couldn't answer just now. Try again in a moment.",
  };
}
