import type { GenerativeModel, Part, SingleRequestOptions } from '@google/generative-ai';
import { fill, translate, type Lang } from './i18n/translate';
import {
  TEST15_MAX_CLASS_ID_CHARS,
  TEST15_MAX_FILENAME_CHARS,
  TEST15_MAX_FOCUS_CHARS,
  TEST15_MAX_FORMAT_CHARS,
  TEST15_MAX_PDF_BASE64_CHARS,
  TEST15_MAX_PDF_BYTES,
  TEST15_MAX_STUDENT_NAME_CHARS,
  TEST15_MAX_SUBJECT_CHARS,
  TEST15_MAX_TASK_ID_CHARS,
  TEST15_MAX_TEXT_BYTES,
  TEST15_MAX_TITLE_CHARS,
  hasNullBytes,
  hasPdfEncryptMarker,
  isPdfSignature,
} from './test15';

export const TEST15_GEMINI_MODEL = 'gemini-2.5-flash';
export const TEST15_MAX_INPUT_TOKENS = 120_000;
export const TEST15_GEMINI_TIMEOUT_MS = 45_000;

// Hard HTTP body caps enforced BEFORE JSON/FormData parsing.
export const TEST15_MAX_JSON_BODY_BYTES = 512 * 1024; // 512 KB for JSON requests with pasted text
export const TEST15_MAX_MULTIPART_BODY_BYTES = TEST15_MAX_PDF_BYTES + 256 * 1024; // 4 MB PDF + multipart overhead
export const TEST15_MAX_CONFIG_BODY_BYTES = TEST15_MAX_PDF_BASE64_CHARS + 512 * 1024; // base64 PDF + metadata

// shortcut: per-process in-memory rate limit shared by both test15 Gemini routes, no auth/session check (science-fair demo scope).
const TEST15_RATE_WINDOW_MS = 60_000;
const TEST15_RATE_LIMIT_PER_IP = 12;
const TEST15_RATE_LIMIT_GLOBAL = 60;
const TEST15_MAX_TRACKED_IPS = 2_000;

interface RateLimitStore {
  globalHits: number[];
  ipHits: Map<string, number[]>;
}

const globalForRateLimit = globalThis as unknown as {
  __test15RateLimitStore?: RateLimitStore;
};

const rateLimitStore: RateLimitStore = globalForRateLimit.__test15RateLimitStore ?? {
  globalHits: [],
  ipHits: new Map<string, number[]>(),
};
if (!globalForRateLimit.__test15RateLimitStore) {
  globalForRateLimit.__test15RateLimitStore = rateLimitStore;
}

export interface MaterialError {
  status: number;
  error: string;
  retryAfterSeconds?: number;
}

export type PreparedMaterial =
  | { kind: 'pdf'; part: Part; filename: string }
  | { kind: 'text'; text: string; filename?: string };

export type MaterialResult =
  | { ok: true; material: PreparedMaterial }
  | { ok: false; status: number; error: string };

const t = (msg: string, lang: Lang) => translate(msg, lang);

export function parseLang(raw: unknown): Lang {
  return raw === 'en' ? 'en' : 'vi';
}

export function getRequestLangHint(req: Request): Lang {
  const headerLang = req.headers.get('x-lang');
  if (headerLang === 'en' || headerLang === 'vi') return headerLang;
  const accept = (req.headers.get('accept-language') || '').toLowerCase();
  return accept.startsWith('en') ? 'en' : 'vi';
}

function extractClientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'local';
}

/**
 * Shared in-memory per-IP and global per-minute rate limit for test15 Gemini routes.
 * shortcut: per-process, no auth (science-fair demo scope).
 */
