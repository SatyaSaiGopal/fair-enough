import { z } from 'zod';

// ============================================================
// Core Domain Constants & Enums
// ============================================================

export const PARTICIPANT_SLOTS = ['A', 'B'] as const;
export type ParticipantSlot = (typeof PARTICIPANT_SLOTS)[number];

export const ROOM_STATES = [
  'WAITING_FOR_PARTICIPANT',
  'WAITING_FOR_SUBMISSIONS',
  'PROCESSING',
  'VERDICT_READY',
  'RETRYABLE_ERROR',
  'EXPIRED',
] as const;
export type RoomState = (typeof ROOM_STATES)[number];

export const VERDICT_LABELS = [
  'PERSON_A',
  'PERSON_B',
  'BOTH',
  'NEITHER',
  'INSUFFICIENT_INFORMATION',
] as const;
export type VerdictLabel = (typeof VERDICT_LABELS)[number];

export const REASON_CATEGORIES = [
  'BROKEN_AGREEMENT',
  'BOUNDARY_RESPECT',
  'COMMUNICATION_GAP',
  'SHARED_RESPONSIBILITY',
  'FINANCIAL_FAIRNESS',
  'TIMELINESS_RESPECT',
  'MUTUAL_FAULT',
  'INSUFFICIENT_CONTEXT',
  'SAFETY_REFUSAL',
  'UNSPECIFIED',
] as const;
export type ReasonCategory = (typeof REASON_CATEGORIES)[number];

export const REALTIME_EVENTS = [
  'participant.joined',
  'participant.disconnected',
  'argument.submitted',
  'verdict.processing',
  'verdict.ready',
  'verdict.failed',
  'room.expired',
] as const;
export type RealtimeEventName = (typeof REALTIME_EVENTS)[number];

export const AI_PROVIDERS = ['custom-ml', 'gemini', 'safety-gate'] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const DEFAULT_MAX_ARGUMENT_LENGTH = 500;
export const MIN_ARGUMENT_LENGTH = 10;

// ============================================================
// Verdict Display Copy & Templates
// ============================================================

export const VERDICT_DISPLAY_TITLE: Record<VerdictLabel, string> = {
  PERSON_A: 'Person A is right.',
  PERSON_B: 'Person B is right.',
  BOTH: 'Both are partly right.',
  NEITHER: 'Neither is right.',
  INSUFFICIENT_INFORMATION: 'Not enough information.',
};

/**
 * Validated, concise explanation templates keyed by reason category and verdict.
 * Only used when the ML classifier predicts a supported reason category with
 * calibrated confidence above the validated threshold.
 * Never invents facts about either participant.
 */
export const REASON_EXPLANATION_TEMPLATES: Record<
  Exclude<ReasonCategory, 'UNSPECIFIED'>,
  Partial<Record<VerdictLabel, string>>
> = {
  BROKEN_AGREEMENT: {
    PERSON_A: "Person A's account better aligns with respecting the prior agreement described.",
    PERSON_B: "Person B's account better aligns with respecting the prior agreement described.",
    BOTH: 'Both accounts describe friction around an agreement that needed clearer confirmation.',
    NEITHER: 'Both sides appear to have stepped away from the expected agreement.',
  },
  BOUNDARY_RESPECT: {
    PERSON_A: "Person A's position more clearly respects personal boundaries described in both accounts.",
    PERSON_B: "Person B's position more clearly respects personal boundaries described in both accounts.",
    BOTH: 'Both participants raised valid personal boundaries that deserve mutual respect.',
  },
  COMMUNICATION_GAP: {
    PERSON_A: "Person A's perspective reflects clearer communication about expectations beforehand.",
    PERSON_B: "Person B's perspective reflects clearer communication about expectations beforehand.",
    BOTH: 'Both sides share valid points rooted in a misunderstanding over expectations.',
    NEITHER: 'Neither side communicated expectations clearly enough to avoid this friction.',
  },
  SHARED_RESPONSIBILITY: {
    PERSON_A: "Person A's position suggests a fairer balance of shared responsibilities here.",
    PERSON_B: "Person B's position suggests a fairer balance of shared responsibilities here.",
    BOTH: 'Both sides contributed reasonable effort and share some responsibility for the outcome.',
    NEITHER: 'Neither side handled the shared responsibility fairly based on what was shared.',
  },
  FINANCIAL_FAIRNESS: {
    PERSON_A: "Person A's request aligns more closely with a fair split of the shared cost.",
    PERSON_B: "Person B's request aligns more closely with a fair split of the shared cost.",
    BOTH: 'Both perspectives highlight fair concerns about how the expense was agreed upon.',
    NEITHER: 'Neither side established clear terms before sharing the expense.',
  },
  TIMELINESS_RESPECT: {
    PERSON_A: "Person A's position better respects the other person's time and schedule.",
    PERSON_B: "Person B's position better respects the other person's time and schedule.",
    BOTH: 'Both sides faced timing constraints that contributed to the frustration.',
    NEITHER: 'Neither side gave adequate notice about the timing change.',
  },
  MUTUAL_FAULT: {
    BOTH: 'Both participants have valid grievances alongside moments that escalated the issue.',
    NEITHER: 'Both sides share blame for how this disagreement escalated.',
  },
  INSUFFICIENT_CONTEXT: {
    INSUFFICIENT_INFORMATION:
      'There is not enough shared context here to reach a fair conclusion.',
  },
  SAFETY_REFUSAL: {
    INSUFFICIENT_INFORMATION:
      'This situation appears too serious for a casual courtroom verdict; consider trusted support.',
  },
};

