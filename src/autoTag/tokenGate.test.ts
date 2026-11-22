import { describe, expect, it, vi } from 'vitest';
import { checkMinBodyTokens, countBodyTokens, estimateTextTokens } from '@/autoTag/tokenGate';

describe('estimateTextTokens', () => {
  it('returns 0 for empty or whitespace-only text', () => {
    expect(estimateTextTokens('')).toBe(0);
    expect(estimateTextTokens('   \n\t  ')).toBe(0);
  });

  it('estimates English and Chinese text from UTF-8 byte length', () => {
    expect(estimateTextTokens('hello world')).toBe(Math.ceil(11 / 3.35));
    const zh = '她推开木门，走进雨夜。';
    const zhBytes = new TextEncoder().encode(zh).length;
    expect(estimateTextTokens(zh)).toBe(Math.ceil(zhBytes / 3.35));
  });
});

describe('countBodyTokens', () => {
  it('returns 0 without calling counter for blank text', async () => {
    const counter = vi.fn(async () => 42);
    await expect(countBodyTokens(' \n ', counter)).resolves.toEqual({ tokens: 0, source: 'estimate' });
    expect(counter).not.toHaveBeenCalled();
  });

  it('uses ST counter when it returns a positive finite number', async () => {
    const counter = vi.fn(async (s: string) => {
      expect(s).toBe('正文内容');
      return 312.8;
    });
    await expect(countBodyTokens('  正文内容  ', counter)).resolves.toEqual({
      tokens: 312,
      source: 'st',
    });
  });

  it('falls back to byte estimate when counter is missing, throws, or returns invalid values', async () => {
    const text = '抱歉，我无法继续这个请求。';
    const expected = estimateTextTokens(text);

    await expect(countBodyTokens(text, undefined)).resolves.toEqual({
      tokens: expected,
      source: 'estimate',
    });
    await expect(
      countBodyTokens(text, async () => {
        throw new Error('tokenizer unavailable');
      }),
    ).resolves.toEqual({
      tokens: expected,
      source: 'estimate',
    });
    await expect(countBodyTokens(text, async () => 0)).resolves.toEqual({
      tokens: expected,
      source: 'estimate',
    });
    await expect(countBodyTokens(text, async () => Number.NaN)).resolves.toEqual({
      tokens: expected,
      source: 'estimate',
    });
  });
});

describe('checkMinBodyTokens', () => {
  it('requires tokens to be strictly greater than threshold', async () => {
    await expect(checkMinBodyTokens('short', 200, async () => 199)).resolves.toEqual({
      passed: false,
      tokens: 199,
      threshold: 200,
      source: 'st',
    });
    await expect(checkMinBodyTokens('exact', 200, async () => 200)).resolves.toEqual({
      passed: false,
      tokens: 200,
      threshold: 200,
      source: 'st',
    });
    await expect(checkMinBodyTokens('long enough', 200, async () => 201)).resolves.toEqual({
      passed: true,
      tokens: 201,
      threshold: 200,
      source: 'st',
    });
  });
});
