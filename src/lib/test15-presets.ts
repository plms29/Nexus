import { differenceInCalendarDays, format, parseISO } from 'date-fns';
import { getSubjectKey } from './engine/subject-group';
import { test15StudyDates } from './engine/workload';
import { TEST15_DURATION_SECONDS, type Test15PracticeTest, type Test15Question } from './test15';

export const MATH_TEST15_DEFAULT_FORMAT =
  '10 câu trắc nghiệm (nhận biết, thông hiểu) + 2 câu tự luận vận dụng';

export const MATH_TEST15_FOCUS_NOTES =
  'Ôn tập tổng hợp từ 4 đề Toán Workmap lớp 12/22 (BT1 Vector, BT2 Luyện tập Vector, BT3 Hệ tọa độ Oxyz, BT4 Luyện tập tổng hợp Oxyz): 10 câu trắc nghiệm mức Nhận biết & Thông hiểu (tọa độ vectơ, quy tắc hình hộp, hình chiếu, trung điểm, trọng tâm, tích vô hướng, độ dài) và 2 câu tự luận mức Vận dụng (tìm điểm hình bình hành/đối xứng, bài toán cực trị khoảng cách MA+MB hoặc MA²+MB² trong Oxyz).';

/**
 * Bộ tư liệu huấn luyện từ 4 đề Toán trên Workmap lớp 12/22:
 * math-1.tex (Vector), math-2.tex (LT Vector), math-3.tex (Oxyz), math-4.tex (LT tổng hợp Oxyz).
 */
export const MATH_WORKMAP_TRAINING_MATERIAL = `
BỘ 4 ĐỀ TOÁN WORKMAP LỚP 12/22 (LÀM CHUẨN ĐỘ KHÓ CHO ĐỀ KIỂM TRA 15 PHÚT)

=== BÀI 1: VECTƠ TRONG KHÔNG GIAN (math-1.tex) ===
- Kiến thức trọng tâm: Vectơ có điểm đầu/điểm cuối từ các đỉnh hình chóp S.ABCD, vectơ bằng nhau trong hình hộp ABCD.A'B'C'D'.
- Quy tắc hình hộp: AC' = AB + AD + AA'; DB' = DA + DC + DD'.
- Trọng tâm G của tứ diện ABCD: AG = 1/4(AB + AC + AD), GA + GB + GC + GD = 0, OG = 1/4(OA + OB + OC + OD).
- Trọng tâm G của tam giác ABC: DA + DB + DC = 3 DG.
- Tích vô hướng và góc giữa hai vectơ: a·b = |a|·|b|·cos(a,b). Khi a·b = -|a|·|b| thì góc = 180 độ; khi a·b = 0 thì hai vectơ vuông góc (90 độ).
- Tự luận vận dụng tiêu biểu: Phân tích vectơ MP theo ba vectơ AB, AC, AD với M, P là trung điểm AB, CD; tính độ dài đoạn nối trung điểm IJ của tứ diện khi biết AB = CD = 2a và góc giữa AB, CD bằng 60 độ.

=== BÀI 2: LUYỆN TẬP VECTƠ (math-2.tex) ===
- Kiến thức trọng tâm: Hai vectơ cùng phương, điều kiện vuông góc u·v = 0, tính độ dài |3a + 5b| và góc giữa hai vectơ từ |a - b|.
- Ứng dụng thực tế: Lực căng dây treo đèn chùm (ba lực căng F1, F2, F3 đôi một vuông góc bằng 15 N thì hợp lực P = 15√3 N).
- Khởi động tọa độ: u = (2; -1; 3), v = (1; 4; -2) -> u·v = 2·1 + (-1)·4 + 3·(-2) = -8; biểu diễn a = 2i - 3j + 5k có tọa độ (2; -3; 5).
- Hình chiếu vuông góc của M(x; y; z) trên mặt phẳng (Oxy) là (x; y; 0); điểm đối xứng qua trục Oz là (-x; -y; z).
- Tự luận vận dụng tiêu biểu: Cho tam giác ABC, M trên BC sao cho MB = 2MC, chứng minh AM = 1/3 AB + 2/3 AC; tính góc giữa AM và CD trong tứ diện đều cạnh a.

=== BÀI 3: HỆ TỌA ĐỘ TRONG KHÔNG GIAN OXYZ (math-3.tex) ===
- Tọa độ vectơ AB = (xB - xA; yB - yA; zB - zA); độ dài |a| = √(x² + y² + z²).
- Trung điểm I của MN: ((xM+xN)/2; (yM+yN)/2; (zM+zN)/2); trọng tâm tam giác ABC: ((xA+xB+xC)/3; ...).
- Điều kiện vuông góc: u·v = 0; điều kiện 3 điểm thẳng hàng: AB và AC cùng phương; hình bình hành ABCD: AB = DC (hay D = A + C - B).
- Bài toán vận dụng Oxyz: Tìm điểm M trên trục Ox để tam giác MAB vuông tại M; tìm M trên trục Oy để tam giác MAB cân tại M; tìm N thuộc mặt phẳng (Oxz) để A, B, N thẳng hàng; bài toán cực trị tìm giá trị nhỏ nhất của P = MA² + MB² hoặc L = MA + MB khi M di động trên mặt phẳng (Oxy).

=== BÀI 4: LUYỆN TẬP TỔNG HỢP OXYZ (math-4.tex) ===
- Phương trình mặt phẳng tọa độ: (Oxz) có phương trình y = 0; (Oxy) là z = 0; (Oyz) là x = 0.
- Hình chiếu vuông góc của M(x; y; z) lên trục Oy là (0; y; 0); khoảng cách từ M(x; y; z) đến trục Oz là √(x² + y²).
- Mặt cầu đường kính AB (tập hợp điểm M thỏa MA·MB = 0) có tâm là trung điểm I của AB.
- Phương trình mặt phẳng theo đoạn chắn qua A(a;0;0), B(0;b;0), C(0;0;c): x/a + y/b + z/c = 1.
- Tích có hướng [u, v] vuông góc với cả u và v, [u, v] = -[v, u], [u, v]·u = 0; ba vectơ đồng phẳng khi [a, b]·c = 0.
- Tự luận vận dụng tiêu biểu: Mô hình sân khấu ngoài trời với hai cột A(0; 0; 10), B(12; 16; 10), tìm điểm M(x; y; 0) trên mặt đất (Oxy) sao cho tổng chiều dài dây cáp MA + MB nhỏ nhất; hoặc tìm giá trị nhỏ nhất của T = √(MA² + MB²) với M trên (Oxy).
`.trim();

