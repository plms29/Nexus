import { NextResponse } from 'next/server';
import { translate, type Lang } from '@/lib/i18n/translate';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { hasNullBytes, type Test15SourceType } from '@/lib/test15';
import {
  TEST15_MAX_CONFIG_BODY_BYTES,
  getRequestLangHint,
  isMissingTableError,
  parseBase64Pdf,
  parseBoundedJson,
  parseLang,
  parsePastedText,
  validateMetadataBounds,
} from '@/lib/test15-server';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  let lang: Lang = getRequestLangHint(req);

  // shortcut: no teacher auth/session check (science-fair demo scope); server-side size/type validation is still enforced before DB write.
  try {
    const parsedBody = await parseBoundedJson(req, TEST15_MAX_CONFIG_BODY_BYTES, lang);
    if (!parsedBody.ok) {
      return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
    }

    const body = parsedBody.body;
    if (body.lang !== undefined) lang = parseLang(body.lang);

    const taskId = typeof body.task_id === 'string' ? body.task_id.trim() : '';
    const sourceType = body.source_type as Test15SourceType;
    const sourceFilename =
      typeof body.source_filename === 'string' && body.source_filename.trim()
        ? body.source_filename.trim()
        : null;
    const desiredFormat = typeof body.desired_format === 'string' ? body.desired_format.trim() : '';
    const focusNotes = typeof body.focus_notes === 'string' ? body.focus_notes.trim() : '';

    if (!taskId) {
      return NextResponse.json(
        { error: translate('Thiếu mã bài kiểm tra 15 phút để lưu tài liệu bài giảng.', lang) },
        { status: 400 }
      );
    }

    if (sourceType !== 'text' && sourceType !== 'txt' && sourceType !== 'pdf') {
      return NextResponse.json(
        { error: translate('Định dạng file không được hỗ trợ. Chỉ chấp nhận file PDF hoặc TXT (UTF-8).', lang) },
        { status: 400 }
      );
    }

    const metaError = validateMetadataBounds(
      { taskId, desiredFormat, focusNotes, sourceFilename },
      lang
    );
    if (metaError) {
      return NextResponse.json({ error: metaError.error }, { status: metaError.status });
    }

    let validatedText: string | null = null;
    let validatedPdfBase64: string | null = null;

    if (sourceType === 'pdf') {
      const rawPdf = typeof body.source_pdf_base64 === 'string' ? body.source_pdf_base64 : '';
      const parsedPdf = parseBase64Pdf(rawPdf, sourceFilename || 'lecture.pdf', lang);
      if (!parsedPdf.ok || parsedPdf.material.kind !== 'pdf') {
        return NextResponse.json(
          { error: parsedPdf.ok ? translate('Dữ liệu PDF bị trống hoặc hỏng.', lang) : parsedPdf.error },
          { status: parsedPdf.ok ? 400 : parsedPdf.status }
        );
      }
      const inline = parsedPdf.material.part;
      validatedPdfBase64 = 'inlineData' in inline && inline.inlineData ? inline.inlineData.data : null;
    } else {
      const rawText = typeof body.source_text === 'string' ? body.source_text : '';
      if (hasNullBytes(new TextEncoder().encode(rawText))) {
        return NextResponse.json(
          { error: translate('File TXT chứa dữ liệu nhị phân không hợp lệ. Chỉ hỗ trợ file văn bản UTF-8.', lang) },
          { status: 400 }
        );
      }
      const parsedText = parsePastedText(rawText, lang);
      if (!parsedText.ok || parsedText.material.kind !== 'text') {
        return NextResponse.json(
          { error: parsedText.ok ? translate('Vui lòng dán nội dung bài giảng hoặc tải lên file PDF/TXT.', lang) : parsedText.error },
          { status: parsedText.ok ? 400 : parsedText.status }
        );
      }
      validatedText = parsedText.material.text;
    }

    if (!isSupabaseConfigured) {
      return NextResponse.json(
        { error: translate('Cơ sở dữ liệu chưa được cấu hình để lưu nội dung bài giảng.', lang) },
        { status: 503 }
      );
    }

    const { error } = await supabase.from('test15_configs').upsert(
      {
        task_id: taskId,
        source_type: sourceType,
        source_filename: sourceFilename,
        source_text: validatedText,
        source_pdf_base64: validatedPdfBase64,
        desired_format: desiredFormat,
        focus_notes: focusNotes,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'task_id' }
    );

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json(
          {
            error: translate(
              'Bảng lưu bài giảng kiểm tra 15 phút chưa được tạo trên cơ sở dữ liệu (cần chạy migration 20261203100000_test15.sql).',
              lang
            ),
            missingSchema: true,
          },
          { status: 503 }
        );
      }
      return NextResponse.json(
        { error: translate('Không thể lưu tài liệu bài giảng vào cơ sở dữ liệu.', lang) },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { error: translate('Không thể lưu tài liệu bài giảng vào cơ sở dữ liệu.', lang) },
      { status: 500 }
    );
  }
}