export function checkTest15RateLimit(req: Request, lang: Lang): MaterialError | null {
  const nowMs = Date.now();
  const cutoff = nowMs - TEST15_RATE_WINDOW_MS;
  const ip = extractClientIp(req);

  rateLimitStore.globalHits = rateLimitStore.globalHits.filter(ts => ts > cutoff);
  if (rateLimitStore.ipHits.size > TEST15_MAX_TRACKED_IPS) {
    for (const [key, hits] of rateLimitStore.ipHits.entries()) {
      const fresh = hits.filter(ts => ts > cutoff);
      if (fresh.length === 0) rateLimitStore.ipHits.delete(key);
      else rateLimitStore.ipHits.set(key, fresh);
    }
  }

  const recentIpHits = (rateLimitStore.ipHits.get(ip) ?? []).filter(ts => ts > cutoff);

  if (recentIpHits.length >= TEST15_RATE_LIMIT_PER_IP) {
    const retryAfterSeconds = Math.max(1, Math.ceil((recentIpHits[0] + TEST15_RATE_WINDOW_MS - nowMs) / 1000));
    return {
      status: 429,
      retryAfterSeconds,
      error: fill(
        'Bạn thao tác quá nhanh (giới hạn {limit} lượt AI/phút). Vui lòng chờ {seconds} giây rồi thử lại.',
        { limit: TEST15_RATE_LIMIT_PER_IP, seconds: retryAfterSeconds },
        lang
      ),
    };
  }

  if (rateLimitStore.globalHits.length >= TEST15_RATE_LIMIT_GLOBAL) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((rateLimitStore.globalHits[0] + TEST15_RATE_WINDOW_MS - nowMs) / 1000)
    );
    return {
      status: 429,
      retryAfterSeconds,
      error: fill(
        'Hệ thống AI đang bận (đạt giới hạn chung của lớp). Vui lòng chờ {seconds} giây rồi thử lại.',
        { seconds: retryAfterSeconds },
        lang
      ),
    };
  }

  recentIpHits.push(nowMs);
  rateLimitStore.ipHits.set(ip, recentIpHits);
  rateLimitStore.globalHits.push(nowMs);
  return null;
}

/**
 * Stream-read a Request body with a hard byte cap BEFORE parsing JSON or FormData,
 * rejecting oversized payloads with 413 without buffering them into memory.
 */
export async function readBoundedBody(
  req: Request,
  maxBytes: number,
  lang: Lang
): Promise<{ ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; status: number; error: string }> {
  const oversizeError = {
    ok: false as const,
    status: 413,
    error: t('Dữ liệu gửi lên vượt quá dung lượng tối đa cho phép. Vui lòng rút gọn hoặc chọn file nhỏ hơn.', lang),
  };

  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return oversizeError;
    }
  }

  if (!req.body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return oversizeError;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: combined };
}

export async function parseBoundedFormData(
  req: Request,
  maxBytes: number,
  lang: Lang
): Promise<{ ok: true; formData: FormData } | { ok: false; status: number; error: string }> {
  const read = await readBoundedBody(req, maxBytes, lang);
  if (!read.ok) return read;
  try {
    const contentType = req.headers.get('content-type') || '';
    const formData = await new Response(read.bytes, {
      headers: { 'content-type': contentType },
    }).formData();
    return { ok: true, formData };
  } catch {
    return { ok: false, status: 400, error: t('Dữ liệu biểu mẫu gửi lên không hợp lệ.', lang) };
  }
}

export async function parseBoundedJson(
  req: Request,
  maxBytes: number,
  lang: Lang
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const read = await readBoundedBody(req, maxBytes, lang);
  if (!read.ok) return read;
  if (read.bytes.byteLength === 0) {
    return { ok: true, body: {} };
  }
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8').decode(read.bytes)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: t('Dữ liệu JSON gửi lên không hợp lệ.', lang) };
    }
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: t('Dữ liệu JSON gửi lên không hợp lệ.', lang) };
  }
}

export interface Test15MetadataFields {
  taskId?: string;
  title?: string;
  subject?: string;
  classId?: string;
  desiredFormat?: string;
  focusNotes?: string;
  studentName?: string;
  sourceFilename?: string | null;
}