export const GEOGRAPHY_TEST15_MATERIAL = `
ĐỊA LÝ 12 — ÔN TẬP KIỂM TRA 15 PHÚT (BÀI 7, 8, 9)
Bài 7: Dân số Việt Nam năm 2024:
- Dân tộc Kinh chiếm khoảng 85% dân số.
- Việt Nam đang trong thời kỳ cơ cấu dân số vàng và đã bước vào giai đoạn già hóa dân số.
- Tỉ lệ tăng dân số tự nhiên có xu hướng giảm dần (không tăng nhanh).
- Tình trạng mất cân bằng giới tính khi sinh vẫn còn cao (khoảng 111,4 bé trai / 100 bé gái).
- Mật độ dân số cao nhất cả nước là Đồng bằng sông Hồng; thấp nhất là Tây Nguyên (và Trung du miền núi phía Bắc ở mức thấp).
Bài 8: Lao động và việc làm:
- Nguồn lao động dồi dào, cần cù, có kinh nghiệm sản xuất nông nghiệp nhưng điểm hạn chế lớn nhất hiện nay là tỉ lệ lao động qua đào tạo còn thấp (đạt khoảng 28,4% năm 2024).
- Cơ cấu sử dụng lao động theo thành phần kinh tế chuyển dịch theo hướng giảm tỉ trọng khu vực Nhà nước, tăng nhanh tỉ trọng khu vực có vốn đầu tư nước ngoài (FDI).
Bài 9: Đô thị hóa:
- Tỉ lệ dân thành thị năm 2024 đạt khoảng 38,5%.
- Vùng có tỉ lệ đô thị hóa cao nhất cả nước là Đông Nam Bộ (62,8%).
`.trim();

export const FRENCH_TEST15_MATERIAL = `
TIẾNG PHÁP — TÓM TẮT LÝ THUYẾT ÔN TẬP KIỂM TRA 15 PHÚT (CHỦ ĐỀ TRANG PHỤC)
- Từ vựng trang phục: une robe (váy), un pantalon (quần dài), une chemise (áo sơ mi), un tee-shirt (áo phông), un pull (áo len), un manteau (áo khoác), un short (quần đùi), des sandales (dép), des tongs (dép xỏ ngón), des chaussures plates (giày bệt), des chaussures à talons (giày cao gót), un imperméable (áo mưa), un maillot de bain (đồ bơi).
- Lượng từ (Quantité): beaucoup de (nhiều), un peu de (một ít), quelques (một vài - không đi với de), assez de (đủ), trop de (quá nhiều).
- Tính từ chỉ định (Adjectifs démonstratifs): ce (danh từ giống đực số ít bắt đầu bằng phụ âm), cet (danh từ giống đực số ít bắt đầu bằng nguyên âm hoặc h câm như cet homme, cet hôtel, cet espace), cette (giống cái số ít), ces (số nhiều).
- Cấu trúc câu mô tả trang phục: s'habiller en + màu sắc (Pierre s'habille en blanc); porter + trang phục + màu sắc (Je porte un pantalon noir et une chemise rouge).
`.trim();

