import { NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';

const apiKey = process.env.GEMINI_API_KEY;
const genAI = new GoogleGenerativeAI(apiKey || '');

function buildFallbackSuggestion(title: string, type: string, subject: string) {
  const safeTitle = title || 'bài tập mới';
  const safeSubject = subject || 'bộ môn';
  if (type === 'essay' || type === 'project' || type === 'presentation_group') {
    return `Bài "${safeTitle}" (${safeSubject}) có khối lượng tương đối lớn nếu làm trong 1 buổi. Thầy/cô nên chia thành 3–4 bước nhỏ (lập dàn ý, triển khai, hoàn thiện) rải đều nhiều ngày để đảm bảo tải thực tế không vượt 5 LU/ngày (150 phút).`;
  }
  return `Bài "${safeTitle}" (${safeSubject}) phù hợp để học sinh hoàn thành trong 1 phiên học nếu ngày giao chưa chạm ngưỡng 5 LU. Thầy/cô hãy xem trước Workmap của lớp để tránh dồn tải trùng với các bài có chỉ số CDC cao trong tuần.`;
}

export async function POST(req: Request) {
  let title = '';
  let type = '';
  let subject = '';
  try {
    const body = (await req.json()) as { title?: string; type?: string; subject?: string };
    title = String(body.title || '');
    type = String(body.type || '');
    subject = String(body.subject || '');
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  if (!apiKey) {
    return NextResponse.json({ suggestion: buildFallbackSuggestion(title, type, subject), source: 'fallback' });
  }

  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash' });

    const prompt = `
    Tôi đang giao một bài tập cho học sinh với thông tin sau:
    - Tên bài: ${title}
    - Môn học: ${subject}
    - Dạng bài: ${type}
    
    Hãy đóng vai trò là một trợ lý giáo dục (ExamLoad Radar). Đánh giá nhanh về khối lượng công việc (Workload) dự kiến cho bài tập này.
    Nếu bài tập này có thể tốn nhiều thời gian (trên 150 phút), hãy gợi ý cách chia nhỏ bài tập này ra nhiều ngày (ví dụ: ngày 1 làm dàn ý, ngày 2 viết nháp...) để tránh học sinh bị quá tải.
    Chỉ trả về phần gợi ý ngắn gọn, rõ ràng (khoảng 3-4 câu).
    `;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const text = response.text();

    return NextResponse.json({ suggestion: text, source: 'gemini' });
  } catch (error: unknown) {
    console.warn('Gemini analyze-workload fallback used:', error instanceof Error ? error.message : error);
    return NextResponse.json({ suggestion: buildFallbackSuggestion(title, type, subject), source: 'fallback' });
  }
}