export function validateMetadataBounds(fields: Test15MetadataFields, lang: Lang): MaterialError | null {
  const checks: Array<[string | null | undefined, number]> = [
    [fields.taskId, TEST15_MAX_TASK_ID_CHARS],
    [fields.title, TEST15_MAX_TITLE_CHARS],
    [fields.subject, TEST15_MAX_SUBJECT_CHARS],
    [fields.classId, TEST15_MAX_CLASS_ID_CHARS],
    [fields.desiredFormat, TEST15_MAX_FORMAT_CHARS],
    [fields.focusNotes, TEST15_MAX_FOCUS_CHARS],
    [fields.studentName, TEST15_MAX_STUDENT_NAME_CHARS],
    [fields.sourceFilename, TEST15_MAX_FILENAME_CHARS],
  ];
  for (const [value, maxChars] of checks) {
    if (value && value.length > maxChars) {
      return {
        status: 400,
        error: t('Thông tin mô tả bài kiểm tra (tiêu đề, format hoặc ghi chú trọng tâm) vượt quá độ dài cho phép.', lang),
      };
    }
  }
  return null;
}

export function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table')
  );
}

/**
 * Validate an uploaded PDF or UTF-8 TXT file using content signatures and strict byte limits,
 * never trusting filename or client MIME type alone.
 */
export async function parseUploadedMaterial(file: File, lang: Lang): Promise<MaterialResult> {
  if (!file || typeof file.arrayBuffer !== 'function') {
    return { ok: false, status: 400, error: t('File tải lên không hợp lệ.', lang) };
  }

  const filename = (file.name || '').trim() || 'lecture';
  const lowerName = filename.toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (file.size === 0) {
    return { ok: false, status: 400, error: t('File bài giảng đang trống, vui lòng chọn file khác.', lang) };
  }

  // Enforce hard upper bound before reading bytes into memory.
  if (file.size > TEST15_MAX_PDF_BYTES) {
    return {
      ok: false,
      status: 413,
      error: t('File vượt quá dung lượng tối đa 4 MB. Vui lòng nén hoặc rút gọn bài giảng.', lang),
    };
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);

  const looksLikePdf = isPdfSignature(bytes) || mime === 'application/pdf' || lowerName.endsWith('.pdf');
  const looksLikeTxt = mime.startsWith('text/') || lowerName.endsWith('.txt');

  if (looksLikePdf) {
    if (!isPdfSignature(bytes)) {
      return {
        ok: false,
        status: 400,
        error: t('File không đúng định dạng PDF hợp lệ (thiếu chữ ký %PDF-).', lang),
      };
    }
    if (hasPdfEncryptMarker(bytes)) {
      return {
        ok: false,
        status: 400,
        error: t('File PDF đang được mã hóa hoặc đặt mật khẩu. Vui lòng tải lên bản PDF không khóa.', lang),
      };
    }
    const base64 = Buffer.from(bytes).toString('base64');
    return {
      ok: true,
      material: {
        kind: 'pdf',
        filename,
        part: { inlineData: { data: base64, mimeType: 'application/pdf' } },
      },
    };
  }

  if (looksLikeTxt) {
    if (bytes.byteLength > TEST15_MAX_TEXT_BYTES) {
      return {
        ok: false,
        status: 413,
        error: t('Nội dung văn bản vượt quá giới hạn 200 KB. Vui lòng rút gọn bài giảng.', lang),
      };
    }
    if (hasNullBytes(bytes)) {
      return {
        ok: false,
        status: 400,
        error: t('File TXT chứa dữ liệu nhị phân không hợp lệ. Chỉ hỗ trợ file văn bản UTF-8.', lang),
      };
    }
    let decoded: string;
    try {
      decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
    } catch {
      return {
        ok: false,
        status: 400,
        error: t('Không thể đọc file TXT bằng bảng mã UTF-8. Vui lòng lưu lại file dưới dạng UTF-8.', lang),
      };
    }
    if (!decoded) {
      return { ok: false, status: 400, error: t('File TXT không có nội dung văn bản.', lang) };
    }
    return { ok: true, material: { kind: 'text', text: decoded, filename } };
  }

  return {
    ok: false,
    status: 400,
    error: t('Định dạng file không được hỗ trợ. Chỉ chấp nhận file PDF hoặc TXT (UTF-8).', lang),
  };
}

