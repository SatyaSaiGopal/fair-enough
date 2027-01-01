import fs from 'node:fs';
import path from 'node:path';
import {
  VERDICT_LABELS,
  REASON_CATEGORIES,
  detectPromptInjectionSignals,
  type ReasonCategory,
  type VerdictLabel,
} from '@fair-enough/shared';
import type { AppConfig } from '../config/env.js';
import type { CustomMlProvider, MlPredictionResult } from './types.js';

interface ModelMetadata {
  modelVersion: string;
  temperature: number;
  maxLength: number;
  labelMap: string[];
  reasonLabelMap?: string[];
  vocabFile?: string;
}

/**
 * Minimal WordPiece tokenizer supporting Hugging Face DistilBERT vocab.txt
 * so ONNX inference runs cleanly in Node.js without native Python dependencies.
 */
class SimpleWordPieceTokenizer {
  private readonly vocab: Map<string, number>;
  private readonly unkId: number;
  private readonly clsId: number;
  private readonly sepId: number;
  private readonly padId: number;

  constructor(vocabText: string) {
    this.vocab = new Map();
    const lines = vocabText.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const tok = lines[i];
      if (tok !== undefined && tok.length > 0) {
        this.vocab.set(tok, i);
      }
    }
    this.unkId = this.vocab.get('[UNK]') ?? 100;
    this.clsId = this.vocab.get('[CLS]') ?? 101;
    this.sepId = this.vocab.get('[SEP]') ?? 102;
    this.padId = this.vocab.get('[PAD]') ?? 0;
  }

  private basicTokenize(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/([^\p{L}\p{N}\s])/gu, ' $1 ')
      .split(/\s+/)
      .filter(Boolean);
  }

  private wordPiece(word: string): number[] {
    if (this.vocab.has(word)) return [this.vocab.get(word)!];
    const subIds: number[] = [];
    let start = 0;
    while (start < word.length) {
      let end = word.length;
      let matchedId: number | null = null;
      while (start < end) {
        const piece = start === 0 ? word.slice(start, end) : `##${word.slice(start, end)}`;
        const id = this.vocab.get(piece);
        if (id !== undefined) {
          matchedId = id;
          break;
        }
        end -= 1;
      }
      if (matchedId === null) return [this.unkId];
      subIds.push(matchedId);
      start = end;
    }
    return subIds;
  }

  encodePair(textA: string, textB: string, maxLength: number): {
    inputIds: BigInt64Array;
    attentionMask: BigInt64Array;
    unknownRatio: number;
  } {
    const budget = Math.max(8, maxLength - 3);
    const half = Math.floor(budget / 2);

    const idsA = this.basicTokenize(textA).flatMap((w) => this.wordPiece(w));
    const idsB = this.basicTokenize(textB).flatMap((w) => this.wordPiece(w));

    const truncA = idsA.slice(0, half);
    const truncB = idsB.slice(0, budget - truncA.length);
    const seq = [this.clsId, ...truncA, this.sepId, ...truncB, this.sepId];

    const unkCount = seq.filter((id) => id === this.unkId).length;
    const unknownRatio = seq.length > 0 ? unkCount / seq.length : 1;

    const inputIds = new BigInt64Array(maxLength);
    const attentionMask = new BigInt64Array(maxLength);
    for (let i = 0; i < maxLength; i++) {
      if (i < seq.length) {
        inputIds[i] = BigInt(seq[i]!);
        attentionMask[i] = 1n;
      } else {
        inputIds[i] = BigInt(this.padId);
        attentionMask[i] = 0n;
      }
    }
    return { inputIds, attentionMask, unknownRatio };
  }
}

function softmax(logits: number[]): number[] {
  const maxLogit = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - maxLogit));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => (sum > 0 ? e / sum : 1 / logits.length));
}

function entropy(probs: number[]): number {
  let h = 0;
  for (const p of probs) {
    if (p > 1e-12) h -= p * Math.log(p);
  }
  const maxH = Math.log(Math.max(2, probs.length));
  return Math.min(1, Math.max(0, h / maxH));
}

