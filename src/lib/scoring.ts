import fs from "node:fs";
import {
  computeVisualReproducibilityHeuristic,
  pHashSimilarity,
} from "./image-tools";
import type { AppSettings, ExecutionMode, ReferenceAd } from "./types";

export interface CreativeScoreResult {
  reproducibilityScore: number;
  longevityScore?: number;
  qualityScore: number;
  scoreReason: string;
  provider: string;
}

export function computeDaysActive(adStartDate?: string): number | undefined {
  if (!adStartDate) return undefined;
  const parsed = Date.parse(adStartDate);
  if (Number.isNaN(parsed)) return undefined;
  const diffDays = Math.floor((Date.now() - parsed) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

export function computeLongevityScore(daysActive?: number): number | undefined {
  if (typeof daysActive !== "number" || daysActive < 0) return undefined;
  if (daysActive >= 90) return 10.0;
  if (daysActive >= 45) return 9.0;
  if (daysActive >= 30) return 8.2;
  if (daysActive >= 14) return 6.8;
  if (daysActive >= 7) return 5.5;
  return 4.0;
}

export function combineCreativeQualityScore(
  reproducibilityScore: number,
  daysActive?: number
): number {
  const longevity = computeLongevityScore(daysActive);
  if (longevity === undefined) {
    return Number(reproducibilityScore.toFixed(1));
  }
  return Number((reproducibilityScore * 0.65 + longevity * 0.35).toFixed(1));
}

export function findDuplicateReference(
  candidateHash: string,
  existingRefs: ReferenceAd[],
  threshold = 0.90
): { duplicateOf: ReferenceAd; similarity: number } | null {
  for (const ref of existingRefs) {
    const hashesToCompare = [
      ref.pHash,
      ...(ref.slides?.map((s) => s.pHash) ?? []),
    ].filter((h): h is string => Boolean(h));

    for (const existingHash of hashesToCompare) {
      const sim = pHashSimilarity(candidateHash, existingHash);
      if (sim >= threshold) {
        return { duplicateOf: ref, similarity: Number(sim.toFixed(3)) };
      }
    }
  }
  return null;
}

function parseScoreJson(raw: string): { score: number; reason: string } {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) {
    throw new Error("No JSON in VLM score response");
  }
  const obj = JSON.parse(candidate.slice(start, end + 1)) as {
    score?: unknown;
    reason?: unknown;
  };
  const num = Number(obj.score);
  if (Number.isNaN(num)) throw new Error("Invalid numeric score");
  return {
    score: Math.max(1, Math.min(10, Number(num.toFixed(1)))),
    reason:
      typeof obj.reason === "string" && obj.reason.trim()
        ? obj.reason.trim()
        : "Scored by VLM creative analyzer.",
  };
}

const VLM_SCORE_PROMPT = `Rate this reference advertisement from 1 to 10 on "Reproducibility" for a brand-swapping creative studio:
- High (8-10): clear layout hierarchy, readable text zones, clean product/subject framing, easily adapted to another brand without live-actor reshoots.
- Medium (5-7): moderate clutter or embedded scene text, adaptable with effort.
- Low (1-4): dense live-action scene, heavy baked-in distortion, or very hard to swap assets cleanly.
Return ONLY valid JSON: { "score": 8.5, "reason": "One concise sentence" }`;

export async function scoreReferenceCreative(options: {
  filePath: string;
  mimeType: string;
  settings: AppSettings;
  executionMode?: ExecutionMode;
  daysActive?: number;
}): Promise<CreativeScoreResult> {
  const mode = options.executionMode ?? options.settings.executionMode;
  const longevityScore = computeLongevityScore(options.daysActive);

  if (mode === "api" && options.settings.geminiApiKey.trim()) {
    try {
      const imgB64 = fs.readFileSync(options.filePath).toString("base64");
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        options.settings.geminiVisionModel
      )}:generateContent?key=${encodeURIComponent(options.settings.geminiApiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: VLM_SCORE_PROMPT },
                {
                  inline_data: {
                    mime_type: options.mimeType || "image/png",
                    data: imgB64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            response_mime_type: "application/json",
            temperature: 0.2,
          },
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const txt = json.candidates?.[0]?.content?.parts?.[0]?.text;
        if (txt) {
          const parsed = parseScoreJson(txt);
          return {
            reproducibilityScore: parsed.score,
            longevityScore,
            qualityScore: combineCreativeQualityScore(
              parsed.score,
              options.daysActive
            ),
            scoreReason: parsed.reason,
            provider: `api:${options.settings.geminiVisionModel}`,
          };
        }
      }
    } catch {
      // Fall back to visual heuristic below
    }
  } else if (mode === "local") {
    try {
      const imgB64 = fs.readFileSync(options.filePath).toString("base64");
      const endpoint = `${options.settings.localOllamaUrl.replace(
        /\/$/,
        ""
      )}/api/chat`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: options.settings.localVisionModel,
          stream: false,
          format: "json",
          messages: [
            {
              role: "user",
              content: VLM_SCORE_PROMPT,
              images: [imgB64],
            },
          ],
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { message?: { content?: string } };
        if (json.message?.content) {
          const parsed = parseScoreJson(json.message.content);
          return {
            reproducibilityScore: parsed.score,
            longevityScore,
            qualityScore: combineCreativeQualityScore(
              parsed.score,
              options.daysActive
            ),
            scoreReason: parsed.reason,
            provider: `local:ollama(${options.settings.localVisionModel})`,
          };
        }
      }
    } catch {
      // Fall back to visual heuristic below
    }
  }

  const heuristic = await computeVisualReproducibilityHeuristic(
    options.filePath
  );
  return {
    reproducibilityScore: heuristic.score,
    longevityScore,
    qualityScore: combineCreativeQualityScore(
      heuristic.score,
      options.daysActive
    ),
    scoreReason: heuristic.reason,
    provider: "local:visual-heuristic",
  };
}
