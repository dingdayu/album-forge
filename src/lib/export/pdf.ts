import 'server-only';

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFName, PDFString, rgb, type PDFFont } from 'pdf-lib';

import type { AlbumDetail, AlbumPageDetail } from '@/lib/albums/types';
import { wrapText } from '@/lib/text/wrap';

import { iccProfile } from './color';
import type { ExportColorSpace } from './job-types';
import type { ExportPageRender } from './types';

const POINTS_PER_MM = 72 / 25.4;

export interface PdfPageInput {
  page: AlbumPageDetail;
  render: ExportPageRender;
}

interface TextTypography {
  fontSizeMm: number;
  color: string;
  fontFamily: string;
  lineHeight: number;
}

const DEFAULT_TYPOGRAPHY: TextTypography = {
  fontSizeMm: 3.2,
  color: '#5b4a3a',
  fontFamily: 'Helvetica',
  lineHeight: 1.2,
};

const FONT_FILES: ReadonlyArray<[string, string]> = [
  ['Ma Shan Zheng', 'MaShanZheng-Regular.ttf'],
  ['Smiley Sans', 'SmileySans-Oblique.ttf'],
  ['LXGW WenKai', 'LXGWWenKai-Regular.ttf'],
];

function readTypography(value: unknown): TextTypography {
  if (typeof value !== 'object' || value === null) return DEFAULT_TYPOGRAPHY;
  const record = value as Record<string, unknown>;
  return {
    fontSizeMm:
      typeof record.fontSizeMm === 'number' && record.fontSizeMm > 0
        ? record.fontSizeMm
        : DEFAULT_TYPOGRAPHY.fontSizeMm,
    color: typeof record.color === 'string' ? record.color : DEFAULT_TYPOGRAPHY.color,
    fontFamily:
      typeof record.fontFamily === 'string' ? record.fontFamily : DEFAULT_TYPOGRAPHY.fontFamily,
    lineHeight:
      typeof record.lineHeight === 'number' && record.lineHeight > 0
        ? record.lineHeight
        : DEFAULT_TYPOGRAPHY.lineHeight,
  };
}

function fontFileFor(family: string): string | null {
  for (const [name, file] of FONT_FILES) {
    if (family.toLowerCase().includes(name.toLowerCase())) return file;
  }
  return null;
}

function hexColor(value: string): ReturnType<typeof rgb> {
  const match = /^#([0-9a-f]{6})$/i.exec(value);
  if (!match) return rgb(0.25, 0.18, 0.13);
  const number = Number.parseInt(match[1]!, 16);
  return rgb(((number >> 16) & 0xff) / 255, ((number >> 8) & 0xff) / 255, (number & 0xff) / 255);
}

