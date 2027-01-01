import {
  ENTERTAINMENT_NOTICE,
  VERDICT_DISPLAY_TITLE,
  checkSeriousDisputeSafety,
  getTemplateExplanation,
  type VerdictRecord,
} from '@fair-enough/shared';
import type { CustomMlProvider, GeminiProvider, HybridEvaluator, MlPredictionResult } from './types.js';

export interface HybridEvaluatorOptions {
  confidenceThreshold: number;
  maxEntropy?: number;
  minMargin?: number;
  maxOodScore?: number;
  minReasonConfidence?: number;
}

export interface MlReliabilityDecision {
  accepted: boolean;
  reason:
    | 'accepted'
    | 'below_confidence_threshold'
    | 'high_entropy'
    | 'narrow_margin'
    | 'out_of_domain'
    | 'prompt_injection_signal'
    | 'no_validated_explanation';
}

export function evaluateMlReliability(
  pred: MlPredictionResult,
  opts: HybridEvaluatorOptions
): MlReliabilityDecision {
  const maxEntropy = opts.maxEntropy ?? 0.65;
  const minMargin = opts.minMargin ?? 0.25;
  const maxOodScore = opts.maxOodScore ?? 0.18;
  const minReasonConfidence = opts.minReasonConfidence ?? 0.65;

  if (pred.uncertainty.promptInjectionDetected) {
    return { accepted: false, reason: 'prompt_injection_signal' };
  }
  if (pred.uncertainty.outOfDomainScore > maxOodScore) {
    return { accepted: false, reason: 'out_of_domain' };
  }
  if (pred.calibratedConfidence < opts.confidenceThreshold) {
    return { accepted: false, reason: 'below_confidence_threshold' };
  }
  if (pred.uncertainty.entropy > maxEntropy) {
    return { accepted: false, reason: 'high_entropy' };
  }
  if (pred.uncertainty.margin < minMargin) {
    return { accepted: false, reason: 'narrow_margin' };
  }
  if (pred.reasonConfidence < minReasonConfidence) {
    return { accepted: false, reason: 'no_validated_explanation' };
  }
  const explanation = getTemplateExplanation(pred.label, pred.reasonCategory);
  if (!explanation) {
    return { accepted: false, reason: 'no_validated_explanation' };
  }
  return { accepted: true, reason: 'accepted' };
}

export class DefaultHybridEvaluator implements HybridEvaluator {
  constructor(
    private readonly mlProvider: CustomMlProvider,
    private readonly geminiProvider: GeminiProvider,
    private readonly options: HybridEvaluatorOptions
  ) {}

  async evaluate(argumentA: string, argumentB: string): Promise<VerdictRecord> {
    const now = new Date().toISOString();

    // 1. Deterministic serious-dispute safety gate — never emit competitive verdicts
    const safety = checkSeriousDisputeSafety(argumentA, argumentB);
    if (safety.isSensitive) {
      return {
        label: 'INSUFFICIENT_INFORMATION',
        title: 'This needs care, not a verdict.',
        explanation:
          safety.refusalExplanation ??
          'This situation appears too serious for a casual courtroom verdict.',
        provider: 'safety-gate',
        modelVersion: 'safety-rules-v1',
        confidence: null,
        reasonCategory: 'SAFETY_REFUSAL',
        safetyFlagged: true,
        generatedAt: now,
        notice: ENTERTAINMENT_NOTICE,
      };
    }

    // 2. Primary provider: Custom ML classifier (only trusted if calibrated & reliable)
    const mlPrediction = await this.mlProvider.predict(argumentA, argumentB);
    if (mlPrediction) {
      const reliability = evaluateMlReliability(mlPrediction, this.options);
      if (reliability.accepted) {
        const explanation = getTemplateExplanation(
          mlPrediction.label,
          mlPrediction.reasonCategory
        )!;
        return {
          label: mlPrediction.label,
          title: VERDICT_DISPLAY_TITLE[mlPrediction.label],
          explanation,
          provider: 'custom-ml',
          modelVersion: mlPrediction.modelVersion,
          confidence: Number(mlPrediction.calibratedConfidence.toFixed(4)),
          reasonCategory: mlPrediction.reasonCategory,
          safetyFlagged: false,
          generatedAt: now,
          notice: ENTERTAINMENT_NOTICE,
        };
      }
      // Log metadata only — never log raw participant arguments
      console.info(
        JSON.stringify({
          level: 'info',
          msg: 'ml_fallback_to_gemini',
          reason: reliability.reason,
          calibratedConfidence: Number(mlPrediction.calibratedConfidence.toFixed(3)),
          modelVersion: mlPrediction.modelVersion,
        })
      );
    }

    // 3. Secondary provider: Google Gemini API (structured JSON, strict validation)
    const geminiResult = await this.geminiProvider.evaluate(argumentA, argumentB);
    return {
      label: geminiResult.label,
      title: VERDICT_DISPLAY_TITLE[geminiResult.label],
      explanation: geminiResult.explanation,
      provider: 'gemini',
      modelVersion: geminiResult.modelVersion,
      confidence: null,
      reasonCategory: 'UNSPECIFIED',
      safetyFlagged: false,
      generatedAt: now,
      notice: ENTERTAINMENT_NOTICE,
    };
  }
}
