import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import { preflightPdf } from '@/lib/export/preflight';

describe('structural PDF preflight', () => {
  it('rejects unreadable bytes', async () => {
    const report = await preflightPdf(new TextEncoder().encode('not a pdf'));
    expect(report.status).toBe('failed');
    expect(report.issues[0]?.code).toBe('pdf_unreadable');
    expect(report.certifiedPdfX).toBe(false);
  });

  it('flags a PDF without output intent, boxes or PDF/X metadata', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([300, 300]);
    const bytes = await pdf.save();
    const report = await preflightPdf(bytes);
    const codes = report.issues.map((issue) => issue.code);
    expect(report.pageCount).toBe(1);
    expect(codes).toEqual(
      expect.arrayContaining([
        'bleed_box_missing',
        'trim_box_missing',
        'output_intent_missing',
        'xmp_missing',
        'pdfx_marker_missing',
      ]),
    );
    expect(report.status).toBe('failed');
    expect(report.certifiedPdfX).toBe(false);
  });
});