export const ENGLISH_TEST15_MATERIAL = `
TIẾNG ANH 12 — ÔN TẬP KIỂM TRA 15 PHÚT (URBANIZATION & GREEN LIVING)
- Urbanization vocabulary: rapid urbanization, urban sprawl, rural-to-urban migration, infrastructure overload, affordable housing, high-rise buildings, traffic congestion, sustainable city planning.
- Green Living vocabulary: carbon footprint, renewable energy, biodegradable packaging, compost organic waste, eco-friendly habits, single-use plastics, recycling bin, energy-efficient appliances.
- Grammar focus: Double comparatives (The more crowded cities become, the more polluted the air gets), Present perfect for ongoing trends (Urban populations have grown rapidly over the past decade), Verbs with prepositions (rely on, cut down on, dispose of, switch to).
`.trim();

export const LITERATURE_MINIQUIZ_QUESTIONS = [
  {
    q: 'Câu 1: Thể loại truyện truyền kì của văn học trung đại Việt Nam được tiếp thu từ nền văn học nào?',
    options: ['A. Văn học Ấn Độ', 'B. Văn học Trung Quốc', 'C. Văn học phương Tây', 'D. Văn học dân gian'],
    answer: 'B. Văn học Trung Quốc',
  },
  {
    q: 'Câu 2: Đặc điểm nào sau đây KHÔNG thuộc về truyện truyền kì?',
    options: [
      'A. Nhân vật có sự tương giao giữa thần và người, cõi sống và chết.',
      'B. Thường mượn chuyện "xưa" để nói chuyện "nay".',
      'C. Là văn học truyền miệng, không có dấu ấn sáng tạo cá nhân.',
      'D. Có các mô típ người hóa thần, người chết sống lại.',
    ],
    answer: 'C. Là văn học truyền miệng, không có dấu ấn sáng tạo cá nhân.',
  },
  {
    q: 'Câu 3: Yếu tố kì ảo trong truyện truyền kì có vai trò gì?',
    options: [
      'A. Chỉ để làm câu chuyện thêm liêu trai, rùng rợn.',
      'B. Kín đáo phản ánh hiện thực và bộc lộ thái độ của người viết.',
      'C. Ghi chép lại các sự kiện lịch sử chính xác.',
      'D. Tạo ra một thế giới hoàn toàn tách biệt với cõi trần.',
    ],
    answer: 'B. Kín đáo phản ánh hiện thực và bộc lộ thái độ của người viết.',
  },
  {
    q: 'Câu 4: Sự khác biệt cốt lõi giữa truyện truyền kì và truyện cổ dân gian là:',
    options: [
      'A. Truyện truyền kì không có yếu tố ma quỷ.',
      'B. Truyện truyền kì là văn học viết, thể hiện cá tính sáng tạo của tác giả.',
      'C. Truyện truyền kì chỉ viết về thế giới thần tiên.',
      'D. Truyện cổ dân gian mượn chuyện xưa để nói chuyện nay.',
    ],
    answer: 'B. Truyện truyền kì là văn học viết, thể hiện cá tính sáng tạo của tác giả.',
  },
  {
    q: 'Câu 5: Đặc trưng của "Ngôn ngữ trang trọng" là gì?',
    options: [
      'A. Thường sử dụng tiếng lóng và câu rút gọn.',
      'B. Đảm bảo chuẩn mực ngữ âm, từ vựng, không dùng từ thông tục.',
      'C. Chỉ dùng trong giao tiếp hằng ngày với bạn bè.',
      'D. Nhằm gia tăng yếu tố tình cảm, thu gọn khoảng cách giao tiếp.',
    ],
    answer: 'B. Đảm bảo chuẩn mực ngữ âm, từ vựng, không dùng từ thông tục.',
  },
];

export interface Test15AutoGenWindow {
  studyDates: [string, string];
  daysBefore: number;
  isInWindow: boolean;
  slotIndex: 1 | 2 | null;
}

/**
 * Kiểm tra trạng thái cửa sổ tự sinh đề ôn trước 2 ngày của bài kiểm tra 15 phút.
 * VD: Ngày kiểm tra 06/12 -> ngày 04/12 là slot 1 (trước 2 ngày), ngày 05/12 là slot 2 (trước 1 ngày).
 */
export function getTest15AutoGenWindow(testDate: string, todayYmd: string): Test15AutoGenWindow {
  const studyDates = test15StudyDates(testDate);
  let daysBefore = 99;
  try {
    daysBefore = differenceInCalendarDays(parseISO(testDate), parseISO(todayYmd));
  } catch {
    daysBefore = 99;
  }
  const isInWindow = daysBefore === 2 || daysBefore === 1;
  const slotIndex: 1 | 2 | null = daysBefore === 2 ? 1 : daysBefore === 1 ? 2 : null;
  return { studyDates, daysBefore, isInWindow, slotIndex };
}

export function formatShortDate(ymd: string): string {
  try {
    return format(parseISO(ymd), 'dd/MM');
  } catch {
    return ymd;
  }
}

/**
 * Sinh đề kiểm tra thử Toán 15 phút chuẩn 10 câu trắc nghiệm (Nhận biết, Thông hiểu)
 * + 2 câu tự luận vận dụng bám sát độ khó 4 đề Toán Workmap (Vector & Oxyz).
 * Tổng thời lượng: 10 × 60s + 2 × 150s = 900s (15 phút).
 */
