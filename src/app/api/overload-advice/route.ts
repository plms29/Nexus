import { NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';

const apiKey = process.env.GEMINI_API_KEY;
const genAI = new GoogleGenerativeAI(apiKey || '');

/** Quá thời gian này thì giao diện dùng lời giải thích dựng sẵn, demo không phải chờ */
const GEMINI_TIMEOUT_MS = 12000;

const SOLUTION_IDS = ['group', 'deadline', 'scope'] as const;
type SolutionId = (typeof SOLUTION_IDS)[number];

interface AdviceOption {
  id: SolutionId;
  title: string;
  /** Mô tả bằng số liệu đã tính sẵn ở client: tải ngày nặng nhất, LU mỗi học sinh... */
  facts: string;
  resolvesAll: boolean;
}

interface AdviceRequest {
  lang?: 'vi' | 'en';
  task: { title: string; subject: string; type: string; classId: string; deadline: string };
  situation: string;
  options: AdviceOption[];
  recommended: SolutionId;
}

function buildFallbackAdvice(body: AdviceRequest) {
  const english = body.lang === 'en';
  const rec = body.options.find(o => o.id === body.recommended) ?? body.options[0];
  const byId = Object.fromEntries(body.options.map(o => [o.id, o])) as Partial<Record<SolutionId, AdviceOption>>;

  if (english) {
    return {
      recommended: body.recommended,
      headline: `Based on class ${body.task.classId}'s CDC score, K_class capability factor, and university-entrance focus, "${rec?.title || body.recommended}" preserves core learning objectives while removing the overload peak.`,
      rationales: {
        group: byId.group
          ? `${byId.group.facts}. Collaborative grouping keeps core analytical work intact with a fixed 30-minute (1 LU) coordination allowance.`
          : 'Splitting open-ended deliverables into groups balances daily load without dropping pedagogical depth.',
        deadline: byId.deadline
          ? `${byId.deadline.facts}. Shifting the deadline to a lower-load day preserves 100% of the assignment scope.`
          : 'Moving the due date to a quieter day protects every core question while preventing daily burnout.',
        scope: byId.scope
          ? `${byId.scope.facts}. Focusing on representative core items trims mechanical repetition without losing mastery goals.`
          : 'Trimming repetitive items preserves core concepts while bringing the day back under the 5 LU threshold.',
      },
      source: 'fallback',
    };
  }

  return {
    recommended: body.recommended,
    headline: `Căn cứ chỉ số Tổn thất Sư phạm (CDC), năng lực thực tế K_class của lớp ${body.task.classId} và định hướng môn trọng tâm thi đại học, phương án "${rec?.title || body.recommended}" giúp gỡ quá tải mà vẫn giữ trọn mục tiêu cốt lõi của thầy/cô.`,
    rationales: {
      group: byId.group
        ? `${byId.group.facts}. Làm nhóm giúp phân bổ đều phần việc cá nhân (kèm cố định 30 phút = 1 LU họp và tập duyệt) mà không cắt giảm chiều sâu kiến thức.`
        : 'Chuyển sang làm nhóm (4–6–8 HS) giúp san sẻ tải ngày cao điểm mà vẫn bảo toàn sản phẩm và chiều sâu bài học.',
      deadline: byId.deadline
        ? `${byId.deadline.facts}. Dời lịch nộp sang ngày tải thấp giúp giữ nguyên 100% cấu trúc và yêu cầu bài tập của thầy/cô.`
        : 'Điều phối lịch nộp sang ngày thoáng hơn giúp bảo toàn trọn vẹn nội dung cốt lõi mà tránh dồn tải cho học sinh.',
      scope: byId.scope
        ? `${byId.scope.facts}. Tinh gọn câu lặp dạng hoặc chuyển phần ghi nhớ sang tự luyện giúp giảm áp lực thời gian mà vẫn giữ đủ trọng tâm.`
        : 'Tinh gọn phần thao tác lặp giúp đưa tải ngày về ngưỡng an toàn (≤ 5 LU) trong khi giữ nguyên các câu cốt lõi.',
    },
    source: 'fallback',
  };
}

/**
 * Nhờ Gemini viết lời giải thích ngắn cho từng phương án giảm tải.
 * Số liệu (LU, ngày quá tải, cỡ nhóm) do engine tính và gửi kèm, AI chỉ được diễn giải
 * theo phương án engine đã chọn.
 */
export async function POST(req: Request) {
  let body: AdviceRequest | null = null;
  try {
    body = (await req.json()) as AdviceRequest;
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  if (!apiKey) {
    return NextResponse.json(buildFallbackAdvice(body));
  }

  try {
    const english = body.lang === 'en';

    const model = genAI.getGenerativeModel({
      model: 'gemini-2.5-flash',
      generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
    });

    const prompt = `
Bạn là trợ lý ExamLoad Radar giúp giáo viên THPT Việt Nam tránh làm học sinh quá tải, với giọng văn đồng nghiệp tôn trọng giá trị sư phạm của mọi môn học.
Ngưỡng: 1 LU = 30 phút, tối đa 5 LU/ngày (150 phút) và 25 LU/tuần theo LU thực tế (LU_thực tế = LU_Bloom × K_class).
Hệ thống dựa vào chỉ số Tổn thất Sư phạm (CDC = CDC_lý thuyết × K_class × K_track), năng lực thực tế của lớp (K_class) và định hướng tổ hợp xét tuyển đại học (K_track) để phân luồng theo 4 Cổng CDC (≤1.5, 1.5–3.0, 3.0–4.5, >4.5) và ưu tiên điều chỉnh nhẹ nhàng bài có CDC thấp nhất trước.
Công thức làm nhóm (Cổng 2): LU mỗi thành viên = phần việc bắt buộc tự làm (đọc hiểu đề + phần được phân công) + cố định 30 phút (1 LU) họp phân công và tập duyệt.

Quy tắc giao tiếp bắt buộc với giáo viên:
- TUYỆT ĐỐI KHÔNG dùng các cụm từ gây mất lòng như "môn chính", "môn phụ", "học dốt", "bài không quan trọng".
- Có thể gọi các môn thuộc tổ hợp phân ban là "môn trọng tâm thi đại học / tổ hợp xét tuyển".
- Khi K_class cao (> 1.0): giải thích khéo léo rằng lớp đang cần thêm thời gian củng cố và tập trung cải thiện ở môn này.
- Khi K_class thấp (< 0.85): giải thích rằng nền tảng của lớp ở môn này đã rất vững (ví dụ bản chất lớp chuyên), nên có thể chuyển thành Optional LU để học sinh chủ động tự luyện chứ không bắt buộc.

Bài đang giao: "${body.task.title}" - môn ${body.task.subject} - dạng ${body.task.type} - lớp ${body.task.classId} - hạn nộp ${body.task.deadline}.
Tình trạng: ${body.situation}

Các phương án hệ thống đã tính thử trên Workmap thật của lớp (CHỈ dùng đúng các con số này, không tự tạo số mới):
${body.options.map(o => `- [${o.id}] ${o.title}: ${o.facts} => ${o.resolvesAll ? 'gỡ được quá tải' : 'CHƯA gỡ hết quá tải'}`).join('\n')}

Hệ thống đang đề xuất: ${body.recommended}.

Yêu cầu:
- Giữ phương án hệ thống ưu tiên. Chỉ diễn giải các phương án trong danh sách.
- "headline": 1-2 câu giải thích ngắn gọn vì sao dựa trên CDC, K_class và đặc thù lớp học để đưa ra đề xuất tối ưu.
- "rationales": với mỗi phương án, 1-2 câu giải thích lợi ích và đánh đổi về mặt sư phạm (học sinh học được gì, bảo toàn mục tiêu cốt lõi ra sao).
- Viết bằng ${english ? 'TIẾNG ANH' : 'TIẾNG VIỆT'}, giọng đồng nghiệp tôn trọng, ngắn gọn.

Trả về JSON: {"recommended": "...", "headline": "...", "rationales": {"group": "...", "deadline": "...", "scope": "..."}}
`;

    const result = await Promise.race([
      model.generateContent(prompt),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Gemini timeout')), GEMINI_TIMEOUT_MS)),
    ]);

    const parsed = JSON.parse(result.response.text());
    const recommended = body.recommended;

    return NextResponse.json({
      recommended,
      headline: String(parsed.headline || ''),
      rationales: {
        group: String(parsed.rationales?.group || ''),
        deadline: String(parsed.rationales?.deadline || ''),
        scope: String(parsed.rationales?.scope || ''),
      },
      source: 'gemini',
    });
  } catch (error) {
    console.warn('Gemini overload advice fallback used:', error instanceof Error ? error.message : error);
    return NextResponse.json(buildFallbackAdvice(body));
  }
}
