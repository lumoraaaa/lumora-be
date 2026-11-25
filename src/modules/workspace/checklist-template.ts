/** Default production checklist created for every new shoot. */
export const DEFAULT_CHECKLIST = [
  { stage: 'PREPARE', title: 'Xác nhận brief và ý tưởng với khách' },
  {
    stage: 'PREPARE',
    title: 'Kiểm tra địa điểm, giờ hẹn và phương án dự phòng',
  },
  { stage: 'PREPARE', title: 'Sạc pin, format thẻ nhớ, vệ sinh ống kính' },
  { stage: 'SHOOT', title: 'Chụp đủ danh sách khung hình đã thống nhất' },
  { stage: 'SHOOT', title: 'Sao lưu ảnh gốc ngay sau buổi chụp' },
  { stage: 'POST', title: 'Lọc ảnh và tải ảnh preview cho khách chọn' },
  { stage: 'POST', title: 'Hậu kỳ các ảnh khách đã chọn' },
  { stage: 'DELIVERY', title: 'Kiểm tra chất lượng trước khi bàn giao' },
].map((item, index) => ({ ...item, sortOrder: index }));

export const CHECKLIST_STAGES = [
  'PREPARE',
  'SHOOT',
  'POST',
  'DELIVERY',
] as const;