export function buildMathWorkmapPracticeTest(title = 'Đề kiểm tra thử 15 phút Toán — Vector & Oxyz'): Test15PracticeTest {
  const questions: Test15Question[] = [
    {
      id: 'q1',
      type: 'mcq',
      topic: 'Nhận biết · Quy tắc hình hộp (BT1)',
      question: 'Cho hình hộp ABCD.A\'B\'C\'D\'. Đẳng thức vectơ nào sau đây là đúng?',
      options: [
        'A. AC\' = AB + AD + AA\'',
        'B. AC\' = AB + AD + AC',
        'C. AB\' = AB + AD + AA\'',
        'D. DB = DA + DC + DD\'',
      ],
      correctAnswer: 'A. AC\' = AB + AD + AA\'',
      explanation: 'Theo quy tắc hình hộp với ba cạnh xuất phát từ đỉnh A là AB, AD, AA\', ta có vectơ đường chéo AC\' = AB + AD + AA\'.',
      source: 'BÀI 1: VECTƠ TRONG KHÔNG GIAN (math-1.tex)',
      estimatedSeconds: 45,
    },
    {
      id: 'q2',
      type: 'mcq',
      topic: 'Nhận biết · Trọng tâm tứ diện (BT1)',
      question: 'Cho tứ diện ABCD có trọng tâm G. Khẳng định nào sau đây là đúng?',
      options: [
        'A. GA + GB + GC + GD = 0',
        'B. AG = 2/3(AB + AC + AD)',
        'C. OG = 1/3(OA + OB + OC + OD)',
        'D. DA + DB + DC = 4 DG',
      ],
      correctAnswer: 'A. GA + GB + GC + GD = 0',
      explanation: 'Trọng tâm G của tứ diện ABCD thỏa mãn hệ thức vectơ GA + GB + GC + GD = 0 và AG = 1/4(AB + AC + AD).',
      source: 'BÀI 1: VECTƠ TRONG KHÔNG GIAN (math-1.tex)',
      estimatedSeconds: 45,
    },
    {
      id: 'q3',
      type: 'mcq',
      topic: 'Nhận biết · Tọa độ vectơ (BT3)',
      question: 'Trong không gian Oxyz, cho vectơ a = 2i - 3j + 5k. Tọa độ của vectơ a là:',
      options: [
        'A. (2; -3; 5)',
        'B. (2; 3; 5)',
        'C. (-2; 3; -5)',
        'D. (2; -3; -5)',
      ],
      correctAnswer: 'A. (2; -3; 5)',
      explanation: 'Hệ số của các vectơ đơn vị i, j, k lần lượt là 2, -3, 5 nên a = (2; -3; 5).',
      source: 'BÀI 3: HỆ TỌA ĐỘ TRONG KHÔNG GIAN OXYZ (math-3.tex)',
      estimatedSeconds: 45,
    },
    {
      id: 'q4',
      type: 'mcq',
      topic: 'Nhận biết · Hình chiếu vuông góc (BT3)',
      question: 'Trong không gian Oxyz, hình chiếu vuông góc của điểm M(3; -4; 7) trên mặt phẳng (Oxy) có tọa độ là:',
      options: [
        'A. (0; 0; 7)',
        'B. (3; -4; 0)',
        'C. (3; 0; 7)',
        'D. (0; -4; 7)',
      ],
      correctAnswer: 'B. (3; -4; 0)',
      explanation: 'Chiếu vuông góc lên mặt phẳng (Oxy) giữ nguyên hoành độ, tung độ và đưa cao độ z về 0: M\'(3; -4; 0).',
      source: 'BÀI 3: HỆ TỌA ĐỘ TRONG KHÔNG GIAN OXYZ (math-3.tex)',
      estimatedSeconds: 45,
    },
    {
      id: 'q5',
      type: 'mcq',
      topic: 'Nhận biết · Phương trình mặt phẳng tọa độ (BT4)',
      question: 'Trong không gian Oxyz, phương trình của mặt phẳng tọa độ (Oxz) là:',
      options: [
        'A. x = 0',
        'B. y = 0',
        'C. z = 0',
        'D. x + z = 0',
      ],
      correctAnswer: 'B. y = 0',
      explanation: 'Mọi điểm thuộc mặt phẳng (Oxz) đều có tung độ y = 0.',
      source: 'BÀI 4: LUYỆN TẬP TỔNG HỢP OXYZ (math-4.tex)',
      estimatedSeconds: 45,
    },
    {
      id: 'q6',
      type: 'mcq',
      topic: 'Thông hiểu · Tọa độ vectơ & độ dài (BT3–BT4)',
      question: 'Trong không gian Oxyz, cho A(1; 0; -2) và B(2; 1; -1). Độ dài đoạn thẳng AB bằng:',
      options: [
        'A. √3',
        'B. 3',
        'C. √2',
        'D. 2',
      ],
      correctAnswer: 'A. √3',
      explanation: 'Vectơ AB = (2 - 1; 1 - 0; -1 - (-2)) = (1; 1; 1), suy ra AB = √(1² + 1² + 1²) = √3.',
      source: 'BÀI 4: LUYỆN TẬP TỔNG HỢP OXYZ (math-4.tex)',
      estimatedSeconds: 75,
    },
    {
      id: 'q7',
      type: 'mcq',
      topic: 'Thông hiểu · Tích vô hướng & góc (BT1–BT2)',
      question: 'Cho hai vectơ a, b thỏa mãn |a| = 3, |b| = 2 và a · b = -3. Góc giữa hai vectơ a và b bằng:',
      options: [
        'A. 30°',
        'B. 60°',
        'C. 120°',
        'D. 150°',
      ],
      correctAnswer: 'C. 120°',
      explanation: 'cos(a, b) = (a · b) / (|a| · |b|) = -3 / (3 · 2) = -1/2, suy ra góc giữa hai vectơ là 120°.',
      source: 'BÀI 1: VECTƠ TRONG KHÔNG GIAN (math-1.tex)',
      estimatedSeconds: 75,
    },
    {
      id: 'q8',
      type: 'mcq',
      topic: 'Thông hiểu · Điều kiện vuông góc (BT2–BT3)',
      question: 'Trong không gian Oxyz, cho u = (1; m; -2) và v = (3; -1; m + 1). Giá trị của m để u ⊥ v là:',
      options: [
        'A. m = 1/3',
        'B. m = -1/3',
        'C. m = 1',
        'D. m = -1',
      ],
      correctAnswer: 'A. m = 1/3',
      explanation: 'u ⊥ v ⇔ u · v = 0 ⇔ 1·3 + m·(-1) + (-2)(m + 1) = 0 ⇔ 3 - m - 2m - 2 = 0 ⇔ 3m = 1 ⇔ m = 1/3.',
      source: 'BÀI 3: HỆ TỌA ĐỘ TRONG KHÔNG GIAN OXYZ (math-3.tex)',
      estimatedSeconds: 75,
    },
    {
      id: 'q9',
      type: 'mcq',
      topic: 'Thông hiểu · Trọng tâm tam giác (BT3)',
      question: 'Trong không gian Oxyz, cho tam giác ABC với A(1; 0; 2), B(-2; 3; 1), C(4; 3; 6). Tọa độ trọng tâm G của tam giác ABC là:',
      options: [
        'A. (1; 2; 3)',
        'B. (3; 6; 9)',
        'C. (1; 3; 3)',
        'D. (2; 2; 3)',
      ],
      correctAnswer: 'A. (1; 2; 3)',
      explanation: 'G = ((1 - 2 + 4)/3; (0 + 3 + 3)/3; (2 + 1 + 6)/3) = (1; 2; 3).',
      source: 'BÀI 3: HỆ TỌA ĐỘ TRONG KHÔNG GIAN OXYZ (math-3.tex)',
      estimatedSeconds: 75,
    },
    {
      id: 'q10',
      type: 'mcq',
      topic: 'Thông hiểu · Điểm đối xứng & hình bình hành (BT3)',
      question: 'Trong không gian Oxyz, cho hình bình hành ABCD có A(1; 2; -1), B(3; 0; 2), C(2; -3; 4). Tọa độ đỉnh D là:',
      options: [
        'A. (0; -1; 1)',
        'B. (4; -5; 7)',
        'C. (0; 1; -1)',
        'D. (2; -1; 1)',
      ],
      correctAnswer: 'A. (0; -1; 1)',
      explanation: 'Tứ giác ABCD là hình bình hành ⇔ AB = DC ⇔ D = A + C - B = (1+2-3; 2-3-0; -1+4-2) = (0; -1; 1).',
      source: 'BÀI 3: HỆ TỌA ĐỘ TRONG KHÔNG GIAN OXYZ (math-3.tex)',
      estimatedSeconds: 75,
    },
    {
      id: 'q11',
      type: 'short_answer',
      topic: 'Vận dụng · Tự luận 1 — Biểu diễn vectơ & Oxyz (BT1–BT3)',
      question: 'Tự luận 1 (Vận dụng): Trong không gian Oxyz, cho hai điểm A(2; 1; -1) và B(4; -3; 3). Tìm tọa độ điểm M thuộc trục Oy sao cho tam giác MAB cân tại M.',
      options: [],
      correctAnswer: 'M(0; -1/2; 0). Hướng giải: Đặt M(0; y; 0) ∈ Oy. Ta có MA² = 4 + (y - 1)² + 1 = y² - 2y + 6 và MB² = 16 + (y + 3)² + 9 = y² + 6y + 34. Để △MAB cân tại M thì MA² = MB² ⇔ -2y + 6 = 6y + 34 ⇔ 8y = -28 ⇔ y = -7/2. Vậy M(0; -7/2; 0).',
      explanation: 'Điểm M trên trục Oy có dạng M(0; y; 0). Giải phương trình MA² = MB²: 2² + (y-1)² + (-1)² = 4² + (y+3)² + 3² ⇔ y² - 2y + 6 = y² + 6y + 34 ⇔ 8y = -28 ⇔ y = -7/2 ⇒ M(0; -7/2; 0). (Kiểm tra M không thẳng hàng với A, B vì xA=2, xB=4).',
      source: 'BÀI 3: HỆ TỌA ĐỘ TRONG KHÔNG GIAN OXYZ (math-3.tex)',
      estimatedSeconds: 150,
    },
    {
      id: 'q12',
      type: 'short_answer',
      topic: 'Vận dụng · Tự luận 2 — Cực trị khoảng cách Oxyz (BT3–BT4)',
      question: 'Tự luận 2 (Vận dụng): Trong không gian Oxyz, cho hai điểm A(1; 1; 2) và B(-1; 3; 0). Xét điểm M di động trên mặt phẳng (Oxy). Tìm tọa độ M và giá trị nhỏ nhất của biểu thức T = √(MA² + MB²).',
      options: [],
      correctAnswer: 'M(0; 2; 0) và T_min = 2√2. Hướng giải: Gọi I(0; 2; 1) là trung điểm AB. Ta có MA² + MB² = 2MI² + AB²/2. Với AB = √((-2)² + 2² + (-2)²) = 2√3 ⇒ AB²/2 = 6. Để T nhỏ nhất thì MI nhỏ nhất ⇔ M là hình chiếu vuông góc của I trên (Oxy) ⇒ M(0; 2; 0), MI_min = 1. Khi đó MA² + MB² ≥ 2(1)² + 6 = 8 ⇒ T_min = √8 = 2√2.',
      explanation: 'Sử dụng công thức trung tuyến trong không gian: MA² + MB² = 2MI² + AB²/2 với I(0; 2; 1) là trung điểm AB. Khoảng cách ngắn nhất từ I xuống (Oxy) đạt tại hình chiếu M(0; 2; 0) với MI = 1, cho T_min = √(2·1 + 6) = 2√2.',
      source: 'BÀI 4: LUYỆN TẬP TỔNG HỢP OXYZ (math-4.tex)',
      estimatedSeconds: 150,
    },
  ];
  // Sửa lại đáp án câu 11 nhất quán hoàn toàn
  questions[10].correctAnswer =
    'M(0; -7/2; 0). Đặt M(0; y; 0) ∈ Oy. MA² = 2² + (y - 1)² + 1² = y² - 2y + 6; MB² = 4² + (y + 3)² + 3² = y² + 6y + 34. Tam giác MAB cân tại M ⇔ MA² = MB² ⇔ 8y = -28 ⇔ y = -7/2 ⇒ M(0; -7/2; 0).';

  return {
    title,
    durationSeconds: TEST15_DURATION_SECONDS,
    missingTopics: [],
    questions,
  };
}

