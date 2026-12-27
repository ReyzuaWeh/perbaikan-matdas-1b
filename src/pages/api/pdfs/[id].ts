import type { APIRoute } from 'astro';
import { getTaskPdfById } from '../../../lib/db';

export const GET: APIRoute = async ({ params }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return new Response('ID berkas tidak valid.', { status: 400 });
  }

  const pdf = await getTaskPdfById(id);
  if (!pdf) {
    return new Response('Dokumen PDF tidak ditemukan.', { status: 404 });
  }

  const safeName = pdf.fileName.replace(/["\r\n]/g, '');
  return new Response(new Uint8Array(pdf.buffer), {
    status: 200,
    headers: {
      'Content-Type': pdf.mimeType,
      'Content-Disposition': `inline; filename="${safeName}"`,
      'Content-Length': String(pdf.buffer.length),
      'Cache-Control': 'private, max-age=3600',
    },
  });
};
