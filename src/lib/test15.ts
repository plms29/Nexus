export const TEST15_DURATION_SECONDS = 900;
export const TEST15_MAX_PDF_BYTES = 4 * 1024 * 1024; // 4 MB raw PDF (~5.3 MB base64)
export const TEST15_MAX_PDF_BASE64_CHARS = Math.ceil(TEST15_MAX_PDF_BYTES / 3) * 4;
export const TEST15_MAX_TEXT_BYTES = 200 * 1024; // 200 KB UTF-8 text
export const TEST15_MIN_QUESTIONS = 3;
export const TEST15_MAX_QUESTIONS = 25;

// Metadata field bounds (enforced on server routes before prompt/DB use).
export const TEST15_MAX_TASK_ID_CHARS = 100;
export const TEST15_MAX_TITLE_CHARS = 200;
export const TEST15_MAX_SUBJECT_CHARS = 100;
export const TEST15_MAX_CLASS_ID_CHARS = 40;
export const TEST15_MAX_FORMAT_CHARS = 500;
export const TEST15_MAX_FOCUS_CHARS = 1000;
export const TEST15_MAX_STUDENT_NAME_CHARS = 120;
export const TEST15_MAX_FILENAME_CHARS = 255;

export type Test15SourceType = 'text' | 'txt' | 'pdf';
export type Test15QuestionType = 'mcq' | 'short_answer';

export interface Test15Config {
  task_id: string;
  source_type: Test15SourceType;
  source_filename?: string | null;
  source_text?: string | null;
  source_pdf_base64?: string | null;
  desired_format: string;
  focus_notes: string;
  created_at?: string;
  updated_at?: string;
}

export interface Test15Question {
  id: string;
  type: Test15QuestionType;
  topic: string;
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  source: string;
  estimatedSeconds: number;
}

export interface Test15PracticeTest {
  id?: string;
  task_id?: string;
  student_name?: string;
  title: string;
  durationSeconds: number;
  missingTopics: string[];
  questions: Test15Question[];
  score?: number | null;
  total_questions?: number | null;
  submitted_at?: string | null;
  created_at?: string;
  expiresAt?: string;
}

export interface Test15FormatSpec {
  totalCount: number | null;
  mcqCount: number | null;
  shortAnswerCount: number | null;
}

const EMPTY_FORMAT_SPEC: Test15FormatSpec = {
  totalCount: null,
  mcqCount: null,
  shortAnswerCount: null,
};

function foldAscii(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

/** Check standard PDF header signature (%PDF-). */
export function isPdfSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d    // -
  );
}

/** Basic check for PDF encryption dictionary so encrypted files are rejected clearly. */
export function hasPdfEncryptMarker(bytes: Uint8Array): boolean {
  const sample = new TextDecoder('latin1').decode(bytes);
  return /\/Encrypt\b/.test(sample);
}

/** Reject binary files masquerading as plain text. */
export function hasNullBytes(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 8192);
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

function resolveSingleOrBreakdown(nums: number[]): number | null | 'conflict' {
  if (nums.length === 0) return null;
  if (nums.length === 1) return nums[0];
  const restSum = nums.slice(1).reduce((sum, n) => sum + n, 0);
  if (nums[0] === restSum) return nums[0];
  return 'conflict';
}

const SHORT_FORMAT = String.raw`(?:tu\s*luan(?:\s*ngan)?|tra\s*loi\s*ngan|short[- ]?answers?(?:\s+questions?)?|written[- ](?:responses?|answers?))`;

const GENERIC_SOURCE_STOPWORDS = new Set([
  'trang', 'page', 'pages', 'p', 'pp', 'muc', 'phan', 'chuong', 'chapter',
  'section', 'doan', 'paragraph', 'bai', 'dong', 'line', 'slide', 'hinh', 'bang',
  'the', 'and', 'for', 'with', 'from', 'of', 'in', 'on', 'to', 'cua', 'va', 'trong', 'theo',
]);

