import { describe, expect, it } from 'vitest';

import {
  buildRankingPrompt,
  createVideoUnderstandingProvider,
  mergeRanking,
  rankVideoCandidates,
  selectRankingCandidates,
  type VideoUnderstandingProvider,
} from '@/lib/video/ai-rank';
import type { VideoCandidate } from '@/lib/video/types';

function candidate(id: string, score: number, timestampMs = Number(id)): VideoCandidate {
  return {
    id,
    sceneIndex: 0,
    timestampMs,
    score,
    reasons: ['sharp'],
    widthPx: 1280,
    heightPx: 720,
    thumbnailUrl: `/api/v1/videos/v/candidates/${id}`,
  };
}

describe('ranking prompt', () => {
  it('lists candidate ids and timestamps in chronological order', () => {
    const prompt = buildRankingPrompt([candidate('3000', 0.7, 3000), candidate('1000', 0.8, 1000)]);

    expect(prompt).toContain('id=1000');
    expect(prompt).toContain('id=3000');
    expect(prompt).toContain('00:01.000');
    expect(prompt).toContain('1000 ms');
    expect(prompt).toContain('3000 ms');
    expect(prompt.indexOf('id=1000')).toBeLessThan(prompt.indexOf('id=3000'));
  });

  it('states that the ranking is advisory and never automatic', () => {
    const prompt = buildRankingPrompt([candidate('1000', 0.8)]);
    expect(prompt).toMatch(/advisory/i);
    expect(prompt).toMatch(/never applies changes automatically/i);
    expect(prompt).toContain('candidateId');
  });
});

describe('candidate selection', () => {
  const candidates = [
    candidate('1000', 0.4),
    candidate('2000', 0.9),
    candidate('3000', 0.5),
    candidate('4000', 0.2),
  ];

  it('keeps the highest local scores but returns them chronologically', () => {
    const selected = selectRankingCandidates(candidates, 2);
    expect(selected.map((item) => item.id)).toEqual(['2000', '3000']);
  });

  it('restores chronological order even when the input is shuffled', () => {
    const selected = selectRankingCandidates(
      [candidate('3000', 0.9), candidate('1000', 0.8), candidate('2000', 0.7)],
      3,
    );
    expect(selected.map((item) => item.id)).toEqual(['1000', '2000', '3000']);
  });

  it('clamps the requested frame count to 2..16', () => {
    const many = Array.from({ length: 20 }, (_, index) =>
      candidate(String((index + 1) * 1000), 1 - index / 100),
    );
    expect(selectRankingCandidates(candidates, 1)).toHaveLength(2);
    expect(selectRankingCandidates(many, 99)).toHaveLength(16);
    expect(selectRankingCandidates(many, 8)).toHaveLength(8);
    expect(selectRankingCandidates([], 8)).toEqual([]);
  });
});

describe('ranking merge', () => {
  it('clamps boosts and final scores deterministically', () => {
    const { candidates: merged, applied } = mergeRanking(
      [candidate('1000', 0.5), candidate('2000', 0.6)],
      {
        scores: [
          { candidateId: '1000', boost: 0.9 },
          { candidateId: '2000', boost: -0.9 },
        ],
      },
    );

    expect(merged[0]?.score).toBe(0.8);
    expect(merged[1]?.score).toBe(0.4);
    expect(merged[0]?.score).toBe(Math.round(merged[0]!.score * 1000) / 1000);
    expect(applied).toBe(2);
  });

  it('adds an ai pick and a highlight reason for notable boosts', () => {
    const { candidates: merged } = mergeRanking([candidate('1000', 0.6)], {
      scores: [{ candidateId: '1000', boost: 0.2, reason: 'faces and emotion' }],
    });

    expect(merged[0]?.reasons).toContain('ai pick');
    expect(merged[0]?.reasons).toContain('faces and emotion');
    expect(merged[0]?.reasons).not.toContain('ai highlight');
  });

  it('falls back to the generic highlight reason without a supplied reason', () => {
    const { candidates: merged } = mergeRanking([candidate('1000', 0.6)], {
      scores: [{ candidateId: '1000', boost: 0.2 }],
    });
    expect(merged[0]?.reasons).toContain('ai highlight');
  });

  it('ignores unknown candidates and zero boosts', () => {
    const original = [candidate('1000', 0.5), candidate('2000', 0.6)];
    const { candidates: merged, applied } = mergeRanking(original, {
      scores: [
        { candidateId: '1000', boost: 0 },
        { candidateId: '9999', boost: 0.3 },
      ],
    });

    expect(applied).toBe(0);
    expect(merged).toEqual(original);
    expect(original[0]?.score).toBe(0.5);
  });
});

describe('provider factory', () => {
  it('returns null when ranking or AI is disabled', () => {
    expect(createVideoUnderstandingProvider({ aiConfigured: true, enabled: false })).toBeNull();
    expect(createVideoUnderstandingProvider({ aiConfigured: false, enabled: true })).toBeNull();
    expect(createVideoUnderstandingProvider()).toBeNull();
  });

  it('returns an image VLM provider when enabled without a native model', () => {
    const provider = createVideoUnderstandingProvider({ aiConfigured: true, enabled: true });
    expect(provider?.kind).toBe('image-vlm');
    expect(provider?.model).toBeTruthy();
  });

  it('returns the native adapter and fails with 501 when asked to rank', async () => {
    const provider = createVideoUnderstandingProvider({
      aiConfigured: true,
      enabled: true,
      nativeModel: 'native-video-1',
    });
    expect(provider?.kind).toBe('video-native');

    await expect(provider?.rank({ candidates: [], previews: new Map() })).rejects.toMatchObject({
      statusCode: 501,
      code: 'video_native_model_unavailable',
    });
  });
});

describe('rankVideoCandidates', () => {
  const candidates = [candidate('1000', 0.5), candidate('2000', 0.6)];

  it('merges a fake provider response and reports the model', async () => {
    const provider: VideoUnderstandingProvider = {
      kind: 'image-vlm',
      model: 'fake-vlm',
      async rank(input) {
        return {
          scores: input.candidates.map((item) => ({
            candidateId: item.id,
            boost: 0.1,
            reason: 'story',
          })),
        };
      },
    };

    const result = await rankVideoCandidates({ candidates, previews: new Map() }, { provider });

    expect(result.ranking).toEqual({ model: 'fake-vlm', applied: 2 });
    expect(result.candidates[0]?.score).toBe(0.6);
    expect(result.candidates.every((item) => item.reasons.includes('ai pick'))).toBe(true);
  });

  it('leaves candidates unchanged when the provider fails', async () => {
    const provider: VideoUnderstandingProvider = {
      kind: 'image-vlm',
      model: 'broken-vlm',
      rank: () => Promise.reject(new Error('gateway down')),
    };

    const result = await rankVideoCandidates({ candidates, previews: new Map() }, { provider });

    expect(result.ranking).toBeNull();
    expect(result.candidates).toEqual(candidates);
  });

  it('leaves candidates unchanged when no provider is available', async () => {
    const result = await rankVideoCandidates({ candidates, previews: new Map() });
    expect(result.ranking).toBeNull();
    expect(result.candidates).toEqual(candidates);
  });
});
