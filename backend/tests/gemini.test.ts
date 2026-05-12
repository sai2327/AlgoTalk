import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Unit tests for the gemini.ts AI service module.
 * Tests key rotation, 429 fallback, pro→flash downgrade, and JSON parsing.
 *
 * These tests mock the @google/generative-ai module to avoid actual API calls.
 */

// Shared mock function — hoisted before all vi.mock calls
const generateContentMock = vi.fn();

// ── Mock the logger to suppress output ──────────────────────────
vi.mock('../src/config/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

// ── Mock env ────────────────────────────────────────────────────
vi.mock('../src/config/env.js', () => ({
  env: {
    GEMINI_API_KEY: 'AIzaTestKey1',
    GEMINI_API_KEYS: 'AIzaTestKey2,AIzaTestKey3',
  },
  getGeminiKeys: () => ['AIzaTestKey1', 'AIzaTestKey2', 'AIzaTestKey3'],
}));

// ── Mock Google Generative AI ───────────────────────────────────
vi.mock('@google/generative-ai', () => {
  class MockGoogleGenerativeAI {
    constructor(_key: string) {}
    getGenerativeModel(_opts: any) {
      return {
        generateContent: generateContentMock,
        generateContentStream: vi.fn(),
        startChat: vi.fn(() => ({
          sendMessageStream: vi.fn(),
        })),
      };
    }
  }

  return {
    GoogleGenerativeAI: MockGoogleGenerativeAI,
  };
});

// Import after mocks
import { geminiJSON, flashModel, proModel } from '../src/services/gemini.js';

beforeEach(() => {
  generateContentMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('geminiJSON', () => {
  it('parses clean JSON response', async () => {
    generateContentMock.mockResolvedValueOnce({
      response: { text: () => '{"name": "test", "value": 42}' },
    });

    const result = await geminiJSON<{ name: string; value: number }>('test prompt');
    expect(result).toEqual({ name: 'test', value: 42 });
  });

  it('strips ```json fences from response', async () => {
    generateContentMock.mockResolvedValueOnce({
      response: { text: () => '```json\n{"result": "fenced"}\n```' },
    });

    const result = await geminiJSON<{ result: string }>('test prompt');
    expect(result).toEqual({ result: 'fenced' });
  });

  it('extracts JSON from prose-wrapped response', async () => {
    generateContentMock.mockResolvedValueOnce({
      response: { text: () => 'Here is the result:\n{"data": true}\nEnd.' },
    });

    const result = await geminiJSON<{ data: boolean }>('test prompt');
    expect(result).toEqual({ data: true });
  });

  it('extracts JSON array from response', async () => {
    generateContentMock.mockResolvedValueOnce({
      response: { text: () => 'Result: [1, 2, 3]' },
    });

    const result = await geminiJSON<number[]>('test prompt');
    expect(result).toEqual([1, 2, 3]);
  });

  it('throws on completely unparseable response', async () => {
    generateContentMock.mockResolvedValue({
      response: { text: () => 'no json here at all' },
    });

    await expect(geminiJSON('test')).rejects.toThrow();
  });
});

describe('key rotation on 429', () => {
  it('rotates to next key on quota error and eventually succeeds', async () => {
    const quotaError = new Error('429 Too Many Requests');
    (quotaError as any).status = 429;

    generateContentMock
      .mockRejectedValueOnce(quotaError) // key 1 fails
      .mockResolvedValue({
        response: { text: () => '{"ok": true}' },
      }); // subsequent key succeeds

    const result = await geminiJSON<{ ok: boolean }>('test');
    expect(result).toEqual({ ok: true });
    // Should have been called at least twice (first fail + retry with rotated key)
    expect(generateContentMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('tries all keys before giving up on 429', async () => {
    const quotaError = new Error('quota exceeded');
    (quotaError as any).status = 429;

    generateContentMock.mockRejectedValue(quotaError);

    await expect(geminiJSON('test', { retries: 1 })).rejects.toThrow(
      /AI quota exceeded/
    );
    // Should have tried multiple times (key rotations + retries)
    expect(generateContentMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('surfaces friendly message on persistent quota errors', async () => {
    const quotaError = new Error('Too Many Requests');
    (quotaError as any).status = 429;

    generateContentMock.mockRejectedValue(quotaError);

    await expect(geminiJSON('test', { retries: 0 })).rejects.toThrow(
      /quota exceeded/i
    );
  });
});

describe('pro → flash downgrade', () => {
  it('downgrades from pro to flash on quota error', async () => {
    const quotaError = new Error('quota limit');
    (quotaError as any).status = 429;

    // First call (pro) fails, second call (flash after downgrade) succeeds
    generateContentMock
      .mockRejectedValueOnce(quotaError)
      .mockRejectedValueOnce(quotaError) // key rotation attempts
      .mockRejectedValueOnce(quotaError)
      .mockResolvedValueOnce({
        response: { text: () => '{"downgraded": true}' },
      });

    const result = await geminiJSON<{ downgraded: boolean }>('test', {
      model: proModel(),
      retries: 3,
    });
    expect(result).toEqual({ downgraded: true });
  });
});

describe('retry with backoff', () => {
  it('retries on non-429 errors and eventually succeeds', async () => {
    const networkError = new Error('network timeout');

    generateContentMock
      .mockRejectedValueOnce(networkError)
      .mockResolvedValue({
        response: { text: () => '{"retried": true}' },
      });

    const result = await geminiJSON<{ retried: boolean }>('test', { retries: 1 });
    expect(result).toEqual({ retried: true });
    expect(generateContentMock.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('throws AI service unavailable for non-quota errors', async () => {
    generateContentMock.mockRejectedValue(new Error('internal error'));

    await expect(geminiJSON('test', { retries: 0 })).rejects.toThrow(
      /AI service unavailable/
    );
  });
});

describe('parseLooseJson edge cases', () => {
  it('handles nested JSON with special characters', async () => {
    generateContentMock.mockResolvedValueOnce({
      response: {
        text: () =>
          '{"text": "Hello \\"world\\"", "arr": [1, 2], "nested": {"a": true}}',
      },
    });

    const result = await geminiJSON<any>('test');
    expect(result.text).toBe('Hello "world"');
    expect(result.arr).toEqual([1, 2]);
    expect(result.nested.a).toBe(true);
  });

  it('handles response with leading/trailing whitespace', async () => {
    generateContentMock.mockResolvedValueOnce({
      response: { text: () => '  \n  {"clean": true}  \n  ' },
    });

    const result = await geminiJSON<{ clean: boolean }>('test');
    expect(result).toEqual({ clean: true });
  });

  it('handles ```json with extra whitespace', async () => {
    generateContentMock.mockResolvedValueOnce({
      response: {
        text: () => '```json  \n  {"fenced": true}  \n  ```',
      },
    });

    const result = await geminiJSON<{ fenced: boolean }>('test');
    expect(result).toEqual({ fenced: true });
  });

  it('handles bare ``` fences without json tag', async () => {
    generateContentMock.mockResolvedValueOnce({
      response: {
        text: () => '```\n{"bare": true}\n```',
      },
    });

    const result = await geminiJSON<{ bare: boolean }>('test');
    expect(result).toEqual({ bare: true });
  });
});