function pdfxMetadata(colorSpace: ExportColorSpace): string {
  const identifier = colorSpace === 'cmyk' ? 'Generic CMYK' : 'sRGB IEC61966-2.1';
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
   xmlns:pdfxid="http://www.npes.org/pdfx/ns/id/"
   xmlns:dc="http://purl.org/dc/elements/1.1/"
   pdfxid:GTS_PDFXVersion="PDF/X-4"
   pdfxid:GTS_PDFXConformance="PDF/X-4">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">AlbumForge Studio export</rdf:li></rdf:Alt></dc:title>
   <pdfxid:OutputConditionIdentifier>${identifier}</pdfxid:OutputConditionIdentifier>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

interface DrawTextContext {
  pdf: PDFDocument;
  fontCache: Map<string, PDFFont>;
  pageWidthMm: number;
  pageHeightMm: number;
  bleedMm: number;
}

async function fontFor(context: DrawTextContext, family: string): Promise<PDFFont> {
  // PDF/X requires embedded fonts. Use the bundled Kai face as the fallback
  // for generic sans/serif families so Latin and CJK text stay embedded.
  const file = fontFileFor(family) ?? 'LXGWWenKai-Regular.ttf';
  const cached = context.fontCache.get(file);
  if (cached) return cached;
  const bytes = await readFile(path.join(process.cwd(), 'public', 'fonts', file));
  const font = await context.pdf.embedFont(bytes, { subset: true });
  context.fontCache.set(file, font);
  return font;
}

async function drawPageTexts(page: AlbumPageDetail, context: DrawTextContext): Promise<void> {
  const pdfPage = context.pdf.getPages()[context.pdf.getPageCount() - 1]!;
  const ptPerMm = POINTS_PER_MM;
  for (const text of page.texts ?? []) {
    if (!text.content.trim()) continue;
    const typography = readTypography(text.typography);
    const fontSize = typography.fontSizeMm * ptPerMm;
    const lineHeight = fontSize * typography.lineHeight;
    const boxLeft = (context.bleedMm + (text.positionX ?? 0) * context.pageWidthMm) * ptPerMm;
    const boxTop =
      context.bleedMm * ptPerMm +
      (context.pageHeightMm - (context.bleedMm + (text.positionY ?? 0) * context.pageHeightMm)) *
        ptPerMm;
    const boxWidth = (text.width ?? 1) * context.pageWidthMm * ptPerMm;
    const font = await fontFor(context, typography.fontFamily);
    const color = hexColor(typography.color);
    const lines = wrapText(text.content, {
      widthMm: (text.width ?? 1) * context.pageWidthMm,
      fontSizeMm: typography.fontSizeMm,
    });
    for (const [index, line] of lines.entries()) {
      if (!line) continue;
      const width = font.widthOfTextAtSize(line, fontSize);
      const x =
        text.alignment === 'right'
          ? boxLeft + boxWidth - width
          : text.alignment === 'center'
            ? boxLeft + boxWidth / 2 - width / 2
            : boxLeft;
      pdfPage.drawText(line, {
        x,
        y: boxTop - fontSize * 0.82 - index * lineHeight,
        size: fontSize,
        font,
        color,
      });
    }
  }
}

export interface BuildPdfOptions {
  colorSpace?: ExportColorSpace;
  /** Draw page texts as vector PDF text. Defaults to true. */
  drawText?: boolean;
}

export async function buildAlbumPdf(
  album: AlbumDetail,
  pages: readonly PdfPageInput[],
  options: BuildPdfOptions = {},
): Promise<Uint8Array> {
  const colorSpace = options.colorSpace ?? 'srgb';
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(album.name);
  pdf.setCreator('AlbumForge Studio');
  pdf.setProducer('AlbumForge Studio');
  pdf.setCreationDate(new Date());

  const profile = await iccProfile(colorSpace);
  const profileStream = pdf.context.flateStream(profile);
  const profileRef = pdf.context.register(profileStream);
  const outputIntent = pdf.context.obj({
    Type: PDFName.of('OutputIntent'),
    S: PDFName.of('GTS_PDFX'),
    OutputConditionIdentifier: PDFString.of(
      colorSpace === 'cmyk' ? 'Generic CMYK' : 'sRGB IEC61966-2.1',
    ),
    Info: PDFString.of(colorSpace === 'cmyk' ? 'Generic CMYK' : 'sRGB IEC61966-2.1'),
    DestOutputProfile: profileRef,
  });
  pdf.catalog.set(PDFName.of('OutputIntents'), pdf.context.obj([outputIntent]));
  pdf.catalog.set(
    PDFName.of('Metadata'),
    pdf.context.register(
      pdf.context.stream(pdfxMetadata(colorSpace), {
        Type: 'Metadata',
        Subtype: 'XML',
      }),
    ),
  );

  const fontCache = new Map<string, PDFFont>();
  for (const item of pages) {
    const bleed = album.bleedMm * POINTS_PER_MM;
    const trimWidth = item.page.pageWidthMm * POINTS_PER_MM;
    const trimHeight = item.page.pageHeightMm * POINTS_PER_MM;
    const width = trimWidth + bleed * 2;
    const height = trimHeight + bleed * 2;
    const page = pdf.addPage([width, height]);
    page.setMediaBox(0, 0, width, height);
    page.setCropBox(0, 0, width, height);
    page.setBleedBox(0, 0, width, height);
    page.setTrimBox(bleed, bleed, trimWidth, trimHeight);
    const image = await pdf.embedJpg(item.render.bytes);
    page.drawImage(image, { x: 0, y: 0, width, height });
    if (options.drawText !== false) {
      await drawPageTexts(item.page, {
        pdf,
        fontCache,
        pageWidthMm: item.page.pageWidthMm,
        pageHeightMm: item.page.pageHeightMm,
        bleedMm: album.bleedMm,
      });
    }
  }

  return pdf.save();
}