/** Validate a base64-encoded PDF loaded from DB storage or request before sending to Gemini. */
export function parseBase64Pdf(base64: string, filename: string, lang: Lang): MaterialResult {
  const raw = base64 || '';
  // Check encoded length BEFORE stripping/decoding so oversized strings cannot allocate a large buffer.
  if (raw.length > TEST15_MAX_PDF_BASE64_CHARS + 200_000) {
    return {
      ok: false,
      status: 413,
      error: t('File vượt quá dung lượng tối đa 4 MB. Vui lòng nén hoặc rút gọn bài giảng.', lang),
    };
  }
  const cleaned = raw.replace(/\s+/g, '');
  if (!cleaned) {
    return { ok: false, status: 400, error: t('Không tìm thấy dữ liệu PDF của bài giảng.', lang) };
  }
  if (cleaned.length > TEST15_MAX_PDF_BASE64_CHARS) {
    return {
      ok: false,
      status: 413,
      error: t('File vượt quá dung lượng tối đa 4 MB. Vui lòng nén hoặc rút gọn bài giảng.', lang),
    };
  }
  const buffer = Buffer.from(cleaned, 'base64');
  if (buffer.byteLength === 0) {
    return { ok: false, status: 400, error: t('Dữ liệu PDF bị trống hoặc hỏng.', lang) };
  }
  if (buffer.byteLength > TEST15_MAX_PDF_BYTES) {
    return {
      ok: false,
      status: 413,
      error: t('File vượt quá dung lượng tối đa 4 MB. Vui lòng nén hoặc rút gọn bài giảng.', lang),
    };
  }
  const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  if (!isPdfSignature(bytes)) {
    return {
      ok: false,
      status: 400,
      error: t('File không đúng định dạng PDF hợp lệ (thiếu chữ ký %PDF-).', lang),
    };
  }
  if (hasPdfEncryptMarker(bytes)) {
    return {
      ok: false,
      status: 400,
      error: t('File PDF đang được mã hóa hoặc đặt mật khẩu. Vui lòng tải lên bản PDF không khóa.', lang),
    };
  }
  return {
    ok: true,
    material: {
      kind: 'pdf',
      filename: filename || 'lecture.pdf',
      part: { inlineData: { data: cleaned, mimeType: 'application/pdf' } },
    },
  };
}

/** Validate pasted plain text against UTF-8 byte limit. */
export function parsePastedText(text: string, lang: Lang): MaterialResult {
  const trimmed = (text || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      status: 400,
      error: t('Vui lòng dán nội dung bài giảng hoặc tải lên file PDF/TXT.', lang),
    };
  }
  const byteLength = Buffer.byteLength(trimmed, 'utf8');
  if (byteLength > TEST15_MAX_TEXT_BYTES) {
    return {
      ok: false,
      status: 413,
      error: t('Nội dung văn bản vượt quá giới hạn 200 KB. Vui lòng rút gọn bài giảng.', lang),
    };
  }
  return { ok: true, material: { kind: 'text', text: trimmed } };
}

export interface GeminiDeadline {
  readonly signal: AbortSignal;
  remainingMs(): number;
  requestOptions(): SingleRequestOptions;
  dispose(): void;
}

/**
 * Shared request deadline backed by an AbortController so countTokens, generation,
 * and bounded retries share one timeout budget and actually cancel in-flight requests.
 */
