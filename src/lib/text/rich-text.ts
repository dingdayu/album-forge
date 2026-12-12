/**
 * Lightweight inline rich text for album captions.
 *
 * Supported inline syntax:
 * - `**text**` bold
 * - `*text*` italic
 * - `{c:#ff0000}text{/c}` colour
 * - `{s:8}text{/s}` font size in millimetres
 *
 * Styling is stored in the text content itself, so no schema change is needed.
 * Whole-box emphasis/colour/size lives in the typography flags and is merged at
 * render time.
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
  color: string | null;
  /** Absolute font size override in millimetres, or null to use the box size. */
  fontSizeMm: number | null;
  /** CSS font stack override, or null to use the box family. */
  fontFamily: string | null;
  underline: boolean;
}

export interface RichLine {
  segments: RichSegment[];
  widthMm: number;
  /** Maximum run size on the line multiplied by the line-height factor. */
  heightMm: number;
}

export interface RichWrapOptions extends WrapTextOptions {
  lineHeight?: number;
  /** Multiplier for explicit inline font sizes (auto-fit uses this). */
  sizeScale?: number;
}

const MAX_LINES = 500;
const MAX_INLINE_FONT_MM = 100;

function plainSegment(text: string): RichSegment {
  return {
    text,
    bold: false,
    italic: false,
    color: null,
    fontSizeMm: null,
    fontFamily: null,
    underline: false,
  };
}

function sameStyle(left: RichSegment, right: RichSegment): boolean {
  return (
    left.bold === right.bold &&
    left.italic === right.italic &&
    left.color === right.color &&
    left.fontSizeMm === right.fontSizeMm &&
    left.fontFamily === right.fontFamily &&
    left.underline === right.underline
  );
}

function mergeSegments(segments: readonly RichSegment[]): RichSegment[] {
  const merged: RichSegment[] = [];
  for (const segment of segments) {
    if (segment.text.length === 0) continue;
    const last = merged[merged.length - 1];
    if (last && sameStyle(last, segment)) {
      last.text += segment.text;
    } else {
      merged.push({ ...segment });
    }
  }
  return merged;
}

/** Split bold/italic markers, then recurse into colour/size tags. */
function parseEmphasis(content: string, bold = false, italic = false): RichSegment[] {
  const segments: RichSegment[] = [];
  let cursor = 0;
  while (cursor < content.length) {
    const boldStart = content.indexOf('**', cursor);
    const italicStart = content.indexOf('*', cursor);
    let start = -1;
    let marker = '';
    let toggles: { bold: boolean; italic: boolean } | null = null;

    if (boldStart !== -1 && (italicStart === -1 || boldStart <= italicStart)) {
      start = boldStart;
      marker = '**';
      toggles = { bold: !bold, italic };
    } else if (italicStart !== -1) {
      start = italicStart;
      marker = '*';
      toggles = { bold, italic: !italic };
    }

    if (start === -1 || toggles === null) {
      segments.push({
        ...plainSegment(content.slice(cursor)),
        bold,
        italic,
      });
      break;
    }

    if (start > cursor) {
      segments.push({ ...plainSegment(content.slice(cursor, start)), bold, italic });
    }

    const close = content.indexOf(marker, start + marker.length);
    if (close === -1) {
      segments.push({ ...plainSegment(content.slice(start)), bold, italic });
      break;
    }

    const inner = content.slice(start + marker.length, close);
    segments.push(...parseEmphasis(inner, toggles.bold, toggles.italic));
    cursor = close + marker.length;
  }
  return segments;
}

interface InlineStyle {
  color: string | null;
  fontSizeMm: number | null;
  fontFamily: string | null;
  underline: boolean;
}

