/**
 * Sổ tay vận hành Lumora: tài liệu tri thức viết tay cho trợ lý AI.
 *
 * Quy ước để luôn nhất quán với hệ thống:
 * - Không ghi giá, giờ mở cửa, địa chỉ, số mốc hoàn tiền hay hạn đổi lịch:
 *   các số liệu đó nằm trong tài liệu đồng bộ (studio:*, package:*) hoặc do
 *   công cụ đọc trực tiếp từ database.
 * - Chỉ mô tả chức năng đang có trong hệ thống; chính sách giả lập (không do
 *   code quyết định) được đánh dấu `simulated` để báo cáo và rà soát.
 */
export type HandbookDocument = {
  /** sourceRef = `handbook:<key>`; không đổi key sau khi đã seed. */
  key: string;
  category: string;
  /** FAQ: mỗi mục `## …?` được lập chỉ mục thành một đoạn riêng. */
  type: 'MANUAL' | 'FAQ';
  title: string;
  body: string;
  /** Có nội dung là chính sách giả lập cho demo, không do code áp dụng. */
  simulated?: string;
};

export const doc = (document: HandbookDocument) => document;