/** Đề ôn tập 15 phút môn Địa lý (Bài 7, 8, 9) theo báo cáo PDF trang 7–8. */
export function buildGeographyPracticeTest(title = 'Mini-Test ôn trọng tâm Địa lý (Bài 7, 8, 9)'): Test15PracticeTest {
  return {
    title,
    durationSeconds: TEST15_DURATION_SECONDS,
    missingTopics: [],
    questions: [
      {
        id: 'q1', type: 'mcq', topic: 'Bài 7 · Cơ cấu dân số VN 2024',
        question: 'Đặc điểm nào sau đây KHÔNG đúng với cơ cấu dân số Việt Nam năm 2024?',
        options: [
          'A. Đang có cơ cấu dân số vàng và bước vào thời kì già hóa.',
          'B. Dân tộc Kinh chiếm 85% dân số.',
          'C. Tỉ lệ tăng dân số đang có xu hướng tăng nhanh.',
          'D. Mất cân bằng giới tính khi sinh (111,4 bé trai/100 bé gái).',
        ],
        correctAnswer: 'C. Tỉ lệ tăng dân số đang có xu hướng tăng nhanh.',
        explanation: 'Tỉ lệ tăng dân số tự nhiên của Việt Nam có xu hướng giảm dần, không tăng nhanh.',
        source: 'Bài 7: Dân số Việt Nam năm 2024',
        estimatedSeconds: 180,
      },
      {
        id: 'q2', type: 'mcq', topic: 'Bài 7 · Mật độ dân số',
        question: 'Vùng có mật độ dân số cao nhất và thấp nhất nước ta hiện nay lần lượt là:',
        options: [
          'A. ĐB sông Hồng và Tây Nguyên.',
          'B. ĐB sông Hồng và Trung du miền núi phía Bắc.',
          'C. Đông Nam Bộ và Tây Bắc.',
          'D. ĐB sông Cửu Long và Bắc Trung Bộ.',
        ],
        correctAnswer: 'A. ĐB sông Hồng và Tây Nguyên.',
        explanation: 'Đồng bằng sông Hồng có mật độ dân số cao nhất cả nước, trong khi Tây Nguyên có mật độ thấp nhất.',
        source: 'Bài 7: Dân số Việt Nam năm 2024',
        estimatedSeconds: 180,
      },
      {
        id: 'q3', type: 'mcq', topic: 'Bài 8 · Chất lượng nguồn lao động',
        question: 'Về chất lượng nguồn lao động Việt Nam, điểm hạn chế lớn nhất hiện nay là:',
        options: [
          'A. Thiếu kinh nghiệm sản xuất nông nghiệp.',
          'B. Tỉ lệ lao động qua đào tạo còn thấp (đạt 28,4% năm 2024).',
          'C. Không có khả năng tiếp thu khoa học công nghệ.',
          'D. Sự phân bố lao động đồng đều giữa các vùng.',
        ],
        correctAnswer: 'B. Tỉ lệ lao động qua đào tạo còn thấp (đạt 28,4% năm 2024).',
        explanation: 'Hạn chế lớn nhất của lao động nước ta là tỉ lệ qua đào tạo có bằng cấp/chứng chỉ mới đạt 28,4% năm 2024.',
        source: 'Bài 8: Lao động và việc làm',
        estimatedSeconds: 180,
      },
      {
        id: 'q4', type: 'mcq', topic: 'Bài 8 · Cơ cấu lao động theo thành phần kinh tế',
        question: 'Cơ cấu sử dụng lao động theo thành phần kinh tế ở nước ta đang có sự chuyển dịch theo hướng:',
        options: [
          'A. Tăng tỉ lệ lao động ở khu vực kinh tế Nhà nước.',
          'B. Giảm tỉ lệ lao động ở khu vực có vốn FDI.',
          'C. Tăng tỉ lệ lao động ở khu vực có vốn đầu tư nước ngoài (FDI).',
          'D. Giữ nguyên tỉ trọng các khu vực.',
        ],
        correctAnswer: 'C. Tăng tỉ lệ lao động ở khu vực có vốn đầu tư nước ngoài (FDI).',
        explanation: 'Quá trình mở cửa và hội nhập giúp khu vực có vốn đầu tư nước ngoài (FDI) thu hút ngày càng nhiều lao động.',
        source: 'Bài 8: Lao động và việc làm',
        estimatedSeconds: 180,
      },
      {
        id: 'q5', type: 'mcq', topic: 'Bài 9 · Đô thị hóa 2024',
        question: 'Tỉ lệ dân thành thị của nước ta năm 2024 đạt khoảng bao nhiêu và vùng nào có tỉ lệ đô thị hóa cao nhất?',
        options: [
          'A. 38,5% - Đông Nam Bộ (62,8%).',
          'B. 38,5% - Đồng bằng sông Hồng.',
          'C. 50% - Thành phố Hồ Chí Minh.',
          'D. 23,9% - Trung du miền núi phía Bắc.',
        ],
        correctAnswer: 'A. 38,5% - Đông Nam Bộ (62,8%).',
        explanation: 'Năm 2024, tỉ lệ dân thành thị cả nước đạt khoảng 38,5%, cao nhất là vùng Đông Nam Bộ (62,8%).',
        source: 'Bài 9: Đô thị hóa',
        estimatedSeconds: 180,
      },
    ],
  };
}

