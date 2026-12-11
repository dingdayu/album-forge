/**
 * Lightweight inline rich text for album captions.
 *
 * `**text**` renders bold and `*text*` italic. Styling is stored in the text
 * content itself, so no schema change is needed. Whole-box emphasis lives in
 * the typography flags and is merged at render time.
 *
 * The wrapper and width estimator are shared by the canvas, JPEG proof and PDF
 * so line breaks stay consistent across outputs. Widths remain approximate
 * (font-independent), matching `wrapText`.
 */

import { charWidthEm, isCjkCodePoint, type WrapTextOptions } from './wrap';

export interface RichSegment {
  text: string;
  bold: boolean;
  italic: boolean;
}

export interface RichLine {
  segments: RichSegment[];
  widthMm: number;
}

const MAX_LINES = 500;

function mergeSegments(segments: readonly RichSegment[]): RichSegment[] {
  const merged: RichSegment[] = [];
  for (const segment of segments) {
    if (segment.text.length === 0) continue;
    const last = merged[merged.length - 1];
    if (last && last.bold === segment.bold && last.italic === segment.italic) {
      last.text += segment.text;
    } else {
      merged.push({ ...segment });
    }
  }
  return merged;
}

/** Parse inline `**bold**` and `*italic*` markers into styled runs. */
export function parseRichText(content: string): RichSegment[] {
  const segments: RichSegment[] = [];
  const pattern = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  let cursor = 0;
  for (const match of content.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      segments.push({ text: content.slice(cursor, index), bold: false, italic: false });
    }
    const token = match[0];
    if (token.startsWith('**')) {
      segments.push({ text: token.slice(2, -2), bold: true, italic: false });
    } else {
      segments.push({ text: token.slice(1, -1), bold: false, italic: true });
    }
    cursor = index + token.length;
  }
  if (cursor < content.length) {
    segments.push({ text: content.slice(cursor), bold: false, italic: false });
  }
  return mergeSegments(segments);
}

export function richTextPlainText(content: string): string {
  return parseRichText(content)
    .map((segment) => segment.text)
    .join('');
}

function styleFactor(bold: boolean, italic: boolean): number {
  return (bold ? 1.05 : 1) * (italic ? 1.02 : 1);
}

export function measureRichWidthMm(segments: readonly RichSegment[], fontSizeMm: number): number {
  if (!Number.isFinite(fontSizeMm) || fontSizeMm <= 0) return 0;
  let em = 0;
  for (const segment of segments) {
    const factor = styleFactor(segment.bold, segment.italic);
    for (const char of segment.text) {
      em += charWidthEm(char) * factor;
    }
  }
  return em * fontSizeMm;
}

type Token =
  | { type: 'word' | 'char' | 'space'; text: string; bold: boolean; italic: boolean }
  | { type: 'newline'; text: '\n'; bold: boolean; italic: boolean };

function tokenize(segments: readonly RichSegment[]): Token[] {
  const tokens: Token[] = [];
  for (const segment of segments) {
    let word = '';
    let wordBold = segment.bold;
    let wordItalic = segment.italic;
    const flush = (): void => {
      if (word) {
        tokens.push({ type: 'word', text: word, bold: wordBold, italic: wordItalic });
        word = '';
      }
    };
    for (const char of segment.text) {
      if (char === '\n') {
        flush();
        tokens.push({ type: 'newline', text: '\n', bold: segment.bold, italic: segment.italic });
        continue;
      }
      const codePoint = char.codePointAt(0) ?? 0;
      if (/\s/u.test(char)) {
        flush();
        tokens.push({ type: 'space', text: char, bold: segment.bold, italic: segment.italic });
      } else if (isCjkCodePoint(codePoint)) {
        flush();
        tokens.push({ type: 'char', text: char, bold: segment.bold, italic: segment.italic });
      } else {
        if (word && (wordBold !== segment.bold || wordItalic !== segment.italic)) flush();
        wordBold = segment.bold;
        wordItalic = segment.italic;
        word += char;
      }
    }
    flush();
  }
  return tokens;
}

function appendSegment(line: RichSegment[], text: string, bold: boolean, italic: boolean): void {
  if (!text) return;
  const last = line[line.length - 1];
  if (last && last.bold === bold && last.italic === italic) {
    last.text += text;
  } else {
    line.push({ text, bold, italic });
  }
}