function top2Margin(probs: number[]): { topIdx: number; topProb: number; margin: number } {
  let topIdx = 0;
  let topProb = -1;
  let secondProb = -1;
  for (let i = 0; i < probs.length; i++) {
    const p = probs[i]!;
    if (p > topProb) {
      secondProb = topProb;
      topProb = p;
      topIdx = i;
    } else if (p > secondProb) {
      secondProb = p;
    }
  }
  return { topIdx, topProb, margin: Math.max(0, topProb - Math.max(0, secondProb)) };
}

function isVerdictLabel(v: string): v is VerdictLabel {
  return (VERDICT_LABELS as readonly string[]).includes(v);
}

function isReasonCategory(v: string): v is ReasonCategory {
  return (REASON_CATEGORIES as readonly string[]).includes(v);
}

/**
 * Local ONNX Runtime inference provider.
 * Reuses the initialized InferenceSession across requests in warm serverless instances.
 */
class OnnxLocalMlProvider implements CustomMlProvider {
  public readonly mode = 'onnx-local' as const;
  private sessionPromise: Promise<{
    ort: typeof import('onnxruntime-node');
    session: import('onnxruntime-node').InferenceSession;
    tokenizer: SimpleWordPieceTokenizer;
    meta: ModelMetadata;
  } | null> | null = null;

  constructor(
    private readonly modelPath: string,
    private readonly timeoutMs: number
  ) {}

  private async getSession() {
    if (!this.sessionPromise) {
      this.sessionPromise = (async () => {
        try {
          const resolvedModel = path.resolve(this.modelPath);
          if (!fs.existsSync(resolvedModel)) {
            return null;
          }
          const dir = path.dirname(resolvedModel);
          const metaPath = path.join(dir, 'model_config.json');
          const meta: ModelMetadata = fs.existsSync(metaPath)
            ? (JSON.parse(fs.readFileSync(metaPath, 'utf8')) as ModelMetadata)
            : {
                modelVersion: 'distilbert-onnx-local',
                temperature: 1.0,
                maxLength: 256,
                labelMap: [...VERDICT_LABELS],
                vocabFile: 'vocab.txt',
              };
          const vocabPath = path.join(dir, meta.vocabFile ?? 'vocab.txt');
          if (!fs.existsSync(vocabPath)) {
            return null;
          }
          const tokenizer = new SimpleWordPieceTokenizer(fs.readFileSync(vocabPath, 'utf8'));
          const ort = await import('onnxruntime-node');
          const session = await ort.InferenceSession.create(resolvedModel, {
            executionProviders: ['cpu'],
            graphOptimizationLevel: 'all',
          });
          return { ort, session, tokenizer, meta };
        } catch (err) {
          console.warn(
            JSON.stringify({
              level: 'warn',
              msg: 'onnx_model_load_failed',
              err: err instanceof Error ? err.message : 'unknown_error',
            })
          );
          this.sessionPromise = null;
          return null;
        }
      })();
    }
    return this.sessionPromise;
  }