/** Mini-Test ôn tập Tiếng Pháp (10 MCQ + 2 câu viết lại câu) theo báo cáo PDF trang 6–7. */
export function buildFrenchPracticeTest(title = 'Mini-Test ôn tập Tiếng Pháp — Trang phục (10 TN + 2 TL)'): Test15PracticeTest {
  return {
    title,
    durationSeconds: TEST15_DURATION_SECONDS,
    missingTopics: [],
    questions: [
      {
        id: 'q1', type: 'mcq', topic: 'Từ vựng trang phục',
        question: 'Il fait froid. Antoine met ______.',
        options: ['A. un short', 'B. un pull', 'C. des sandales', 'D. un maillot de bain'],
        correctAnswer: 'B. un pull',
        explanation: 'Trời lạnh (Il fait froid) nên mặc áo len (un pull).',
        source: 'Từ vựng trang phục', estimatedSeconds: 70,
      },
      {
        id: 'q2', type: 'mcq', topic: 'Từ vựng trang phục',
        question: 'Pour aller danser, Lucie met ______.',
        options: ['A. des tongs', 'B. un imperméable', 'C. une robe et des chaussures plates', 'D. un manteau'],
        correctAnswer: 'C. une robe et des chaussures plates',
        explanation: 'Đi khiêu vũ phù hợp mặc váy và giày bệt (une robe et des chaussures plates).',
        source: 'Từ vựng trang phục', estimatedSeconds: 70,
      },
      {
        id: 'q3', type: 'mcq', topic: 'Lượng từ (Quantité)',
        question: 'J\'ai ______ livres dans ma bibliothèque.',
        options: ['A. beaucoup de', 'B. un peu de', 'C. quelques de', 'D. trop'],
        correctAnswer: 'A. beaucoup de',
        explanation: 'Dùng "beaucoup de" + danh từ số nhiều không mạo từ ("quelques" không đi kèm "de").',
        source: 'Lượng từ (Quantité)', estimatedSeconds: 70,
      },
      {
        id: 'q4', type: 'mcq', topic: 'Lượng từ (Quantité)',
        question: 'Est-ce que tu manges ______ légumes ?',
        options: ['A. un verre de', 'B. assez de', 'C. une', 'D. des'],
        correctAnswer: 'B. assez de',
        explanation: '"assez de" diễn tả số lượng đủ ("ăn đủ rau củ").',
        source: 'Lượng từ (Quantité)', estimatedSeconds: 70,
      },
      {
        id: 'q5', type: 'mcq', topic: 'Tính từ chỉ định',
        question: 'Complétez avec l\'adjectif démonstratif : "______ homme est courageux."',
        options: ['A. Ce', 'B. Cet', 'C. Cette', 'D. Ces'],
        correctAnswer: 'B. Cet',
        explanation: '"homme" là danh từ giống đực số ít bắt đầu bằng h câm nên dùng "Cet".',
        source: 'Tính từ chỉ định', estimatedSeconds: 70,
      },
      {
        id: 'q6', type: 'mcq', topic: 'Tính từ chỉ định',
        question: 'Complétez : "______ hôtel est splendide."',
        options: ['A. Ce', 'B. Cet', 'C. Cette', 'D. Ces'],
        correctAnswer: 'B. Cet',
        explanation: '"hôtel" là danh từ giống đực số ít bắt đầu bằng h câm nên dùng "Cet".',
        source: 'Tính từ chỉ định', estimatedSeconds: 70,
      },
      {
        id: 'q7', type: 'mcq', topic: 'Tính từ chỉ định',
        question: 'Complétez : "Je ne trouve pas ______ espace intéressant."',
        options: ['A. ce', 'B. cet', 'C. cette', 'D. ces'],
        correctAnswer: 'B. cet',
        explanation: '"espace" là danh từ giống đực số ít bắt đầu bằng nguyên âm e nên dùng "cet".',
        source: 'Tính từ chỉ định', estimatedSeconds: 70,
      },
      {
        id: 'q8', type: 'mcq', topic: 'Lượng từ (Quantité)',
        question: 'Nadia porte un chemisier avec ______ motifs.',
        options: ['A. beaucoup', 'B. un peu', 'C. quelques', 'D. un'],
        correctAnswer: 'C. quelques',
        explanation: '"quelques" đứng trực tiếp trước danh từ số nhiều không cần "de".',
        source: 'Lượng từ (Quantité)', estimatedSeconds: 70,
      },
      {
        id: 'q9', type: 'mcq', topic: 'Từ vựng trang phục',
        question: 'Quand il pleut, il faut mettre ______.',
        options: ['A. un imperméable', 'B. des sandales', 'C. un tee-shirt', 'D. un short'],
        correctAnswer: 'A. un imperméable',
        explanation: 'Khi trời mưa cần mặc áo mưa (un imperméable).',
        source: 'Từ vựng trang phục', estimatedSeconds: 70,
      },
      {
        id: 'q10', type: 'mcq', topic: 'Tính từ chỉ định',
        question: 'Complétez : "______ chemise bleue est très élégante."',
        options: ['A. Ce', 'B. Cet', 'C. Cette', 'D. Ces'],
        correctAnswer: 'C. Cette',
        explanation: '"chemise" là danh từ giống cái số ít (une chemise) nên dùng "Cette".',
        source: 'Tính từ chỉ định', estimatedSeconds: 70,
      },
      {
        id: 'q11', type: 'short_answer', topic: 'Tự luận 1 · Mettez en ordre',
        question: 'Mettez en ordre (Viết lại câu): s\'habille / en / Pierre / blanc.',
        options: [],
        correctAnswer: 'Pierre s\'habille en blanc.',
        explanation: 'Cấu trúc: Chủ ngữ (Pierre) + động từ phản thân (s\'habille) + en + màu sắc (blanc).',
        source: 'Cấu trúc câu mô tả trang phục', estimatedSeconds: 100,
      },
      {
        id: 'q12', type: 'short_answer', topic: 'Tự luận 2 · Mettez en ordre',
        question: 'Mettez en ordre (Viết lại câu): porte / un / Je / noir / et / une / chemise / pantalon / rouge.',
        options: [],
        correctAnswer: 'Je porte un pantalon noir et une chemise rouge.',
        explanation: 'Tính từ màu sắc đứng sau danh từ và hợp giống: un pantalon noir, une chemise rouge.',
        source: 'Cấu trúc câu mô tả trang phục', estimatedSeconds: 100,
      },
    ],
  };
}

export function buildPresetPracticeTestForSubject(subject: string, title?: string): Test15PracticeTest | null {
  const key = getSubjectKey(subject);
  if (key === 'toan') return buildMathWorkmapPracticeTest(title || undefined);
  if (key === 'dia ly') return buildGeographyPracticeTest(title || undefined);
  if (key === 'tieng phap') return buildFrenchPracticeTest(title || undefined);
  return null;
}
