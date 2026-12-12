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
      {
        text: 'a ',
        bold: false,
        italic: false,
        color: null,
        fontSizeMm: null,
        fontFamily: null,
        underline: false,
      },
      {
        text: 'bold',
        bold: true,
        italic: false,
        color: null,
        fontSizeMm: null,
        fontFamily: null,
        underline: false,
      },
      {
        text: ' and ',
        bold: false,
        italic: false,
        color: null,
        fontSizeMm: null,
        fontFamily: null,
        underline: false,
      },
      {
        text: 'soft',
        bold: false,
        italic: true,
        color: null,
        fontSizeMm: null,
        fontFamily: null,
        underline: false,
      },
      {
        text: ' end',
        bold: false,
        italic: false,
        color: null,
        fontSizeMm: null,
        fontFamily: null,
        underline: false,
      },
    ]);
  });

  it('parses inline colour and font size tags', () => {
    expect(parseRichText('a {c:#ff0000}red{/c} {s:8}small{/s}')).toEqual([
      {
        text: 'a ',
        bold: false,
        italic: false,
        color: null,
        fontSizeMm: null,
        fontFamily: null,
        underline: false,
      },
      {
        text: 'red',
        bold: false,
        italic: false,
        color: '#ff0000',
        fontSizeMm: null,
        fontFamily: null,
        underline: false,
      },
      {
        text: ' ',
        bold: false,
        italic: false,
        color: null,
        fontSizeMm: null,
        fontFamily: null,
        underline: false,
      },
      {
        text: 'small',
        bold: false,
        italic: false,
        color: null,
        fontSizeMm: 8,
        fontFamily: null,
        underline: false,
      },
    ]);
  });

  it('parses inline font family and underline tags', () => {
    expect(parseRichText('{f:Georgia, serif}serif{/f} {u}under{/u}')).toEqual([
      {
        text: 'serif',
        bold: false,
        italic: false,
        color: null,
        fontSizeMm: null,
        fontFamily: 'Georgia, serif',
        underline: false,
      },
      {
        text: ' ',
        bold: false,
        italic: false,
        color: null,
        fontSizeMm: null,
        fontFamily: null,
        underline: false,
      },
      {
        text: 'under',
        bold: false,
        italic: false,
        color: null,
        fontSizeMm: null,
        fontFamily: null,
        underline: true,
      },
    ]);
  });

  it('strips markup for plain text', () => {
    expect(richTextPlainText('**粗体**和*斜体*')).toBe('粗体和斜体');
  });

  it('scales explicit inline sizes with the base size', () => {
    const content = 'a{s:10}b{/s}';
    const full = wrapRichText(parseRichText(content), {
      widthMm: 200,
      fontSizeMm: 5,
      sizeScale: 1,
    });
    const half = wrapRichText(parseRichText(content), {
      widthMm: 200,
      fontSizeMm: 5,
      sizeScale: 0.5,
    });
    expect(full[0]?.widthMm).toBeCloseTo(7.8, 5);
    expect(half[0]?.widthMm).toBeCloseTo(5.2, 5);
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

  it('scales inline sizes while auto-fitting', () => {
    const content = 'x{s:20}y{/s}';
    const fixed = fitRichTextFontSize(content, {
      widthMm: 40,
      heightMm: 20,
      lineHeight: 1.2,
      authoredBaseFontSizeMm: 10,
      scaleInlineSizes: false,
    });
    const scaled = fitRichTextFontSize(content, {
      widthMm: 40,
      heightMm: 20,
      lineHeight: 1.2,
      authoredBaseFontSizeMm: 10,
      scaleInlineSizes: true,
    });
    expect(scaled).toBeGreaterThan(fixed);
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