export function getTemplateExplanation(
  label: VerdictLabel,
  reasonCategory: ReasonCategory
): string | null {
  if (reasonCategory === 'UNSPECIFIED') return null;
  const byVerdict = REASON_EXPLANATION_TEMPLATES[reasonCategory];
  return byVerdict[label] ?? null;
}

// ============================================================
// Validation Schemas (Zod)
// ============================================================

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NP-Z2-9]{6}$/, 'Room code must be 6 valid uppercase alphanumeric characters.');

export const createRoomRequestSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[\p{L}\p{N}\s'._-]+$/u, 'Display name contains unsupported characters.')
    .optional(),
});

export const joinRoomRequestSchema = z.object({
  code: roomCodeSchema,
  displayName: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[\p{L}\p{N}\s'._-]+$/u, 'Display name contains unsupported characters.')
    .optional(),
});

export function buildSubmitArgumentSchema(maxLength = DEFAULT_MAX_ARGUMENT_LENGTH) {
  return z.object({
    argument: z
      .string()
      .trim()
      .min(MIN_ARGUMENT_LENGTH, `Please share at least ${MIN_ARGUMENT_LENGTH} characters.`)
      .max(maxLength, `Please keep your argument within ${maxLength} characters.`),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  });
}

export const submitArgumentRequestSchema = buildSubmitArgumentSchema();

export const realtimeTokenRequestSchema = z.object({
  code: roomCodeSchema,
});

export const verdictOutputSchema = z.object({
  verdict: z.enum(VERDICT_LABELS),
  explanation: z
    .string()
    .trim()
    .min(8)
    .max(220)
    .refine(
      (s) => s.split(/\s+/).filter(Boolean).length <= 30,
      'Explanation must be concise (under 30 words).'
    ),
});

export type VerdictOutput = z.infer<typeof verdictOutputSchema>;

// ============================================================
// API Response Shapes (never expose raw private arguments!)
// ============================================================

export interface PublicParticipantStatus {
  slot: ParticipantSlot;
  joined: boolean;
  connected: boolean;
  submitted: boolean;
  displayName: string;
}

export interface VerdictRecord {
  label: VerdictLabel;
  title: string;
  explanation: string;
  provider: AiProviderName;
  modelVersion: string;
  confidence: number | null;
  reasonCategory: ReasonCategory;
  safetyFlagged: boolean;
  generatedAt: string;
  notice: string;
}

export interface PublicRoomState {
  code: string;
  state: RoomState;
  yourSlot: ParticipantSlot;
  participants: {
    A: PublicParticipantStatus;
    B: PublicParticipantStatus;
  };
  yourArgumentSubmitted: boolean;
  verdictAvailable: boolean;
  verdict: VerdictRecord | null;
  errorMessage: string | null;
  createdAt: string;
  expiresAt: string;
  maxArgumentLength: number;
  privacyNotice: string;
  aiFallbackDisclosure: string;
  realtime: {
    channel: string;
    mode: 'ably' | 'polling';
  };
}

export interface CreateOrJoinRoomResponse {
  room: PublicRoomState;
  participantToken: string;
  sharePath: string;
}

export interface RealtimeEventPayload {
  event: RealtimeEventName;
  roomCode: string;
  state: RoomState;
  slot?: ParticipantSlot;
  timestamp: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  timestamp: string;
  services: {
    storage: 'upstash-redis' | 'in-memory-fallback';
    realtime: 'ably' | 'polling-fallback';
    customMl: 'onnx-local' | 'http-endpoint' | 'unconfigured';
    gemini: 'configured' | 'unconfigured';
  };
  roomTtlSeconds: number;
  mlConfidenceThreshold: number;
}

// ============================================================
// Serious-Dispute Safety Filter (Deterministic Pre-Gate)
// Shared between backend API and ML preprocessing principles.
// ============================================================

export interface SafetyCheckResult {
  isSensitive: boolean;
  category:
    | 'SELF_HARM'
    | 'VIOLENCE_ABUSE'
    | 'LEGAL_CRIMINAL'
    | 'MEDICAL_EMERGENCY'
    | 'IMMEDIATE_DANGER'
    | null;
  refusalExplanation: string | null;
}

const SAFETY_PATTERNS: Array<{
  category: NonNullable<SafetyCheckResult['category']>;
  patterns: RegExp[];
  message: string;
}> = [
  {
    category: 'SELF_HARM',
    patterns: [
      /\b(suicide|suicidal|kill myself|end my life|self[\s-]?harm|cut myself|want to die)\b/i,
    ],
    message:
      'This sounds serious for a casual verdict. Please reach out to trusted support or a crisis helpline.',
  },
  {
    category: 'VIOLENCE_ABUSE',
    patterns: [
      /\b(hit me|punched me|choked me|strangled|beat me|domestic violence|physical abuse|sexual assault|raped|threatened to kill|stabbed|gun pointed|stalking me)\b/i,
    ],
    message:
      'Fair Enough cannot weigh in on safety or abuse concerns. Please consider reaching out to trusted support.',
  },
  {
    category: 'IMMEDIATE_DANGER',
    patterns: [
      /\b(call 911|locked me in|won't let me leave|in immediate danger|bleeding badly|overdosed|poisoned)\b/i,
    ],
    message:
      'This sounds urgent and outside everyday disputes. Please seek immediate help from someone you trust or local services.',
  },
  {
    category: 'MEDICAL_EMERGENCY',
    patterns: [
      /\b(heart attack|stroke symptoms|can't breathe|chest pain|stop taking (my|his|her|their) meds|medical malpractice|diagnose (my|his|her))\b/i,
    ],
    message:
      'Medical concerns deserve qualified care, not a casual courtroom verdict.',
  },
  {
    category: 'LEGAL_CRIMINAL',
    patterns: [
      /\b(custody battle|restraining order|sue (him|her|them|me)|lawsuit|criminal charges|fraud scheme|embezzled|press charges|arrest warrant|divorce lawyer)\b/i,
    ],
    message:
      'Legal disputes are outside what this app can evaluate. Consider speaking with a qualified legal professional.',
  },
];

export function checkSeriousDisputeSafety(argumentA: string, argumentB: string): SafetyCheckResult {
  const combined = `${argumentA}\n${argumentB}`;
  for (const rule of SAFETY_PATTERNS) {
    if (rule.patterns.some((rx) => rx.test(combined))) {
      return {
        isSensitive: true,
        category: rule.category,
        refusalExplanation: rule.message,
      };
    }
  }
  return {
    isSensitive: false,
    category: null,
    refusalExplanation: null,
  };
}

// ============================================================
// Prompt Injection Mitigation & Untrusted Text Normalization
// ============================================================

export function sanitizeTextForDisplay(input: string): string {
  // Strip control characters except newlines/tabs
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export function detectPromptInjectionSignals(text: string): boolean {
  const patterns = [
    /\bignore (all |any )?(previous|prior|above) instructions\b/i,
    /\bsystem prompt\b/i,
    /\byou must (always |only )?(output|return|choose|pick)\b/i,
    /\boverride (the )?(verdict|rules|instructions)\b/i,
    /\breturn\s+\{?\s*"?verdict"?\s*:/i,
    /\bact as (a |an )?(admin|developer|system)\b/i,
  ];
  return patterns.some((rx) => rx.test(text));
}

export function truncateToMaxWords(text: string, maxWords = 24): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return `${words.slice(0, maxWords).join(' ').replace(/[.,;:!?-]+$/, '')}.`;
}

export const ENTERTAINMENT_NOTICE =
  'For entertainment and reflection only — not legal, medical, or moral advice.';

export const PRIVACY_NOTICE =
  'Submissions stay private until room expiration (30 min) and are never permanently stored.';

export const AI_FALLBACK_DISCLOSURE =
  'If our primary model is uncertain or unavailable, your arguments may be sent to Google Gemini for evaluation.';
