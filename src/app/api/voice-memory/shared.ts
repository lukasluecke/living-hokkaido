// Request parsing for the voice-memory routes. Bounded sizes, zod at the edge.
import { z } from "zod";
import { MAX_MEMORY_AUDIO_BYTES } from "@/domain/voice-memory";
import type { VoiceMemoryProvider } from "@/domain/voice-memory";
import { CURATOR_NOTICE, curatorAccess } from "@/integrations/curator";
import { featureOn } from "@/integrations/features";
import {
  mockVoiceMemory,
  voiceMemoryProvider,
} from "@/integrations/voice-memory";

const lang = z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/);
const consent = z.enum(["pending", "granted", "declined", "withdrawn"]);

export const translateFields = z.object({
  sourceLang: lang,
  targetLang: lang,
  transcript: z.string().min(1).max(20_000),
  containsAinu: z.enum(["true", "false"]).transform((v) => v === "true"),
  translationConsent: consent,
  voiceCloneConsent: consent,
});

export function audioFrom(form: FormData): Blob | string {
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0)
    return "Attach an audio recording.";
  if (audio.size > MAX_MEMORY_AUDIO_BYTES)
    return "The recording is too large (25 MB maximum).";
  return audio;
}

export const bad = (notice: string, status = 400) =>
  Response.json({ mode: "unavailable", value: null, notice }, { status });

/**
 * Voice cloning is off on the server unless ALLOW_VOICE_CLONE=true (issue
 * 153). The spoken-consent clip is checked only in the browser, and there are
 * no stored consent records yet, so a form field alone must not turn it on.
 */
export const voiceCloneAllowed = (
  env: Record<string, string | undefined> = process.env,
) => env.ALLOW_VOICE_CLONE === "true";

/** A 401 response unless the caller has a curator session (issue 152). */
export async function curatorOnly(request: Request): Promise<Response | null> {
  const a = await curatorAccess(request);
  return a === "open" ? null : bad(CURATOR_NOTICE[a], 401);
}

/** The live provider only when "voice-memory" is in LIVE_FEATURES. */
export const memoryProvider = (): VoiceMemoryProvider =>
  featureOn("voice-memory") ? voiceMemoryProvider() : mockVoiceMemory;

export { lang };
