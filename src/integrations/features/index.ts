// Which features may call a paid provider (LLM, ElevenLabs, Linkup) on this
// server. A provider key alone no longer turns a feature on: the feature must
// also be listed here. A feature that is off uses its offline fallback (the
// scripted owl, the mock draft, the mock voice memory) or hides its button.
//
//   LIVE_FEATURES = ask,ask-voice,...   (comma list) | all | none
//
// Not set: none in a production build (Lukas, 2026-12-03: the live site spends
// no credits; the owl gives its scripted, cited answers), every feature in
// `next dev`.

export const LIVE_FEATURES = [
  /** Ask the owl: AI summary of the cited claims (LLM). */
  "ask",
  /** Ask the owl: "read more" web links (Linkup), one search per question. */
  "ask-links",
  /** Ask the owl by voice: speech to text (ElevenLabs Scribe). */
  "ask-voice",
  /** Contributor studio: AI draft of claims and a quiz (LLM, OrcaRouter). */
  "ingest-ai",
  /** Contributor studio: source suggestions (Linkup). */
  "research",
  /** Curator memories: transcription and dubbing (ElevenLabs). */
  "voice-memory",
] as const;

export type LiveFeature = (typeof LIVE_FEATURES)[number];

/** On in a production build when LIVE_FEATURES is not set. */
export const PRODUCTION_DEFAULT: readonly LiveFeature[] = [];

type Env = Record<string, string | undefined>;

/** The features that are on. Unknown names are ignored. */
export function liveFeatures(env: Env = process.env): Set<LiveFeature> {
  const raw = env.LIVE_FEATURES?.trim().toLowerCase();
  if (raw === undefined || raw === "")
    return new Set(
      env.NODE_ENV === "production" ? PRODUCTION_DEFAULT : LIVE_FEATURES,
    );
  if (raw === "all") return new Set(LIVE_FEATURES);
  const names = raw.split(",").map((s) => s.trim());
  return new Set(LIVE_FEATURES.filter((f) => names.includes(f)));
}

export const featureOn = (f: LiveFeature, env: Env = process.env) =>
  liveFeatures(env).has(f);
