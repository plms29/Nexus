import { normalizeClassId } from './class-utils';

export interface ClassRoster {
  classId: string;
  homeroomTeacher?: string;
  /** Tên học sinh theo thứ tự trong danh sách gốc */
  students: string[];
}

/**
 * Danh sách lớp dùng để chia nhóm khi giáo viên chuyển bài sang làm nhóm.
 * Lớp 12/22 lấy nguyên văn từ sơ đồ lớp (48 học sinh, GVCN Nguyễn Thị Hồng Đức).
 * Tài khoản student@school.com đứng tên "Minh Khoa" để học sinh demo thấy được nhóm của mình.
 */
const CLASS_ROSTERS: Record<string, ClassRoster> = {
  '12/22': {
    classId: '12/22',
    homeroomTeacher: 'Nguyễn Thị Hồng Đức',
    students: [
      'Gia Bảo', 'Bảo An', 'Cát Tường', 'Bảo Trân', 'Ánh Dương',
      'Bảo Khanh', 'Xuân Thu', 'Trần Vũ Gia Linh', 'Hà An',
      'Thuỷ Tiên', 'Thiên Di', 'Đức Hoàng', 'Phúc Khánh', 'Khắc Hiếu',
      'Minh Khoa', 'Bảo Anh', 'Bảo Ngọc', 'Đoàn Phạm Nhật Huy',
      'Bảo Châu', 'Hồng Phúc', 'Gia Như', 'Trung Hải', 'Uyên Phương',
      'Nam Khánh', 'Gia Huy', 'Thanh Nhã', 'Hoàng Nguyên', 'Kỳ Duyên',
      'Trần Gia Linh', 'Hữu Huân', 'Nguyễn Phan Minh Hiếu', 'Tùng Sơn',
      'Thùy Linh', 'Thùy Nhi', 'Phú Đức', 'Phú Khánh', 'Đức Hải',
      'Hoàng Minh Hiếu', 'Lương Vy', 'Hoàng Oanh', 'Liên Chi', 'Đan Quỳnh',
      'Phương Tú', 'Khánh Phương', 'Trí Minh', 'Hồ Nhật Huy', 'Đan Thi',
      'Hạnh Nguyên',
    ],
  },
  '11/13': {
    classId: '11/13',
    students: [
      'Nguyễn Hữu Duy An', 'Dương Lê Hoàng Anh', 'Lê Nguyễn Bảo Châu',
      'Văn Hà Quỳnh Chi', 'Lê Tự Đạt', 'Lê Thanh Hà', 'Trương Đoàn Nhật Hà',
      'Hoàng Bảo Hân', 'Võ Minh Hiếu', 'Lê Minh Hoàng', 'Nguyễn Quốc Minh Huy',
      'Dương Trần Quốc Khánh', 'Hồ Long Khánh', 'Trần Đình Nam Khánh', 'Trần Huy Khánh',
      'Trần Tuấn Kiệt', 'Đặng Như Thiên Kim', 'Khuất Hoàng Thiên Kim', 'Nguyễn Thị Ngọc Kim',
      'Vũ Từ Ngọc Linh', 'Đặng Phước Lộc', 'Lê Công Mẫn', 'Nguyễn Nguyên Minh', 'Lê Hải My',
      'Nguyễn Châu Thảo Nguyên', 'Nguyễn Ngọc Anh Nguyên', 'Nguyễn Phú Phúc Nguyên',
      'Lê Nguyễn Minh Nguyệt', 'Dương Phú Nhân', 'Trần Việt Nhân', 'Mai Hải Uyên',
      'Lê Nguyễn Phương', 'Phùng Hoàng Quân', 'Huỳnh Đức Bảo Tân', 'Lê Hồ Nam Thắng',
      'Lưu Dương Gia Thịnh', 'Trương Hà Anh Thư', 'Võ Minh Bảo Thư', 'Phạm Ngọc Khánh Thy',
      'Dương Ngọc Bửu Trân', 'Lê Tuyết Trinh', 'Phạm Nguyễn Trần Trung', 'Lê Bá Hoàng Tú',
      'Phạm Ngọc Thanh Tuấn', 'Hoàng Ngọc Tường', 'Đỗ Lê Hoài Vĩ',
    ],
  },
};

export function getClassRoster(classId?: string | null): ClassRoster | null {
  return CLASS_ROSTERS[normalizeClassId(classId)] ?? null;
}
