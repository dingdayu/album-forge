import { describe, expect, it } from 'vitest';

import {
  fitRichTextFontSize,
  parseRichText,
  richTextPlainText,
  wrapRichText,
} from '@/lib/text/rich-text';

describe('rich text parsing', () => {
  it('parses bold and italic markers into runs', () => {
    expect(parseRichText('a **bold** and *soft* end')).toEqual([
      { text: 'a ', bold: false, italic: false, color: null, fontSizeMm: null },
      { text: 'bold', bold: true, italic: false, color: null, fontSizeMm: null },
      { text: ' and ', bold: false, italic: false, color: null, fontSizeMm: null },
      { text: 'soft', bold: false, italic: true, color: null, fontSizeMm: null },
      { text: ' end', bold: false, italic: false, color: null, fontSizeMm: null },
    ]);
  });

  it('parses inline colour and font size tags', () => {
    expect(parseRichText('a {c:#ff0000}red{/c} {s:8}small{/s}')).toEqual([
      { text: 'a ', bold: false, italic: false, color: null, fontSizeMm: null },
      { text: 'red', bold: false, italic: false, color: '#ff0000', fontSizeMm: null },
      { text: ' ', bold: false, italic: false, color: null, fontSizeMm: null },
      { text: 'small', bold: false, italic: false, color: null, fontSizeMm: 8 },
    ]);
  });

  it('strips markup for plain text', () => {
    expect(richTextPlainText('**粗体**和*斜体*')).toBe('粗体和斜体');
  });

  it('wraps styled runs without losing emphasis', () => {
    const lines = wrapRichText(parseRichText('**中文测试**'), {
      widthMm: 25,
      fontSizeMm: 10,
    });
    const texts = lines.map((line) => line.segments.map((segment) => segment.text).join(''));
    expect(texts).toEqual(['中文', '测试']);
    expect(lines.flatMap((line) => line.segments).every((segment) => segment.bold)).toBe(true);
  });
});

describe('auto-fit font size', () => {
  it('grows the font when the box grows', () => {
    const small = fitRichTextFontSize('hello world', {
      widthMm: 40,
      heightMm: 20,
      lineHeight: 1.2,
    });
    const large = fitRichTextFontSize('hello world', {
      widthMm: 80,
      heightMm: 40,
      lineHeight: 1.2,
    });
    expect(large).toBeGreaterThan(small);
  });

  it('never returns less than the minimum', () => {
    expect(
      fitRichTextFontSize('a long line of text', {
        widthMm: 1,
        heightMm: 1,
        lineHeight: 1.2,
        minFontSizeMm: 1,
      }),
    ).toBe(1);
  });
});
