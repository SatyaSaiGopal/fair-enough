import type { ReasonCategory, VerdictLabel, VerdictRecord } from '@fair-enough/shared';

export interface MlUncertaintyIndicators {
  entropy: number;
  margin: number; // p_top1 - p_top2
  outOfDomainScore: number;
  promptInjectionDetected: boolean;
}

export interface MlPredictionResult {
  label: VerdictLabel;
  rawConfidence: number;
  calibratedConfidence: number;
  reasonCategory: ReasonCategory;
  reasonConfidence: number;
  uncertainty: MlUncertaintyIndicators;
  modelVersion: string;
}

export interface CustomMlProvider {
  readonly mode: 'onnx-local' | 'http-endpoint' | 'unconfigured';
  predict(argumentA: string, argumentB: string): Promise<MlPredictionResult | null>;
}

export interface GeminiEvaluationResult {
  label: VerdictLabel;
  explanation: string;
  modelVersion: string;
}

export interface GeminiProvider {
  readonly mode: 'configured' | 'unconfigured';
  evaluate(argumentA: string, argumentB: string): Promise<GeminiEvaluationResult>;
}

export interface HybridEvaluator {
  evaluate(argumentA: string, argumentB: string): Promise<VerdictRecord>;
}