function parseColorSize(text: string, style: InlineStyle): RichSegment[] {
  const segments: RichSegment[] = [];
  let cursor = 0;
  const pattern = /\{c:(#[0-9a-fA-F]{3,8})\}|\{s:([\d.]+)\}|\{f:([^}]+)\}|\{u\}/g;

  while (cursor < text.length) {
    pattern.lastIndex = cursor;
    const match = pattern.exec(text);
    if (!match || match.index === undefined) {
      segments.push(
        ...mergeSegments([
          {
            ...plainSegment(text.slice(cursor)),
            ...styleToSegment(style),
          },
        ]),
      );
      break;
    }

    const start = match.index;
    if (start > cursor) {
      segments.push({
        ...plainSegment(text.slice(cursor, start)),
        ...styleToSegment(style),
      });
    }

    const kind = match[1] ? 'color' : match[2] ? 'size' : match[3] ? 'font' : 'underline';
    const closing =
      kind === 'color' ? '{/c}' : kind === 'size' ? '{/s}' : kind === 'font' ? '{/f}' : '{/u}';
    const close = text.indexOf(closing, start + match[0].length);
    if (close === -1) {
      segments.push({
        ...plainSegment(match[0]),
        ...styleToSegment(style),
      });
      cursor = start + match[0].length;
      continue;
    }

    const inner = text.slice(start + match[0].length, close);
    const nextStyle: InlineStyle =
      kind === 'color'
        ? { ...style, color: normalizeColor(match[1] ?? '') }
        : kind === 'size'
          ? { ...style, fontSizeMm: normalizeSize(match[2] ?? '') }
          : kind === 'font'
            ? { ...style, fontFamily: normalizeFontFamily(match[3] ?? '') }
            : { ...style, underline: true };
    segments.push(...parseColorSize(inner, nextStyle));
    cursor = close + closing.length;
  }

  return segments;
}

function styleToSegment(
  style: InlineStyle,
): Pick<RichSegment, 'color' | 'fontSizeMm' | 'fontFamily' | 'underline'> {
  return {
    color: style.color,
    fontSizeMm: style.fontSizeMm,
    fontFamily: style.fontFamily,
    underline: style.underline,
  };
}

function normalizeFontFamily(value: string): string | null {
  const family = value.trim();
  return family.length > 0 && family.length <= 160 ? family : null;
}

function normalizeColor(value: string): string | null {
  const color = value.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(color) || /^#[0-9a-f]{6}$/.test(color)) return color;
  return null;
}

function normalizeSize(value: string): number | null {
  const size = Number(value);
  if (!Number.isFinite(size) || size <= 0 || size > MAX_INLINE_FONT_MM) return null;
  return Math.round(size * 10) / 10;
}

export function parseRichText(content: string): RichSegment[] {
  const styled = parseColorSize(content, {
    color: null,
    fontSizeMm: null,
    fontFamily: null,
    underline: false,
  });
  const runs = styled.flatMap((segment) =>
    parseEmphasis(segment.text, segment.bold, segment.italic).map((run) => ({
      ...run,
      color: segment.color,
      fontSizeMm: segment.fontSizeMm,
      fontFamily: segment.fontFamily,
      underline: segment.underline,
    })),
  );
  return mergeSegments(runs);
}

export function richTextPlainText(content: string): string {
  return parseRichText(content)
    .map((segment) => segment.text)
    .join('');
}

function styleFactor(bold: boolean, italic: boolean): number {
  return (bold ? 1.05 : 1) * (italic ? 1.02 : 1);
}

function segmentWidthMm(segment: RichSegment, baseFontSizeMm: number, sizeScale: number): number {
  const explicit = segment.fontSizeMm;
  const size =
    explicit !== null && Number.isFinite(sizeScale) && sizeScale > 0
      ? explicit * sizeScale
      : baseFontSizeMm;
  if (!Number.isFinite(size) || size <= 0) return 0;
  const factor = styleFactor(segment.bold, segment.italic);
  let em = 0;
  for (const char of segment.text) {
    em += charWidthEm(char) * factor;
  }
  return em * size;
}

export function measureRichWidthMm(
  segments: readonly RichSegment[],
  fontSizeMm: number,
  sizeScale = 1,
): number {
  if (!Number.isFinite(fontSizeMm) || fontSizeMm <= 0) return 0;
  return segments.reduce(
    (total, segment) => total + segmentWidthMm(segment, fontSizeMm, sizeScale),
    0,
  );
}

type Token =
  | {
      type: 'word' | 'char' | 'space';
      text: string;
      bold: boolean;
      italic: boolean;
      color: string | null;
      fontSizeMm: number | null;
      fontFamily: string | null;
      underline: boolean;
    }
  | {
      type: 'newline';
      text: '\n';
      bold: boolean;
      italic: boolean;
      color: null;
      fontSizeMm: null;
      fontFamily: null;
      underline: false;
    };

function tokenize(segments: readonly RichSegment[]): Token[] {
  const tokens: Token[] = [];
  for (const segment of segments) {
    let word = '';
    let wordStyle = {
      bold: segment.bold,
      italic: segment.italic,
      color: segment.color,
      fontSizeMm: segment.fontSizeMm,
      fontFamily: segment.fontFamily,
      underline: segment.underline,
    };
    const flush = (): void => {
      if (word) {
        tokens.push({ type: 'word', text: word, ...wordStyle });
        word = '';
      }
    };
    for (const char of segment.text) {
      if (char === '\n') {
        flush();
        tokens.push({
          type: 'newline',
          text: '\n',
          bold: segment.bold,
          italic: segment.italic,
          color: null,
          fontSizeMm: null,
          fontFamily: null,
          underline: false,
        });
        continue;
      }
      const codePoint = char.codePointAt(0) ?? 0;
      if (/\s/u.test(char)) {
        flush();
        tokens.push({
          type: 'space',
          text: char,
          bold: segment.bold,
          italic: segment.italic,
          color: segment.color,
          fontSizeMm: segment.fontSizeMm,
          fontFamily: segment.fontFamily,
          underline: segment.underline,
        });
      } else if (isCjkCodePoint(codePoint)) {
        flush();
        tokens.push({
          type: 'char',
          text: char,
          bold: segment.bold,
          italic: segment.italic,
          color: segment.color,
          fontSizeMm: segment.fontSizeMm,
          fontFamily: segment.fontFamily,
          underline: segment.underline,
        });
      } else {
        if (
          word &&
          (wordStyle.bold !== segment.bold ||
            wordStyle.italic !== segment.italic ||
            wordStyle.color !== segment.color ||
            wordStyle.fontSizeMm !== segment.fontSizeMm ||
            wordStyle.fontFamily !== segment.fontFamily ||
            wordStyle.underline !== segment.underline)
        ) {
          flush();
        }
        wordStyle = {
          bold: segment.bold,
          italic: segment.italic,
          color: segment.color,
          fontSizeMm: segment.fontSizeMm,
          fontFamily: segment.fontFamily,
          underline: segment.underline,
        };
        word += char;
      }
    }
    flush();
  }
  return tokens;
}

function appendToken(line: RichSegment[], token: Token): void {
  if (!token.text) return;
  const last = line[line.length - 1];
  if (
    last &&
    last.bold === token.bold &&
    last.italic === token.italic &&
    last.color === token.color &&
    last.fontSizeMm === token.fontSizeMm &&
    last.fontFamily === token.fontFamily &&
    last.underline === token.underline
  ) {
    last.text += token.text;
  } else {
    line.push({
      text: token.text,
      bold: token.bold,
      italic: token.italic,
      color: token.color,
      fontSizeMm: token.fontSizeMm,
      fontFamily: token.fontFamily,
      underline: token.underline,
    });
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

function tokenWidthMm(token: Token, baseFontSizeMm: number, sizeScale: number): number {
  return segmentWidthMm(
    {
      text: token.text,
      bold: token.bold,
      italic: token.italic,
      color: token.color,
      fontSizeMm: token.fontSizeMm,
      fontFamily: token.fontFamily,
      underline: token.underline,
    },
    baseFontSizeMm,
    sizeScale,
  );
}

function lineMetrics(
  segments: readonly RichSegment[],
  baseFontSizeMm: number,
  lineHeight: number,
  sizeScale: number,
): { widthMm: number; heightMm: number } {
  const sizes = segments.map((segment) =>
    segment.fontSizeMm !== null ? segment.fontSizeMm * sizeScale : baseFontSizeMm,
  );
  const maxSize = sizes.length > 0 ? Math.max(...sizes) : baseFontSizeMm;
  return {
    widthMm: measureRichWidthMm(segments, baseFontSizeMm, sizeScale),
    heightMm: maxSize * lineHeight,
  };
}

/** Wrap styled runs into lines that fit the box width. */
export function wrapRichText(
  segments: readonly RichSegment[],
  options: RichWrapOptions,
): RichLine[] {
  const { widthMm, fontSizeMm } = options;
  const lineHeight =
    options.lineHeight !== undefined &&
    Number.isFinite(options.lineHeight) &&
    options.lineHeight > 0
      ? options.lineHeight
      : 1.2;
  const sizeScale =
    options.sizeScale !== undefined && Number.isFinite(options.sizeScale) && options.sizeScale > 0
      ? options.sizeScale
      : 1;
  if (
    !Number.isFinite(widthMm) ||
    widthMm <= 0 ||
    !Number.isFinite(fontSizeMm) ||
    fontSizeMm <= 0
  ) {
    return richTextPlainTextSegments(segments)
      .split(/\r?\n/)
      .map((text) => {
        const lineSegments = text ? [plainSegment(text)] : [];
        return {
          segments: lineSegments,
          ...lineMetrics(lineSegments, fontSizeMm, lineHeight, sizeScale),
        };
      });
  }

  const tokens = tokenize(segments);
  const lines: RichLine[] = [];
  let line: RichSegment[] = [];
  let lineWidth = 0;

  const pushLine = (): void => {
    const trimmed = trimLine(line);
    lines.push({
      segments: trimmed,
      ...lineMetrics(trimmed, fontSizeMm, lineHeight, sizeScale),
    });
    line = [];
    lineWidth = 0;
  };

  const addToken = (token: Token): void => {
    appendToken(line, token);
    lineWidth += tokenWidthMm(token, fontSizeMm, sizeScale);
  };

  for (const token of tokens) {
    if (lines.length >= MAX_LINES) break;
    if (token.type === 'newline') {
      pushLine();
      continue;
    }
    if (token.type === 'space' && lineWidth === 0) continue;
    const width = tokenWidthMm(token, fontSizeMm, sizeScale);
    if (lineWidth + width <= widthMm + 1e-9) {
      addToken(token);
      continue;
    }
    if (line.length > 0) pushLine();
    if (token.type === 'space' || lines.length >= MAX_LINES) continue;
    if (width <= widthMm + 1e-9) {
      addToken(token);
      continue;
    }
    // A word or character wider than the box: split it character by character.
    for (const char of token.text) {
      const charWidth = tokenWidthMm({ ...token, text: char }, fontSizeMm, sizeScale);
      if (lineWidth > 0 && lineWidth + charWidth > widthMm + 1e-9) pushLine();
      appendToken(line, { ...token, text: char });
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
  /** Stored base size; explicit inline sizes scale by candidate/authored. */
  authoredBaseFontSizeMm?: number;
  scaleInlineSizes?: boolean;
}

/**
 * Largest base font size whose wrapped text fits the box width and height.
 *
 * Explicit inline sizes are absolute, so they do not shrink with the base size.
 * Binary search keeps this cheap enough to run while dragging a resize handle.
 */
export function fitRichTextFontSize(content: string, options: FitRichTextOptions): number {
  const min = options.minFontSizeMm ?? 1;
  const max = options.maxFontSizeMm ?? 50;
  if (!Number.isFinite(options.widthMm) || options.widthMm <= 0) return min;
  if (!Number.isFinite(options.heightMm) || options.heightMm <= 0) return min;
  const segments = parseRichText(content);
  const lineHeight = options.lineHeight > 0 ? options.lineHeight : 1.2;
  const authoredBase =
    options.authoredBaseFontSizeMm !== undefined && options.authoredBaseFontSizeMm > 0
      ? options.authoredBaseFontSizeMm
      : 1;

  const fits = (size: number): boolean => {
    const sizeScale = options.scaleInlineSizes ? size / authoredBase : 1;
    const lines = wrapRichText(segments, {
      widthMm: options.widthMm,
      fontSizeMm: size,
      lineHeight,
      sizeScale,
    });
    const height = lines.reduce((total, line) => total + line.heightMm, 0);
    if (height > options.heightMm + 1e-6) return false;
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
