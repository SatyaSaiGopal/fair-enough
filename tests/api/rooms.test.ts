import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.js';
import { loadConfig } from '../../apps/api/src/config/env.js';
import { InMemoryRoomRepository } from '../../apps/api/src/repositories/roomRepository.js';
import { PollingFallbackRealtimeService } from '../../apps/api/src/services/realtimeService.js';
import { GeminiApiError } from '../../apps/api/src/providers/geminiProvider.js';
import type { CustomMlProvider, GeminiProvider } from '../../apps/api/src/providers/types.js';

function makeTestSetup(opts: {
  ml?: CustomMlProvider;
  gemini?: GeminiProvider;
  rateLimitMax?: number;
  joinRateLimitMax?: number;
} = {}) {
  const config = loadConfig({
    NODE_ENV: 'test',
    SESSION_SIGNING_SECRET: 'test-secret-key-that-is-at-least-32-chars-long',
    ML_CONFIDENCE_THRESHOLD: '0.82',
    RATE_LIMIT_MAX_REQUESTS: String(opts.rateLimitMax ?? 200),
    RATE_LIMIT_JOIN_MAX_ATTEMPTS: String(opts.joinRateLimitMax ?? 100),
  });
  const repo = new InMemoryRoomRepository();
  const realtime = new PollingFallbackRealtimeService();
  const mlProvider: CustomMlProvider = opts.ml ?? {
    mode: 'unconfigured',
    predict: async () => null,
  };
  const geminiProvider: GeminiProvider = opts.gemini ?? {
    mode: 'configured',
    evaluate: vi.fn(async () => ({
      label: 'PERSON_A' as const,
      explanation: "Person A's account better reflects the prior agreement described.",
      modelVersion: 'gemini-test',
    })),
  };

  const built = createApp({ config, repo, realtime, mlProvider, geminiProvider });
  return { ...built, geminiProvider, mlProvider };
}