  async predict(argumentA: string, argumentB: string): Promise<MlPredictionResult | null> {
    const loaded = await this.getSession();
    if (!loaded) return null;

    const run = async (): Promise<MlPredictionResult | null> => {
      const { ort, session, tokenizer, meta } = loaded;
      const encoded = tokenizer.encodePair(argumentA, argumentB, meta.maxLength);
      const feeds: Record<string, import('onnxruntime-node').Tensor> = {
        input_ids: new ort.Tensor('int64', encoded.inputIds, [1, meta.maxLength]),
        attention_mask: new ort.Tensor('int64', encoded.attentionMask, [1, meta.maxLength]),
      };

      const outputs = await session.run(feeds);
      const logitsTensor = outputs['logits'] ?? Object.values(outputs)[0];
      if (!logitsTensor) return null;

      const rawLogits = Array.from(logitsTensor.data as Float32Array);
      const rawProbs = softmax(rawLogits);
      const temp = Math.max(0.1, meta.temperature || 1.0);
      const calProbs = softmax(rawLogits.map((l) => l / temp));

      const rawTop = top2Margin(rawProbs);
      const calTop = top2Margin(calProbs);
      const labelCandidate = meta.labelMap[calTop.topIdx] ?? 'INSUFFICIENT_INFORMATION';
      const label: VerdictLabel = isVerdictLabel(labelCandidate)
        ? labelCandidate
        : 'INSUFFICIENT_INFORMATION';

      let reasonCategory: ReasonCategory = 'UNSPECIFIED';
      let reasonConfidence = 0;
      if (outputs['reason_logits'] && meta.reasonLabelMap?.length) {
        const rLogits = Array.from(outputs['reason_logits'].data as Float32Array);
        const rProbs = softmax(rLogits);
        const rTop = top2Margin(rProbs);
        const rc = meta.reasonLabelMap[rTop.topIdx];
        if (rc && isReasonCategory(rc)) {
          reasonCategory = rc;
          reasonConfidence = rTop.topProb;
        }
      }

      return {
        label,
        rawConfidence: rawTop.topProb,
        calibratedConfidence: calTop.topProb,
        reasonCategory,
        reasonConfidence,
        uncertainty: {
          entropy: entropy(calProbs),
          margin: calTop.margin,
          outOfDomainScore: encoded.unknownRatio,
          promptInjectionDetected:
            detectPromptInjectionSignals(argumentA) || detectPromptInjectionSignals(argumentB),
        },
        modelVersion: meta.modelVersion,
      };
    };

    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        run(),
        new Promise<null>((_, reject) => {
          timer = setTimeout(() => reject(new Error('ml_inference_timeout')), this.timeoutMs);
        }),
      ]);
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

/**
 * External HTTP inference endpoint provider (e.g. free CPU container host when
 * serverless bundle/memory limits preclude direct ONNX execution on Vercel).
 */
class HttpEndpointMlProvider implements CustomMlProvider {
  public readonly mode = 'http-endpoint' as const;

  constructor(
    private readonly url: string,
    private readonly apiKey: string | null,
    private readonly timeoutMs: number
  ) {}

  async predict(argumentA: string, argumentB: string): Promise<MlPredictionResult | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (this.apiKey) {
        headers['Authorization'] = `Bearer ${this.apiKey}`;
      }
      const res = await fetch(this.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ argument_a: argumentA, argument_b: argumentB }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        label?: string;
        rawConfidence?: number;
        calibratedConfidence?: number;
        reasonCategory?: string;
        reasonConfidence?: number;
        uncertainty?: Partial<MlPredictionResult['uncertainty']>;
        modelVersion?: string;
      };
      if (!data.label || !isVerdictLabel(data.label)) return null;
      const calibratedConfidence = Number(data.calibratedConfidence ?? 0);
      if (!Number.isFinite(calibratedConfidence) || calibratedConfidence < 0 || calibratedConfidence > 1) {
        return null;
      }
      return {
        label: data.label,
        rawConfidence: Number(data.rawConfidence ?? calibratedConfidence),
        calibratedConfidence,
        reasonCategory:
          data.reasonCategory && isReasonCategory(data.reasonCategory)
            ? data.reasonCategory
            : 'UNSPECIFIED',
        reasonConfidence: Number(data.reasonConfidence ?? 0),
        uncertainty: {
          entropy: Number(data.uncertainty?.entropy ?? 1),
          margin: Number(data.uncertainty?.margin ?? 0),
          outOfDomainScore: Number(data.uncertainty?.outOfDomainScore ?? 0),
          promptInjectionDetected:
            Boolean(data.uncertainty?.promptInjectionDetected) ||
            detectPromptInjectionSignals(argumentA) ||
            detectPromptInjectionSignals(argumentB),
        },
        modelVersion: data.modelVersion || 'external-ml',
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}

class UnconfiguredMlProvider implements CustomMlProvider {
  public readonly mode = 'unconfigured' as const;
  async predict(): Promise<null> {
    return null;
  }
}

export function createCustomMlProvider(config: AppConfig): CustomMlProvider {
  if (config.mlInferenceUrl) {
    return new HttpEndpointMlProvider(
      config.mlInferenceUrl,
      config.mlInferenceApiKey,
      config.mlTimeoutMs
    );
  }
  if (config.mlModelPath) {
    return new OnnxLocalMlProvider(config.mlModelPath, config.mlTimeoutMs);
  }
  return new UnconfiguredMlProvider();
}