export function createGeminiDeadline(
  totalMs: number = TEST15_GEMINI_TIMEOUT_MS,
  parentSignal?: AbortSignal
): GeminiDeadline {
  const controller = new AbortController();
  const deadlineMs = Date.now() + totalMs;

  const onParentAbort = () => {
    controller.abort(parentSignal?.reason ?? new Error('GEMINI_TIMEOUT'));
  };

  if (parentSignal) {
    if (parentSignal.aborted) {
      onParentAbort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    controller.abort(new Error('GEMINI_TIMEOUT'));
  }, totalMs);

  const remainingMs = () => Math.max(0, deadlineMs - Date.now());

  return {
    signal: controller.signal,
    remainingMs,
    requestOptions(): SingleRequestOptions {
      const remaining = remainingMs();
      if (controller.signal.aborted || remaining <= 0) {
        throw new Error('GEMINI_TIMEOUT');
      }
      return { timeout: remaining, signal: controller.signal };
    },
    dispose() {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener('abort', onParentAbort);
      }
    },
  };
}

/** Guard against overly long PDFs/texts before spending a generation call. */
export async function checkTokenBudget(
  model: GenerativeModel,
  parts: Array<string | Part>,
  lang: Lang,
  deadline: GeminiDeadline
): Promise<MaterialError | null> {
  try {
    const { totalTokens } = await model.countTokens(parts, deadline.requestOptions());
    if (totalTokens > TEST15_MAX_INPUT_TOKENS) {
      return {
        status: 413,
        error: t('Tài liệu bài giảng quá dài so với giới hạn xử lý AI. Vui lòng tách chương hoặc rút gọn nội dung.', lang),
      };
    }
    return null;
  } catch (err) {
    const classified = classifyGeminiError(err, lang);
    // Propagate hard auth/quota/size/timeout failures; ignore transient countTokens quirks.
    if (classified.status === 429 || classified.status === 503 || classified.status === 413 || classified.status === 504) {
      return classified;
    }
    return null;
  }
}

/**
 * Translate Gemini SDK errors into safe, user-facing HTTP status + message
 * without leaking API keys or lecture contents.
 */
export function classifyGeminiError(err: unknown, lang: Lang): MaterialError {
  const errName = err instanceof Error ? err.name.toLowerCase() : '';
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();

  if (
    raw === 'GEMINI_TIMEOUT' ||
    errName.includes('abort') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('aborted')
  ) {
    return {
      status: 504,
      error: t('AI phản hồi quá lâu (hết thời gian chờ). Vui lòng thử lại sau ít phút.', lang),
    };
  }
  if (
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit')
  ) {
    return {
      status: 429,
      error: t('Hệ thống AI đang vượt hạn mức gọi (quota). Vui lòng chờ một lát rồi thử lại.', lang),
    };
  }
  if (
    lower.includes('api key') ||
    lower.includes('api_key') ||
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('permission_denied')
  ) {
    return {
      status: 503,
      error: t('Chưa cấu hình hoặc khóa GEMINI_API_KEY trên máy chủ không hợp lệ.', lang),
    };
  }
  if (
    lower.includes('413') ||
    lower.includes('payload too large') ||
    lower.includes('too large') ||
    lower.includes('token limit') ||
    lower.includes('exceeds the maximum')
  ) {
    return {
      status: 413,
      error: t('Tài liệu bài giảng quá lớn so với giới hạn AI. Vui lòng rút gọn hoặc tải file nhỏ hơn.', lang),
    };
  }
  if (lower.includes('safety') || lower.includes('blocked')) {
    return {
      status: 502,
      error: t('Nội dung phản hồi bị bộ lọc an toàn của AI chặn. Vui lòng kiểm tra lại tài liệu bài giảng.', lang),
    };
  }

  return {
    status: 502,
    error: t('Không thể kết nối dịch vụ AI lúc này. Vui lòng thử lại.', lang),
  };
}
