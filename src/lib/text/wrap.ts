/**
 * Deterministic text wrapping for the designer and print renderers.
 *
 * The browser preview and the server renderers must agree on where a line
 * breaks, so this module uses a small, font-independent width estimate rather
 * than DOM measurement or font-specific metrics. It is intentionally
 * approximate: it keeps CJK and Latin text readable and stable at any DPI.
 *
 * Explicit `\n` always starts a new line. Latin words are kept together when
 * possible; a word longer than the box is split character by character.
 */

export interface WrapTextOptions {
  /** Available line width in millimetres. */
  widthMm: number;
  /** Font size in millimetres. */
  fontSizeMm: number;
}

const MAX_LINES = 500;

export function isCjkCodePoint(codePoint: number): boolean {
  return (
    (codePoint >= 0x2e80 && codePoint <= 0x9fff) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe4f) ||
    (codePoint >= 0xff00 && codePoint <= 0xffef) ||
    (codePoint >= 0x20000 && codePoint <= 0x3fffd)
  );
}

function isSpace(char: string): boolean {
  return /\s/u.test(char);
}

/** Approximate advance width in em units for one Unicode code point. */
export function charWidthEm(char: string): number {
  if (isSpace(char)) return 0.3;
  if (/[iljI|.,:;'`!]/.test(char)) return 0.3;
  if (/[mwMW@%&]/.test(char)) return 0.9;
  if (/[A-Z0-9]/.test(char)) return 0.62;
  if (/[a-z]/.test(char)) return 0.52;
  const codePoint = char.codePointAt(0) ?? 0;
  if (isCjkCodePoint(codePoint)) return 1;
  if (codePoint >= 0x1f300) return 1;
  return 0.55;
}

export function measureTextMm(text: string, fontSizeMm: number): number {
  if (!Number.isFinite(fontSizeMm) || fontSizeMm <= 0) return 0;
  let em = 0;
  for (const char of text) {
    em += charWidthEm(char);
  }
  return em * fontSizeMm;
}

function tokenize(paragraph: string): string[] {
  const tokens: string[] = [];
  let word = '';
  for (const char of paragraph) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (isSpace(char) || isCjkCodePoint(codePoint)) {
      if (word) {
        tokens.push(word);
        word = '';
      }
      tokens.push(char);
    } else {
      word += char;
    }
  }
  if (word) tokens.push(word);
  return tokens;
}

function splitToken(token: string, widthMm: number, fontSizeMm: number): string[] {
  const chunks: string[] = [];
  let chunk = '';
  for (const char of token) {
    if (chunk && measureTextMm(chunk + char, fontSizeMm) > widthMm) {
      chunks.push(chunk);
      chunk = char;
    } else {
      chunk += char;
    }
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

function wrapParagraph(paragraph: string, widthMm: number, fontSizeMm: number): string[] {
  if (paragraph.length === 0) return [''];
  const tokens = tokenize(paragraph);
  const lines: string[] = [];
  let line = '';

  const flush = (): void => {
    lines.push(line.trimEnd());
    line = '';
    if (lines.length >= MAX_LINES) return;
  };

  for (const token of tokens) {
    if (lines.length >= MAX_LINES) break;
    if (isSpace(token) && line.length === 0) continue;
    const candidate = line + token;
    if (measureTextMm(candidate, fontSizeMm) <= widthMm + 1e-9) {
      line = candidate;
      continue;
    }

    if (line.trim().length > 0) flush();
    if (isSpace(token) || lines.length >= MAX_LINES) continue;

    if (measureTextMm(token, fontSizeMm) <= widthMm + 1e-9) {
      line = token;
      continue;
    }

    const chunks = splitToken(token, widthMm, fontSizeMm);
    lines.push(...chunks.slice(0, -1));
    line = chunks[chunks.length - 1] ?? '';
  }

  if (lines.length < MAX_LINES) lines.push(line.trimEnd());
  return lines.slice(0, MAX_LINES);
}

/**
 * Wrap text into lines that fit `widthMm` at `fontSizeMm`.
 *
 * The result always has at least one line, so an empty text still has a
 * measurable box height.
 */
export function wrapText(text: string, options: WrapTextOptions): string[] {
  const { widthMm, fontSizeMm } = options;
  if (
    !Number.isFinite(widthMm) ||
    widthMm <= 0 ||
    !Number.isFinite(fontSizeMm) ||
    fontSizeMm <= 0
  ) {
    return text.split(/\r?\n/).slice(0, MAX_LINES);
  }
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    if (lines.length >= MAX_LINES) break;
    const wrapped = wrapParagraph(paragraph, widthMm, fontSizeMm);
    for (const line of wrapped) {
      if (lines.length >= MAX_LINES) break;
      lines.push(line);
    }
  }
  return lines.length > 0 ? lines : [''];
}

/** Height of a wrapped text box in millimetres. */
export function textBoxHeightMm(
  text: string,
  options: WrapTextOptions & { lineHeight: number },
): number {
  const lineHeight =
    Number.isFinite(options.lineHeight) && options.lineHeight > 0 ? options.lineHeight : 1.2;
  return wrapText(text, options).length * options.fontSizeMm * lineHeight;
}