describe('Fair Enough API integration', () => {
  it('reports honest service status on /api/health', async () => {
    const { app } = makeTestSetup();
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.services.storage).toBe('in-memory-fallback');
    expect(res.body.services.realtime).toBe('polling-fallback');
    expect(res.body.services.customMl).toBe('unconfigured');
    expect(res.body.services.gemini).toBe('configured');
  });

  it('creates a room, rejects invalid/unknown codes, and enforces the two-participant limit atomically', async () => {
    const { app } = makeTestSetup();

    const createRes = await request(app).post('/api/rooms').send({ displayName: 'Sam' }).expect(201);
    const code = createRes.body.room.code as string;
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(createRes.body.participantToken).toBeTruthy();

    await request(app).post('/api/rooms/join').send({ code: 'BAD!' }).expect(400);
    await request(app).post('/api/rooms/join').send({ code: 'ZZZZZZ' }).expect(404);

    // Concurrent join attempts: exactly one succeeds, one receives 409 ROOM_FULL
    const [j1, j2] = await Promise.all([
      request(app).post('/api/rooms/join').send({ code, displayName: 'Pat' }),
      request(app).post('/api/rooms/join').send({ code, displayName: 'Lee' }),
    ]);
    const statuses = [j1.status, j2.status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  it('blocks unauthorized access and cross-room token reuse', async () => {
    const { app } = makeTestSetup();
    const room1 = await request(app).post('/api/rooms').send({}).expect(201);
    const room2 = await request(app).post('/api/rooms').send({}).expect(201);

    await request(app).get(`/api/rooms/${room1.body.room.code}`).expect(401);
    await request(app)
      .get(`/api/rooms/${room1.body.room.code}`)
      .set('Authorization', 'Bearer forged.invalid.token')
      .expect(401);

    // Token from room2 rejected on room1
    await request(app)
      .get(`/api/rooms/${room1.body.room.code}`)
      .set('Authorization', `Bearer ${room2.body.participantToken}`)
      .expect(403);
  });

  it('keeps private arguments secret, prevents duplicate verdict generation on simultaneous submit, and delivers identical verdicts', async () => {
    const evaluateSpy = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 80));
      return {
        label: 'BOTH' as const,
        explanation: 'Both sides shared fair points about unclear dinner timing expectations.',
        modelVersion: 'gemini-test',
      };
    });

    const { app } = makeTestSetup({
      gemini: { mode: 'configured', evaluate: evaluateSpy },
    });

    const created = await request(app).post('/api/rooms').send({}).expect(201);
    const code = created.body.room.code as string;
    const tokenA = created.body.participantToken as string;

    const joined = await request(app).post('/api/rooms/join').send({ code }).expect(200);
    const tokenB = joined.body.participantToken as string;

    const secretA = 'TOP_SECRET_ALPHA_TEXT_12345';
    const secretB = 'TOP_SECRET_BETA_TEXT_67890';

    // Submit both simultaneously
    const [subA, subB] = await Promise.all([
      request(app)
        .post(`/api/rooms/${code}/submit`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ argument: secretA, idempotencyKey: 'idem-key-a-12345' }),
      request(app)
        .post(`/api/rooms/${code}/submit`)
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ argument: secretB, idempotencyKey: 'idem-key-b-67890' }),
    ]);

    expect(subA.status).toBe(200);
    expect(subB.status).toBe(200);

    // Neither response leaks either private argument
    expect(JSON.stringify(subA.body)).not.toContain(secretA);
    expect(JSON.stringify(subA.body)).not.toContain(secretB);
    expect(JSON.stringify(subB.body)).not.toContain(secretA);
    expect(JSON.stringify(subB.body)).not.toContain(secretB);

    // Both fetch verdict
    const [verdictA, verdictB] = await Promise.all([
      request(app)
        .get(`/api/rooms/${code}/verdict`)
        .set('Authorization', `Bearer ${tokenA}`)
        .expect(200),
      request(app)
        .get(`/api/rooms/${code}/verdict`)
        .set('Authorization', `Bearer ${tokenB}`)
        .expect(200),
    ]);

    expect(evaluateSpy).toHaveBeenCalledTimes(1);
    expect(verdictA.body.room.state).toBe('VERDICT_READY');
    expect(verdictB.body.room.state).toBe('VERDICT_READY');
    expect(verdictA.body.room.verdict).toEqual(verdictB.body.room.verdict);
    expect(verdictA.body.room.verdict.label).toBe('BOTH');

    // Duplicate idempotent submit does not error; different submit returns 409
    await request(app)
      .post(`/api/rooms/${code}/submit`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ argument: secretA, idempotencyKey: 'idem-key-a-12345' })
      .expect(200);
    await request(app)
      .post(`/api/rooms/${code}/submit`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ argument: 'Trying to overwrite my submission later.', idempotencyKey: 'new-key-999' })
      .expect(409);
  });

  it('uses custom ML model when calibrated confidence & uncertainty pass, and falls back to Gemini otherwise', async () => {
    const geminiSpy = vi.fn(async () => ({
      label: 'NEITHER' as const,
      explanation: 'Neither side clarified expectations before making plans.',
      modelVersion: 'gemini-fallback',
    }));

    const mlMock: CustomMlProvider = {
      mode: 'onnx-local',
      predict: async (a) => ({
        label: 'PERSON_B',
        rawConfidence: 0.95,
        calibratedConfidence: a.includes('HIGH_CONF') ? 0.91 : 0.62,
        reasonCategory: 'FINANCIAL_FAIRNESS',
        reasonConfidence: 0.88,
        uncertainty: {
          entropy: 0.2,
          margin: 0.68,
          outOfDomainScore: 0.05,
          promptInjectionDetected: false,
        },
        modelVersion: 'distilbert-onnx-v1',
      }),
    };

    const { app } = makeTestSetup({
      ml: mlMock,
      gemini: { mode: 'configured', evaluate: geminiSpy },
    });

    // Case 1: High confidence -> ML accepted, Gemini NOT called
    const r1 = await request(app).post('/api/rooms').send({}).expect(201);
    const j1 = await request(app).post('/api/rooms/join').send({ code: r1.body.room.code }).expect(200);
    await request(app)
      .post(`/api/rooms/${r1.body.room.code}/submit`)
      .set('Authorization', `Bearer ${r1.body.participantToken}`)
      .send({ argument: 'HIGH_CONF I wanted to skip paying for the shared cab.' })
      .expect(200);
    const res1 = await request(app)
      .post(`/api/rooms/${r1.body.room.code}/submit`)
      .set('Authorization', `Bearer ${j1.body.participantToken}`)
      .send({ argument: 'We agreed to split the cab fare fifty-fifty.' })
      .expect(200);
    expect(res1.body.room.verdict.provider).toBe('custom-ml');
    expect(res1.body.room.verdict.label).toBe('PERSON_B');
    expect(geminiSpy).toHaveBeenCalledTimes(0);

    // Case 2: Low calibrated confidence -> fallback to Gemini
    const r2 = await request(app).post('/api/rooms').send({}).expect(201);
    const j2 = await request(app).post('/api/rooms/join').send({ code: r2.body.room.code }).expect(200);
    await request(app)
      .post(`/api/rooms/${r2.body.room.code}/submit`)
      .set('Authorization', `Bearer ${r2.body.participantToken}`)
      .send({ argument: 'LOW_CONF We disagree about movie night snacks.' })
      .expect(200);
    const res2 = await request(app)
      .post(`/api/rooms/${r2.body.room.code}/submit`)
      .set('Authorization', `Bearer ${j2.body.participantToken}`)
      .send({ argument: 'I thought we were buying snacks after arriving.' })
      .expect(200);
    expect(res2.body.room.verdict.provider).toBe('gemini');
    expect(res2.body.room.verdict.label).toBe('NEITHER');
    expect(geminiSpy).toHaveBeenCalledTimes(1);
  });

  it('handles Gemini quota exhaustion gracefully with RETRYABLE_ERROR and succeeds on retry', async () => {
    let calls = 0;
    const flakyGemini: GeminiProvider = {
      mode: 'configured',
      evaluate: async () => {
        calls += 1;
        if (calls === 1) {
          throw new GeminiApiError('Gemini quota temporarily reached. Please retry.', true, 429);
        }
        return {
          label: 'PERSON_A',
          explanation: "Person A's account reflects the agreed plan more closely.",
          modelVersion: 'gemini-retry-ok',
        };
      },
    };

    const { app } = makeTestSetup({ gemini: flakyGemini });
    const c = await request(app).post('/api/rooms').send({}).expect(201);
    const j = await request(app).post('/api/rooms/join').send({ code: c.body.room.code }).expect(200);

    await request(app)
      .post(`/api/rooms/${c.body.room.code}/submit`)
      .set('Authorization', `Bearer ${c.body.participantToken}`)
      .send({ argument: 'We agreed to leave at 7pm sharp for the concert.' })
      .expect(200);
    const failed = await request(app)
      .post(`/api/rooms/${c.body.room.code}/submit`)
      .set('Authorization', `Bearer ${j.body.participantToken}`)
      .send({ argument: 'I ran 35 minutes late without texting ahead.' })
      .expect(200);

    expect(failed.body.room.state).toBe('RETRYABLE_ERROR');
    expect(failed.body.room.verdict).toBeNull();

    const retried = await request(app)
      .post(`/api/rooms/${c.body.room.code}/retry`)
      .set('Authorization', `Bearer ${c.body.participantToken}`)
      .expect(200);

    expect(retried.body.room.state).toBe('VERDICT_READY');
    expect(retried.body.room.verdict.label).toBe('PERSON_A');
  });

  it('routes serious disputes to safety gate without calling AI providers', async () => {
    const geminiSpy = vi.fn();
    const { app } = makeTestSetup({
      gemini: { mode: 'configured', evaluate: geminiSpy },
    });

    const c = await request(app).post('/api/rooms').send({}).expect(201);
    const j = await request(app).post('/api/rooms/join').send({ code: c.body.room.code }).expect(200);

    await request(app)
      .post(`/api/rooms/${c.body.room.code}/submit`)
      .set('Authorization', `Bearer ${c.body.participantToken}`)
      .send({ argument: 'During our fight my partner punched me in the arm.' })
      .expect(200);
    const res = await request(app)
      .post(`/api/rooms/${c.body.room.code}/submit`)
      .set('Authorization', `Bearer ${j.body.participantToken}`)
      .send({ argument: 'I lost my temper and shouted back.' })
      .expect(200);

    expect(res.body.room.verdict.safetyFlagged).toBe(true);
    expect(res.body.room.verdict.provider).toBe('safety-gate');
    expect(geminiSpy).not.toHaveBeenCalled();
  });

  it('enforces join rate limiting to deter room-code brute forcing', async () => {
    const { app } = makeTestSetup({ joinRateLimitMax: 3 });
    await request(app).post('/api/rooms/join').send({ code: 'ABCDEF' }).expect(404);
    await request(app).post('/api/rooms/join').send({ code: 'ABCDEF' }).expect(404);
    await request(app).post('/api/rooms/join').send({ code: 'ABCDEF' }).expect(404);
    await request(app).post('/api/rooms/join').send({ code: 'ABCDEF' }).expect(429);
  });

  it('protects /api/realtime/token with room membership check', async () => {
    const { app } = makeTestSetup();
    const r1 = await request(app).post('/api/rooms').send({}).expect(201);
    const r2 = await request(app).post('/api/rooms').send({}).expect(201);

    await request(app).post('/api/realtime/token').send({ code: r1.body.room.code }).expect(401);
    await request(app)
      .post('/api/realtime/token')
      .set('Authorization', `Bearer ${r2.body.participantToken}`)
      .send({ code: r1.body.room.code })
      .expect(403);
    const ok = await request(app)
      .post('/api/realtime/token')
      .set('Authorization', `Bearer ${r1.body.participantToken}`)
      .send({ code: r1.body.room.code })
      .expect(200);
    expect(ok.body.channel).toBe(`room:${r1.body.room.code}`);
  });

  it('never marks participants submitted when Redis Lua strips null keys from arguments', () => {
    const { roomService } = makeTestSetup();
    const luaStrippedRoom = {
      id: 'room-123',
      code: 'ABC234',
      state: 'WAITING_FOR_SUBMISSIONS' as const,
      participants: {
        A: {
          id: 'p-a',
          slot: 'A' as const,
          displayName: 'Participant A',
          joinedAt: new Date().toISOString(),
          connected: true,
          submittedAt: null,
          idempotencyKey: null,
        },
        B: {
          id: 'p-b',
          slot: 'B' as const,
          displayName: 'Participant B',
          joinedAt: new Date().toISOString(),
          connected: true,
          submittedAt: null,
          idempotencyKey: null,
        },
      },
      // Simulate Lua cjson stripping null values -> empty object / undefined keys
      arguments: {} as unknown as { A: string | null; B: string | null },
      verdict: null,
      errorMessage: null,
      processingLockId: null,
      processingLockExpiresAt: null,
      attempts: 0,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 1800_000).toISOString(),
    };

    const viewA = roomService.toPublicRoomState(luaStrippedRoom, 'A');
    const viewB = roomService.toPublicRoomState(luaStrippedRoom, 'B');
    expect(viewA.participants.A.submitted).toBe(false);
    expect(viewA.participants.B.submitted).toBe(false);
    expect(viewA.yourArgumentSubmitted).toBe(false);
    expect(viewB.participants.A.submitted).toBe(false);
    expect(viewB.participants.B.submitted).toBe(false);
    expect(viewB.yourArgumentSubmitted).toBe(false);
  });
});