function extractSearchTokens(text: string): string[] {
  return foldAscii(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(tok => tok.length >= 2 && !GENERIC_SOURCE_STOPWORDS.has(tok));
}

function isSourceGroundedInText(source: string, normalizedText: string, textTokenSet: Set<string>): boolean {
  const foldedSource = foldAscii(source).replace(/[^a-z0-9]+/g, ' ').trim();
  if (!foldedSource) return false;
  if (foldedSource.length >= 4 && normalizedText.includes(foldedSource)) return true;

  const tokens = extractSearchTokens(source);
  if (tokens.length === 0) return true;
  const matched = tokens.filter(tok => textTokenSet.has(tok)).length;
  const minNeeded = Math.min(2, tokens.length);
  return matched >= minNeeded || matched / tokens.length >= 0.4;
}

/**
 * Parse structured question counts (total, MCQ, short answer) from a teacher's format description
 * in Vietnamese or English. Returns nulls whenever the count is ambiguous or contradictory.
 */
export function parseRequestedFormat(desiredFormat: string): Test15FormatSpec {
  if (!desiredFormat?.trim()) return { ...EMPTY_FORMAT_SPEC };

  const folded = foldAscii(desiredFormat);

  // Ranges (e.g. "8-10 questions", "8 đến 10 câu") are not an exact count.
  if (
    new RegExp(String.raw`\b\d+\s*(?:[-–—~]|\bto\b|\bden\b|\btoi\b)\s*\d+\s*(?:cau(?:\s+hoi)?|questions?|mcqs?|multiple[- ]?choice|trac\s*nghiem|${SHORT_FORMAT})\b`).test(
      folded
    )
  ) {
    return { ...EMPTY_FORMAT_SPEC };
  }

  const mcqMatches = [
    ...folded.matchAll(
      /\b(\d+)\s*(?:cau(?:\s+hoi)?\s+)?(?:trac\s*nghiem|tn|mcqs?|multiple[- ]?choice(?:\s+questions?)?)\b/g
    ),
  ];

  const shortMatches = [
    ...folded.matchAll(
      new RegExp(String.raw`\b(\d+)\s*(?:cau(?:\s+hoi)?\s+)?${SHORT_FORMAT}\b`, 'g')
    ),
  ];

  const mcqResolved = resolveSingleOrBreakdown(mcqMatches.map(m => Number.parseInt(m[1], 10)));
  const shortResolved = resolveSingleOrBreakdown(shortMatches.map(m => Number.parseInt(m[1], 10)));
  if (mcqResolved === 'conflict' || shortResolved === 'conflict') {
    return { ...EMPTY_FORMAT_SPEC };
  }

  // Extract a stated overall total from the leading clause (before parenthetical or breakdown clauses).
  let head = folded.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ');
  const splitRegex = /[:;—–]|\s-\s|\b(?:gom|bao\s+gom|trong\s+do|including|consisting\s+of)\b/g;
  const countPresenceRegex = new RegExp(String.raw`\b\d+\s*(?:cau(?:\s+hoi)?|questions?|mcqs?|multiple[- ]?choice|trac\s*nghiem|${SHORT_FORMAT})\b`);
  let splitMatch: RegExpExecArray | null;
  while ((splitMatch = splitRegex.exec(head)) !== null) {
    const prefix = head.slice(0, splitMatch.index);
    if (countPresenceRegex.test(prefix)) {
      head = prefix;
      break;
    }
  }

  const genericNums = [
    ...head.matchAll(
      new RegExp(String.raw`\b(\d+)\s*(?:cau(?:\s+hoi)?|questions?)(?!\s*(?:trac\s*nghiem|tn|mcqs?|multiple[- ]?choice|${SHORT_FORMAT})\b)\b`, 'g')
    ),
  ].map(m => Number.parseInt(m[1], 10));

  let statedTotal: number | null = null;
  if (genericNums.length === 1) {
    statedTotal = genericNums[0];
  } else if (genericNums.length > 1) {
    const restSum = genericNums.slice(1).reduce((s, n) => s + n, 0);
    if (genericNums[0] === restSum) {
      statedTotal = genericNums[0];
    } else if (/\+|\b(?:va|and)\b/.test(head)) {
      statedTotal = genericNums.reduce((s, n) => s + n, 0);
    } else {
      return { ...EMPTY_FORMAT_SPEC };
    }
  }

  const mentionsMcqWord = /\b(?:trac\s*nghiem|tn|mcqs?|multiple[- ]?choice)\b/.test(folded);
  const mentionsShortWord = new RegExp(String.raw`\b${SHORT_FORMAT}\b`).test(folded);
  const mentionsOtherFormat = /\b(?:true\s*[-/ ]\s*false|dung\s*[-/ ]\s*sai|fill[- ]in|matching\s+(?:questions?|items?)|essays?|open[- ]ended)\b/.test(folded);
  if (mentionsOtherFormat || (mentionsMcqWord && mentionsShortWord && (mcqResolved === null || shortResolved === null))) {
    return { ...EMPTY_FORMAT_SPEC };
  }
  if ((mcqResolved === null) !== (shortResolved === null)) {
    const typedStarts = new Set([...mcqMatches, ...shortMatches].map(match => match.index));
    const counts = [...folded.matchAll(/\b\d+(?=\s*[a-z])/g)];
    const hasUntypedNeighbor = counts.some((count, i) => {
      const next = counts[i + 1];
      if (!next || typedStarts.has(count.index) === typedStarts.has(next.index)) return false;
      // Do not treat a heading or a parenthetical difficulty breakdown as a separate format.
      const between = folded.slice(count.index + count[0].length, next.index);
      return /^[^()[\]:;.!?]*(?:[+,]|\b(?:and|va)\b)\s*$/.test(between);
    });
    if (hasUntypedNeighbor) return { ...EMPTY_FORMAT_SPEC };
  }

  let totalCount: number | null = null;
  let mcqCount: number | null = null;
  let shortAnswerCount: number | null = null;

  if (mcqResolved !== null && shortResolved !== null) {
    const typedSum = mcqResolved + shortResolved;
    if (statedTotal !== null && statedTotal !== typedSum) {
      return { ...EMPTY_FORMAT_SPEC };
    }
    totalCount = typedSum;
    mcqCount = mcqResolved;
    shortAnswerCount = shortResolved;
  } else if (mcqResolved !== null) {
    if (statedTotal !== null) {
      if (mcqResolved > statedTotal) return { ...EMPTY_FORMAT_SPEC };
      totalCount = statedTotal;
      if (mcqResolved === statedTotal) {
        mcqCount = statedTotal;
        shortAnswerCount = 0;
      }
    } else {
      totalCount = mcqResolved;
      mcqCount = mcqResolved;
      shortAnswerCount = 0;
    }
  } else if (shortResolved !== null) {
    if (statedTotal !== null) {
      if (shortResolved > statedTotal) return { ...EMPTY_FORMAT_SPEC };
      totalCount = statedTotal;
      if (shortResolved === statedTotal) {
        mcqCount = 0;
        shortAnswerCount = statedTotal;
      }
    } else {
      totalCount = shortResolved;
      mcqCount = 0;
      shortAnswerCount = shortResolved;
    }
  } else if (statedTotal !== null) {
    totalCount = statedTotal;
  }

  if (
    totalCount === null ||
    !Number.isInteger(totalCount) ||
    totalCount < TEST15_MIN_QUESTIONS ||
    totalCount > TEST15_MAX_QUESTIONS
  ) {
    return { ...EMPTY_FORMAT_SPEC };
  }

  return { totalCount, mcqCount, shortAnswerCount };
}

/**
 * Extract an explicit target question count from teacher's format description
 * (e.g., "10 questions: 6 MCQs and 4 short answers" -> 10, "8 câu trắc nghiệm + 2 câu tự luận" -> 10).
 */
export function extractRequestedQuestionCount(desiredFormat: string): number | null {
  return parseRequestedFormat(desiredFormat).totalCount;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export type PracticeTestValidation =
  | { valid: true; test: Test15PracticeTest }
  | { valid: false; errors: string[] };

/**
 * Server-side semantic validation of Gemini's JSON practice test output.
 * Verifies count, structured MCQ/short-answer breakdown, 4 unique options & answer membership
 * for MCQ, nonempty fields, unique IDs, verifiable source citations (for plain text), and
 * 900-second total duration.
 */
export function validatePracticeTest(
  raw: unknown,
  expected: number | Test15FormatSpec | null = null,
  sourceText?: string
): PracticeTestValidation {
  const formatSpec: Test15FormatSpec =
    typeof expected === 'number'
      ? { totalCount: expected, mcqCount: null, shortAnswerCount: null }
      : expected ?? EMPTY_FORMAT_SPEC;

  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: ['Response is not a JSON object.'] };
  }

  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) errors.push('title must be a non-empty string.');

  const rawMissing = Array.isArray(obj.missingTopics) ? obj.missingTopics : [];
  const missingTopics = rawMissing
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map(item => item.trim());

  if (!Array.isArray(obj.questions) || obj.questions.length === 0) {
    return { valid: false, errors: [...errors, 'questions must be a non-empty array.'] };
  }

  if (obj.questions.length < TEST15_MIN_QUESTIONS || obj.questions.length > TEST15_MAX_QUESTIONS) {
    errors.push(
      `questions count (${obj.questions.length}) must be between ${TEST15_MIN_QUESTIONS} and ${TEST15_MAX_QUESTIONS}.`
    );
  }

  if (formatSpec.totalCount !== null && obj.questions.length !== formatSpec.totalCount) {
    errors.push(`questions count (${obj.questions.length}) must equal requested count (${formatSpec.totalCount}).`);
  }

  const normalizedSourceText = sourceText
    ? foldAscii(sourceText).replace(/[^a-z0-9]+/g, ' ').trim()
    : '';
  const sourceTextTokens = sourceText ? new Set(extractSearchTokens(sourceText)) : null;

  const seenIds = new Set<string>();
  const validatedQuestions: Test15Question[] = [];
  let totalSeconds = 0;
  let actualMcqCount = 0;
  let actualShortAnswerCount = 0;

  obj.questions.forEach((item, index) => {
    const label = `questions[${index}]`;
    if (!item || typeof item !== 'object') {
      errors.push(`${label} must be an object.`);
      return;
    }
    const q = item as Record<string, unknown>;

    const id = typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `q${index + 1}`;
    if (seenIds.has(id)) {
      errors.push(`${label}.id "${id}" is duplicated.`);
    }
    seenIds.add(id);

    const type = q.type === 'mcq' || q.type === 'short_answer' ? q.type : null;
    if (!type) {
      errors.push(`${label}.type must be "mcq" or "short_answer".`);
    } else if (type === 'mcq') {
      actualMcqCount++;
    } else {
      actualShortAnswerCount++;
    }

    const topic = typeof q.topic === 'string' ? q.topic.trim() : '';
    const question = typeof q.question === 'string' ? q.question.trim() : '';
    const explanation = typeof q.explanation === 'string' ? q.explanation.trim() : '';
    const source = typeof q.source === 'string' ? q.source.trim() : '';
    let correctAnswer = typeof q.correctAnswer === 'string' ? q.correctAnswer.trim() : '';

    if (!topic) errors.push(`${label}.topic must be non-empty.`);
    if (!question) errors.push(`${label}.question must be non-empty.`);
    if (!explanation) errors.push(`${label}.explanation must be non-empty.`);
    if (!source) {
      errors.push(`${label}.source must be non-empty.`);
    } else if (sourceTextTokens && normalizedSourceText && !isSourceGroundedInText(source, normalizedSourceText, sourceTextTokens)) {
      errors.push(`${label}.source "${source}" must cite a heading or phrase that actually appears in the lecture text.`);
    }
    if (!correctAnswer) errors.push(`${label}.correctAnswer must be non-empty.`);

    const estimatedSeconds =
      typeof q.estimatedSeconds === 'number' && Number.isInteger(q.estimatedSeconds)
        ? q.estimatedSeconds
        : NaN;
    if (!Number.isInteger(estimatedSeconds) || estimatedSeconds < 15 || estimatedSeconds > 600) {
      errors.push(`${label}.estimatedSeconds must be an integer between 15 and 600.`);
    } else {
      totalSeconds += estimatedSeconds;
    }

    let options: string[] = [];
    if (type === 'mcq') {
      if (!Array.isArray(q.options)) {
        errors.push(`${label}.options must be an array of 4 strings for MCQ.`);
      } else {
        options = q.options
          .filter((opt): opt is string => typeof opt === 'string')
          .map(opt => opt.trim())
          .filter(Boolean);

        if (options.length !== 4) {
          errors.push(`${label}.options must contain exactly 4 non-empty options (got ${options.length}).`);
        } else {
          const normalized = new Set(options.map(opt => opt.toLowerCase()));
          if (normalized.size !== 4) {
            errors.push(`${label}.options must contain 4 distinct choices.`);
          }
          // Verify correctAnswer belongs to options (exact or letter-prefixed match).
          const exactMatch = options.find(opt => opt === correctAnswer)
            ?? options.find(opt => opt.toLowerCase() === correctAnswer.toLowerCase());
          if (exactMatch) {
            correctAnswer = exactMatch;
          } else {
            const letterMatch = correctAnswer.match(/^([A-D])(?:[.)\s:]|$)/i);
            const letterIdx = letterMatch
              ? OPTION_LETTERS.indexOf(letterMatch[1].toUpperCase() as (typeof OPTION_LETTERS)[number])
              : -1;
            if (letterIdx >= 0 && correctAnswer.length <= 2) {
              correctAnswer = options[letterIdx];
            } else {
              errors.push(`${label}.correctAnswer must exactly match one of the 4 options.`);
            }
          }
        }
      }
    } else if (type === 'short_answer') {
      options = [];
    }

    if (type) {
      validatedQuestions.push({
        id,
        type,
        topic,
        question,
        options,
        correctAnswer,
        explanation,
        source,
        estimatedSeconds: Number.isInteger(estimatedSeconds) ? estimatedSeconds : 90,
      });
    }
  });

  if (formatSpec.mcqCount !== null && actualMcqCount !== formatSpec.mcqCount) {
    errors.push(`MCQ question count (${actualMcqCount}) must equal requested MCQ count (${formatSpec.mcqCount}).`);
  }
  if (formatSpec.shortAnswerCount !== null && actualShortAnswerCount !== formatSpec.shortAnswerCount) {
    errors.push(
      `short_answer question count (${actualShortAnswerCount}) must equal requested short-answer count (${formatSpec.shortAnswerCount}).`
    );
  }

  if (totalSeconds !== TEST15_DURATION_SECONDS) {
    errors.push(
      `Sum of estimatedSeconds (${totalSeconds}) must equal ${TEST15_DURATION_SECONDS} seconds (15 minutes).`
    );
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    test: {
      title,
      durationSeconds: TEST15_DURATION_SECONDS,
      missingTopics,
      questions: validatedQuestions,
    },
  };
}
