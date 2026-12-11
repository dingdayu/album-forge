import { describe, expect, it } from 'vitest';

import { measureTextMm, textBoxHeightMm, wrapText } from '@/lib/text/wrap';

describe('text wrapping', () => {
  it('wraps CJK text character by character', () => {
    expect(wrapText('中文测试', { widthMm: 25, fontSizeMm: 10 })).toEqual(['中文', '测试']);
  });

  it('keeps Latin words together when they fit on the next line', () => {
    expect(wrapText('hello world', { widthMm: 30, fontSizeMm: 10 })).toEqual(['hello', 'world']);
  });

  it('splits a word that is wider than the box', () => {
    expect(wrapText('abcdefghij', { widthMm: 30, fontSizeMm: 10 })).toEqual(['abcde', 'fghij']);
  });

  it('preserves explicit line breaks and empty paragraphs', () => {
    expect(wrapText('first\n\nsecond', { widthMm: 200, fontSizeMm: 5 })).toEqual([
      'first',
      '',
      'second',
    ]);
  });

  it('returns one measurable line for empty text', () => {
    expect(wrapText('', { widthMm: 100, fontSizeMm: 5 })).toEqual(['']);
    expect(measureTextMm('', 5)).toBe(0);
  });

  it('computes the wrapped box height from line height', () => {
    expect(
      textBoxHeightMm('中文测试', {
        widthMm: 25,
        fontSizeMm: 10,
        lineHeight: 1.2,
      }),
    ).toBeCloseTo(24, 10);
  });
});
