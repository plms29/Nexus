import { SubjectGroup } from './types';

/**
 * Bỏ dấu tiếng Việt và chuẩn hóa về chữ thường để so khớp tên môn học
 * bất kể giáo viên nhập "Vật lý", "vat ly" hay "VẬT LÝ".
 */
const normalizeSubjectName = (subject?: string | null): string =>
  (subject || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export const getSubjectKey = (subject?: string | null): string => {
  const name = normalizeSubjectName(subject);
  switch (name) {
    case 'toan hoc': case 'math': case 'mathematics': return 'toan';
    case 'ly': case 'li': case 'vat li': case 'physics': return 'vat ly';
    case 'hoa': case 'chemistry': return 'hoa hoc';
    case 'anh': case 'anh van': case 'english': return 'tieng anh';
    case 'phap': case 'french': return 'tieng phap';
    case 'van': case 'van hoc': case 'literature': return 'ngu van';
    case 'su': return 'lich su';
    case 'dia': case 'dia li': return 'dia ly';
    case 'gdkt&pl': case 'gdkt & pl': case 'gdktpl': case 'gdkt pl': case 'giao duc kinh te va phap luat': return 'gdktpl';
    case 'sinh': case 'biology': return 'sinh hoc';
    case 'tin': return 'tin hoc';
    default: return name;
  }
};

// Từ khóa nhận diện môn thuộc ban tự nhiên (Toán, Lý, Hóa, Sinh, Tin, Công nghệ)
const NATURAL_KEYWORDS = ['toan', 'ly', 'vat ly', 'hoa', 'sinh', 'tin', 'cong nghe'];

// Từ khóa nhận diện môn thuộc ban xã hội (Văn, Sử, Địa, Ngoại ngữ, GDKT&PL)
const SOCIAL_KEYWORDS = [
  'van', 'ngu van', 'su', 'lich su', 'dia', 'anh', 'tieng anh', 'english',
  'phap', 'tieng phap', 'french',
  'ktpl', 'gdkt', 'gdcd', 'kinh te', 'phap luat', 'giao duc cong dan', 'ngoai ngu',
];

/**
 * Xác định môn học thuộc ban tự nhiên hay xã hội.
 * Dùng để ghi đúng subject_group cho mỗi mục workmap.
 * @param subject Tên môn học do giáo viên chọn (ví dụ: "Ngữ văn", "Vật lý")
 * @returns 'natural' hoặc 'social'; mặc định 'natural' nếu không nhận diện được
 */
export const getSubjectGroup = (subject?: string | null): SubjectGroup => {
  const name = normalizeSubjectName(subject);
  if (!name) return 'natural';

  // So khớp từ khóa dài trước để "lich su" không bị "ly" cắt ngang
  const matchesKeyword = (keywords: string[]) =>
    [...keywords]
      .sort((a, b) => b.length - a.length)
      .some(keyword => name === keyword || name.includes(keyword));

  if (matchesKeyword(SOCIAL_KEYWORDS)) return 'social';
  if (matchesKeyword(NATURAL_KEYWORDS)) return 'natural';
  return 'natural';
};