function trimLine(line: RichSegment[]): RichSegment[] {
  const trimmed = line.map((segment) => ({ ...segment }));
  while (trimmed.length > 0) {
    const last = trimmed[trimmed.length - 1];
    if (!last) break;
    last.text = last.text.replace(/\s+$/u, '');
    if (last.text.length > 0) break;
    trimmed.pop();
  }
  return trimmed;
}

function tokenWidthMm(token: Token, fontSizeMm: number): number {
  return measureRichWidthMm(
    [{ text: token.text, bold: token.bold, italic: token.italic }],
    fontSizeMm,
  );
}

/** Wrap styled runs into lines that fit the box width. */
export function wrapRichText(
  segments: readonly RichSegment[],
  options: WrapTextOptions,
): RichLine[] {
  const { widthMm, fontSizeMm } = options;
  if (
    !Number.isFinite(widthMm) ||
    widthMm <= 0 ||
    !Number.isFinite(fontSizeMm) ||
    fontSizeMm <= 0
  ) {
    const lines = richTextPlainTextSegments(segments).split(/\r?\n/);
    return lines.map((text) => ({
      segments: text ? [{ text, bold: false, italic: false }] : [],
      widthMm: measureRichWidthMm([{ text, bold: false, italic: false }], fontSizeMm),
    }));
  }

  const tokens = tokenize(segments);
  const lines: RichLine[] = [];
  let line: RichSegment[] = [];
  let lineWidth = 0;

  const pushLine = (): void => {
    const trimmed = trimLine(line);
    lines.push({ segments: trimmed, widthMm: measureRichWidthMm(trimmed, fontSizeMm) });
    line = [];
    lineWidth = 0;
  };

  const appendToken = (token: Token): void => {
    appendSegment(line, token.text, token.bold, token.italic);
    lineWidth += tokenWidthMm(token, fontSizeMm);
  };

  for (const token of tokens) {
    if (lines.length >= MAX_LINES) break;
    if (token.type === 'newline') {
      pushLine();
      continue;
    }
    if (token.type === 'space' && lineWidth === 0) continue;
    const width = tokenWidthMm(token, fontSizeMm);
    if (lineWidth + width <= widthMm + 1e-9) {
      appendToken(token);
      continue;
    }
    if (line.length > 0) pushLine();
    if (token.type === 'space' || lines.length >= MAX_LINES) continue;
    if (width <= widthMm + 1e-9) {
      appendToken(token);
      continue;
    }
    // A word or character wider than the box: split it character by character.
    for (const char of token.text) {
      const charWidth = tokenWidthMm({ ...token, text: char }, fontSizeMm);
      if (lineWidth > 0 && lineWidth + charWidth > widthMm + 1e-9) pushLine();
      appendSegment(line, char, token.bold, token.italic);
      lineWidth += charWidth;
    }
  }

  if (lines.length < MAX_LINES) pushLine();
  return lines.slice(0, MAX_LINES);
}

function richTextPlainTextSegments(segments: readonly RichSegment[]): string {
  return segments.map((segment) => segment.text).join('');
}

export interface FitRichTextOptions {
  widthMm: number;
  heightMm: number;
  lineHeight: number;
  minFontSizeMm?: number;
  maxFontSizeMm?: number;
}

/**
 * Largest font size whose wrapped text fits the box width and height.
 *
 * Binary search keeps this cheap enough to run while dragging a resize handle.
 * A minimum of 1 mm is returned even for an impossible box.
 */
export function fitRichTextFontSize(content: string, options: FitRichTextOptions): number {
  const min = options.minFontSizeMm ?? 1;
  const max = options.maxFontSizeMm ?? 50;
  if (!Number.isFinite(options.widthMm) || options.widthMm <= 0) return min;
  if (!Number.isFinite(options.heightMm) || options.heightMm <= 0) return min;
  const segments = parseRichText(content);
  const lineHeight = options.lineHeight > 0 ? options.lineHeight : 1.2;

  const fits = (size: number): boolean => {
    const lines = wrapRichText(segments, { widthMm: options.widthMm, fontSizeMm: size });
    if (lines.length * size * lineHeight > options.heightMm + 1e-6) return false;
    return lines.every((line) => line.widthMm <= options.widthMm + 1e-6);
  };

  let low = min;
  let high = Math.max(min, max);
  let best = min;
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2;
    if (fits(middle)) {
      best = middle;
      low = middle;
    } else {
      high = middle;
    }
  }
  return Math.max(min, Math.round(best * 10) / 10);
}
