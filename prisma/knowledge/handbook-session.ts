import { doc } from './handbook-types.js';

/** E (yêu cầu). Quy trình trong buổi chụp. */
export const sessionDocs = [
  doc({
    key: 'buoi-chup-dien-bien',
    category: 'quy-trinh-chup',
    type: 'MANUAL',
    title: 'Diễn biến một buổi chụp tại Lumora',
    body: `## Tiếp đón và xác nhận
Nhân viên xác nhận thông tin đơn tại quầy; nhiếp ảnh gia phụ trách gặp bạn để xác nhận lại concept, trang phục, số người và những ảnh nhất định phải có.

## Bắt đầu chụp
Nhiếp ảnh gia bấm bắt đầu trên hệ thống khi vào giờ chụp; đơn chuyển sang Đang chụp. Thời lượng tính từ giờ bắt đầu đã đặt.

## Trong lúc chụp
- Nhiếp ảnh gia sắp xếp ánh sáng, gợi ý tạo dáng và biểu cảm, chụp theo thứ tự đã thống nhất.
- Bạn được xem nhanh một vài ảnh trên máy để điều chỉnh tư thế, trang phục.
- Nghỉ giữa các bộ để thay đồ, dặm lại trang điểm, uống nước.

## Kết thúc
Khi hết thời lượng, đơn chuyển sang Đã chụp xong. Nếu bạn chọn thanh toán sau buổi chụp, studio hoặc nhiếp ảnh gia mở mã QR để bạn thanh toán, hoặc bạn trả tiền mặt tại quầy. Ảnh xem trước sẽ được tải lên tài khoản để bạn chọn.`,
  }),
  doc({
    key: 'buoi-chup-tao-dang-anh-sang',
    category: 'quy-trinh-chup',
    type: 'MANUAL',
    title: 'Tư vấn concept, ánh sáng và tạo dáng trong buổi chụp',
    body: `## Ánh sáng
- Chân dung, mẹ bầu: ánh sáng mềm từ softbox hoặc cửa sổ, tôn da và đường nét.
- Profile, ảnh thẻ: ánh sáng đều, rõ mặt, nền sạch.
- Sản phẩm: ánh sáng tán xạ để thấy chất liệu, hạn chế lóa.
- Ngoại cảnh: chọn giờ và hướng nắng; nhiếp ảnh gia dùng tấm hắt sáng khi cần.

## Tạo dáng
Nhiếp ảnh gia hướng dẫn từ những tư thế đơn giản: xoay vai, hạ cằm, đặt tay, chuyển trọng tâm. Với gia đình và cặp đôi, nhiếp ảnh gia gợi ý hoạt động (ôm, nắm tay, đi bộ, trò chuyện) để có biểu cảm thật.

## Thay đổi concept tại chỗ
Bạn có thể đổi thứ tự hoặc thử ý tưởng mới trong buổi chụp nếu còn thời gian và phù hợp gói. Concept cần dựng bối cảnh lớn nên thống nhất trước qua tin nhắn.`,
  }),
  doc({
    key: 'buoi-chup-thay-trang-phuc',
    category: 'quy-trinh-chup',
    type: 'MANUAL',
    title: 'Thay đổi trang phục trong buổi chụp',
    body: `## Phòng thay đồ
Studio có phòng thay đồ riêng với gương lớn và móc treo. Khi chụp ngoại cảnh, nhiếp ảnh gia gợi ý chỗ thay đồ gần nhất; hãy chuẩn bị trang phục dễ thay.

## Thời gian thay đồ
Thời gian thay đồ, chỉnh tóc, dặm lại trang điểm nằm trong thời lượng gói. Mỗi lần thay đồ thường mất 5 đến 10 phút; gia đình đông người lâu hơn.

## Gợi ý để tiết kiệm thời gian
- Sắp sẵn trang phục theo thứ tự chụp, kèm giày và phụ kiện từng bộ.
- Chụp bộ cầu kỳ nhất trước khi mọi người còn tươi tắn.
- Gia đình đông: giữ một bộ chung cho cả buổi, chỉ thay áo khoác hoặc phụ kiện.`,
  }),
  doc({
    key: 'buoi-chup-thoi-luong-keo-dai',
    category: 'quy-trinh-chup',
    type: 'MANUAL',
    title: 'Thời lượng buổi chụp và khi muốn kéo dài',
    simulated:
      'Cách xử lý kéo dài thời gian là quy ước vận hành giả lập; hệ thống không có chức năng cộng giờ.',
    body: `## Thời lượng
Mỗi gói có thời lượng cố định ghi trên trang gói. Buổi chụp bắt đầu và kết thúc theo khung giờ đã đặt. Kết thúc sớm hơn (khi đã chụp đủ) không làm thay đổi giá hay số ảnh bàn giao.

## Muốn chụp thêm thời gian
- Đơn đã đặt không cộng thêm giờ được. Nếu muốn chụp thêm, hãy đặt thêm một gói phù hợp ở khung giờ liền sau, nếu còn trống; trợ lý hoặc nhân viên có thể kiểm tra giúp.
- Vài phút cuối để hoàn tất cụm ảnh đang dở thường được nhiếp ảnh gia linh động nếu không ảnh hưởng lịch sau, nhưng không phải là cam kết.

## Muốn thêm ảnh chỉnh sửa
Không cần kéo dài buổi chụp: chọn dịch vụ bổ sung Retouch thêm 5 ảnh khi đặt lịch (với gói có dịch vụ này).`,
  }),
  doc({
    key: 'buoi-chup-noi-quy-studio',
    category: 'quy-trinh-chup',
    type: 'MANUAL',
    title: 'Quy định sử dụng thiết bị và không gian studio',
    simulated: 'Nội quy studio là quy định giả lập.',
    body: `## Thiết bị
- Đèn, chân đèn, máy ảnh và phông nền chỉ do nhân viên và nhiếp ảnh gia điều chỉnh.
- Khách được chụp ảnh hậu trường bằng điện thoại nhưng không dùng đèn flash khi nhiếp ảnh gia đang chụp.

## Không gian
- Mang giày sạch hoặc đi tất khi bước lên phông nền trắng.
- Không ăn uống trên khu vực phông nền và góc newborn; nước lọc dùng ở khu chờ.
- Không hút thuốc trong studio. Không dùng nến, pháo hoa, khói màu trong nhà.
- Trẻ em luôn có người lớn giám sát.

## Hư hại
Studio chịu trách nhiệm về thiết bị và đạo cụ của mình trong quá trình sử dụng bình thường. Hư hỏng do cố ý hoặc do thú cưng, đạo cụ khách mang theo gây ra sẽ được trao đổi bồi thường theo giá trị thực tế.`,
  }),
  doc({
    key: 'buoi-chup-tinh-huong-phat-sinh',
    category: 'ho-tro-khieu-nai',
    type: 'MANUAL',
    title: 'Xử lý tình huống phát sinh trong buổi chụp',
    simulated: 'Cách xử lý tình huống là quy trình vận hành giả lập.',
    body: `## Trẻ quấy khóc, không hợp tác
Dừng nghỉ, cho bé ăn uống, chơi. Nhiếp ảnh gia chuyển sang chụp các thành viên khác rồi quay lại. Thời gian nghỉ tính trong thời lượng gói.

## Khách mệt, không khỏe
Báo nhiếp ảnh gia để dừng nghỉ. Nếu không thể tiếp tục, studio ghi nhận phần đã chụp và liên hệ để hẹn chụp bù hoặc xử lý theo từng trường hợp.

## Sự cố thiết bị, mất điện
Nhiếp ảnh gia luôn mang thiết bị dự phòng. Nếu sự cố khiến buổi chụp gián đoạn quá 15 phút, studio bù thời gian ngay khi có thể hoặc hẹn chụp bổ sung không thu phí.

## Thời tiết khi chụp ngoài trời
Thống nhất ngay tại chỗ: chờ tạnh, chuyển địa điểm có mái che, chuyển vào studio nếu phù hợp, hoặc dời phần còn lại sang ngày khác; xem thêm chính sách đổi lịch do thời tiết.

## Không hài lòng ngay trong buổi chụp
Hãy nói ngay với nhiếp ảnh gia để điều chỉnh tư thế, ánh sáng, góc chụp; đừng đợi đến lúc nhận ảnh.`,
  }),
];
