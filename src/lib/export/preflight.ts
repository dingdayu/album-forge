import 'server-only';

import { PDFDocument, PDFName } from 'pdf-lib';

import { runVerapdf, type ExternalPreflightResult } from './external-preflight';

export type PreflightSeverity = 'error' | 'warning' | 'info';

export interface PreflightIssue {
  code: string;
  severity: PreflightSeverity;
  message: string;
  page?: number;
}

export interface PreflightReport {
  /** Structural checks passed. External PDF/X certification is never implied. */
  status: 'passed' | 'warnings' | 'failed';
  certifiedPdfX: boolean;
  tool: 'structural' | 'verapdf';
  external: ExternalPreflightResult | null;
  pageCount: number;
  issues: PreflightIssue[];
  checkedAt: string;
}

/**
 * Structural PDF/X-shaped preflight.
 *
 * This validates the boxes, output intent and metadata AlbumForge itself emits.
 * It is deliberately not a PDF/X validator: veraPDF or Ghostscript preflight is
 * still required before claiming certification.
 */
export async function preflightPdf(bytes: Uint8Array): Promise<PreflightReport> {
  const issues: PreflightIssue[] = [];
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    return {
      status: 'failed',
      certifiedPdfX: false,
      tool: 'structural',
      external: null,
      pageCount: 0,
      issues: [
        {
          code: 'pdf_unreadable',
          severity: 'error',
          message: 'the generated PDF could not be parsed',
        },
      ],
      checkedAt: new Date().toISOString(),
    };
  }

  const pages = document.getPages();
  if (pages.length === 0) {
    issues.push({
      code: 'no_pages',
      severity: 'error',
      message: 'the PDF contains no pages',
    });
  }

  const raw = Buffer.from(bytes).toString('latin1');
  if (!/\/BleedBox\b/.test(raw)) {
    issues.push({
      code: 'bleed_box_missing',
      severity: 'error',
      message: 'the PDF has no BleedBox',
    });
  }
  if (!/\/TrimBox\b/.test(raw)) {
    issues.push({
      code: 'trim_box_missing',
      severity: 'error',
      message: 'the PDF has no TrimBox',
    });
  }

  if (!document.catalog.get(PDFName.of('OutputIntents'))) {
    issues.push({
      code: 'output_intent_missing',
      severity: 'error',
      message: 'the PDF has no OutputIntent',
    });
  }
  if (!document.catalog.get(PDFName.of('Metadata'))) {
    issues.push({
      code: 'xmp_missing',
      severity: 'error',
      message: 'the PDF has no XMP metadata stream',
    });
  }

  if (!/GTS_PDFXVersion\s*=\s*"?PDF\/X-4/i.test(raw)) {
    issues.push({
      code: 'pdfx_marker_missing',
      severity: 'error',
      message: 'XMP does not declare PDF/X-4',
    });
  }
  if (!/\/(FontFile2|FontFile3|FontFile)[\s/]/.test(raw)) {
    issues.push({
      code: 'font_not_embedded',
      severity: 'warning',
      message: 'no embedded font stream was detected',
    });
  }

  const external = await runVerapdf(bytes);
  if (!external.available) {
    issues.push({
      code: 'external_preflight_unavailable',
      severity: 'info',
      message: 'veraPDF is not installed; only structural checks ran',
    });
  } else if (!external.passed) {
    issues.push({
      code: 'verapdf_failed',
      severity: 'error',
      message: 'veraPDF did not validate the PDF as PDF/X-4',
    });
  }

  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.filter((issue) => issue.severity === 'warning').length;
  return {
    status: errors > 0 ? 'failed' : warnings > 0 ? 'warnings' : 'passed',
    certifiedPdfX: external.available && external.passed,
    tool: external.available ? 'verapdf' : 'structural',
    external,
    pageCount: pages.length,
    issues,
    checkedAt: new Date().toISOString(),
  };
}
