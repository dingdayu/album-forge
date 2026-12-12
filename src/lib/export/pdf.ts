import 'server-only';

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument,
  PDFName,
  PDFString,
  clip,
  closePath,
  degrees,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  type PDFFont,
} from 'pdf-lib';

import type { AlbumDetail, AlbumPageDetail } from '@/lib/albums/types';
import { parseRichText, wrapRichText } from '@/lib/text/rich-text';
import {
  effectiveFontSizeMm,
  inlineFontScale,
  readTextTypography,
  sortTextsByZ,
} from '@/lib/text/typography';

import { iccProfile } from './color';
import type { ExportColorSpace } from './job-types';
import type { ExportPageRender } from './types';

const POINTS_PER_MM = 72 / 25.4;

export interface PdfPageInput {
  page: AlbumPageDetail;
  render: ExportPageRender;
}

const FONT_FILES: ReadonlyArray<[string, string]> = [
  ['Ma Shan Zheng', 'MaShanZheng-Regular.ttf'],
  ['Smiley Sans', 'SmileySans-Oblique.ttf'],
  ['LXGW WenKai', 'LXGWWenKai-Regular.ttf'],
];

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
  for (const text of sortTextsByZ(page.texts ?? [])) {
    if (!text.content.trim()) continue;
    const typography = readTextTypography(text.typography);
    const widthMm = (text.width ?? 1) * context.pageWidthMm;
    const storedHeightMm = text.height != null ? text.height * context.pageHeightMm : null;
    const fontSizeMm = effectiveFontSizeMm(
      typography,
      text.content,
      widthMm,
      storedHeightMm ?? context.pageHeightMm * 0.1,
    );
    const fontSize = fontSizeMm * ptPerMm;
    const boxLeft = (context.bleedMm + (text.positionX ?? 0) * context.pageWidthMm) * ptPerMm;
    const boxTop =
      context.bleedMm * ptPerMm +
      (context.pageHeightMm - (context.bleedMm + (text.positionY ?? 0) * context.pageHeightMm)) *
        ptPerMm;
    const boxWidth = widthMm * ptPerMm;
    const inlineScale = inlineFontScale(typography, fontSizeMm);
    const lines = wrapRichText(parseRichText(text.content), {
      widthMm,
      fontSizeMm,
      lineHeight: typography.lineHeight,
      sizeScale: inlineScale,
    });
    const boxHeightMm =
      storedHeightMm ??
      Math.max(
        fontSizeMm,
        lines.reduce((total, line) => total + line.heightMm, 0),
      );
    const boxHeight = boxHeightMm * ptPerMm;

    pdfPage.pushOperators(
      pushGraphicsState(),
      moveTo(boxLeft, boxTop - boxHeight),
      lineTo(boxLeft + boxWidth, boxTop - boxHeight),
      lineTo(boxLeft + boxWidth, boxTop),
      lineTo(boxLeft, boxTop),
      closePath(),
      clip(),
      endPath(),
    );

    let lineOffset = 0;
    for (const line of lines) {
      if (line.segments.length === 0) {
        lineOffset += line.heightMm * ptPerMm;
        continue;
      }
      const segmentSizes = line.segments.map(
        (segment) =>
          (segment.fontSizeMm !== null ? segment.fontSizeMm * inlineScale : fontSizeMm) * ptPerMm,
      );
      const segmentFonts: PDFFont[] = [];
      for (const segment of line.segments) {
        segmentFonts.push(await fontFor(context, segment.fontFamily ?? typography.fontFamily));
      }
      const segmentWidths = line.segments.map((segment, index) =>
        segmentFonts[index]!.widthOfTextAtSize(segment.text, segmentSizes[index]!),
      );
      const lineWidth = segmentWidths.reduce((total, width) => total + width, 0);
      let cursor =
        text.alignment === 'right'
          ? boxLeft + boxWidth - lineWidth
          : text.alignment === 'center'
            ? boxLeft + boxWidth / 2 - lineWidth / 2
            : boxLeft;
      const lineFontSize = Math.max(
        fontSize,
        ...line.segments.map(
          (segment) =>
            (segment.fontSizeMm !== null ? segment.fontSizeMm * inlineScale : fontSizeMm) * ptPerMm,
        ),
      );
      const y = boxTop - lineFontSize * 0.82 - lineOffset;
      for (const [index, segment] of line.segments.entries()) {
        if (segment.text.length > 0) {
          const size = segmentSizes[index]!;
          const font = segmentFonts[index]!;
          const color = hexColor(segment.color ?? typography.color);
          const bold = segment.bold || typography.bold;
          const italic = segment.italic || typography.italic;
          const skew = italic ? degrees(12) : undefined;
          pdfPage.drawText(segment.text, {
            x: cursor,
            y,
            size,
            font,
            color,
            xSkew: skew,
          });
          if (bold) {
            pdfPage.drawText(segment.text, {
              x: cursor + Math.max(0.05, size * 0.01),
              y,
              size,
              font,
              color,
              xSkew: skew,
            });
          }
          const width = segmentWidths[index]!;
          if (segment.underline) {
            pdfPage.drawLine({
              start: { x: cursor, y: y - size * 0.12 },
              end: { x: cursor + width, y: y - size * 0.12 },
              thickness: Math.max(0.5, size * 0.05),
              color,
            });
          }
          cursor += width;
        }
      }
      lineOffset += line.heightMm * ptPerMm;
    }

    pdfPage.pushOperators(popGraphicsState());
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
