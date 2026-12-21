import type { AspectRatio } from '../types/studio';

// Transparent estimation rates modeled on Google Cloud / Vertex AI / TTS / Cloud Run pricing.
// Clearly labeled as Estimated Cost (not actual billed GCP invoice).
export const PRICING_RATES = {
  geminiInputPer1kTokensUsd: 0.00015,
  geminiOutputPer1kTokensUsd: 0.0006,
  ttsPer1kCharsUsd: 0.004,
  renderPerSecond1080pUsd: 0.0008, // Cloud Run Job CPU/RAM amortized per video-second
  renderResolutionMultiplier: {
    '16:9': 1.0,
    '9:16': 1.0,
    '1:1': 0.72,
  } as Record<AspectRatio, number>,
};

export function estimateTokensFromText(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateScriptGenerationCost(topicLength: number, targetDurationSec: number) {
  const inputTokens = Math.max(450, Math.ceil(topicLength / 3.5) + 420);
  const words = Math.round((targetDurationSec / 60) * 145);
  const outputTokens = Math.max(650, Math.round(words * 2.2));
  const usd =
    (inputTokens / 1000) * PRICING_RATES.geminiInputPer1kTokensUsd +
    (outputTokens / 1000) * PRICING_RATES.geminiOutputPer1kTokensUsd;
  return {
    inputTokens,
    outputTokens,
    estimatedCostUsd: Number(usd.toFixed(5)),
  };
}

export function estimateStoryboardCost(scriptText: string) {
  const inputTokens = estimateTokensFromText(scriptText) + 550;
  const outputTokens = Math.max(900, Math.round(inputTokens * 1.45));
  const usd =
    (inputTokens / 1000) * PRICING_RATES.geminiInputPer1kTokensUsd +
    (outputTokens / 1000) * PRICING_RATES.geminiOutputPer1kTokensUsd;
  return {
    inputTokens,
    outputTokens,
    estimatedCostUsd: Number(usd.toFixed(5)),
  };
}

export function estimateNarrationCost(totalChars: number) {
  const usd = (totalChars / 1000) * PRICING_RATES.ttsPer1kCharsUsd;
  return {
    characters: totalChars,
    estimatedCostUsd: Number(usd.toFixed(5)),
  };
}

export function estimateRenderCost(totalDurationSec: number, aspectRatio: AspectRatio) {
  const mult = PRICING_RATES.renderResolutionMultiplier[aspectRatio] ?? 1.0;
  const usd = totalDurationSec * PRICING_RATES.renderPerSecond1080pUsd * mult;
  return {
    durationSec: totalDurationSec,
    estimatedCostUsd: Number(Math.max(0.001, usd).toFixed(4)),
  };
}

export function formatUsd(amount: number): string {
  if (amount === 0) return '$0.00';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(3)}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}
