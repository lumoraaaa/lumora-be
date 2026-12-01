import { doc } from './handbook-types.js';

/** G. Thanh toán và hoàn tiền. */
export const paymentDocs = [
  doc({
    key: 'thanh-toan-hai-cach',
    category: 'chinh-sach-thanh-toan',
    type: 'MANUAL',
    title: 'Hai cách thanh toán: thanh toán ngay hoặc sau buổi chụp',
    body: `## Không đặt cọc
Lumora không thu tiền cọc. Khi đặt lịch, bạn chọn một trong hai cách và luôn thanh toán toàn bộ giá đơn (gói cộng dịch vụ bổ sung).

## Thanh toán ngay
- Chuyển khoản toàn bộ bằng mã QR ngay sau khi đặt.
- Khung giờ được giữ 30 phút; nhận đủ tiền đúng mã thì lịch được xác nhận.
- Quá 30 phút chưa nhận tiền, đơn chuyển sang Hết hạn thanh toán và khung giờ được nhả.
- Hủy lịch: hoàn tiền theo các mốc trong Chính sách hủy lịch.

## Thanh toán sau buổi chụp
- Lịch được xác nhận ngay khi đặt.
- Sau khi chụp xong, studio hoặc nhiếp ảnh gia mở mã QR để bạn chuyển khoản toàn bộ, hoặc bạn trả tiền mặt hay chuyển khoản tại quầy.
- Ảnh chỉ được chuyển sang bước chọn ảnh và hậu kỳ khi đơn đã thanh toán đủ.
- Hủy trước giờ chụp: không mất phí.

## Nên chọn cách nào
Thanh toán ngay phù hợp khi bạn muốn hoàn tất mọi thủ tục trước. Thanh toán sau buổi chụp phù hợp khi bạn muốn trải nghiệm trước rồi trả tiền. Giá như nhau ở cả hai cách.`,
  }),
  doc({
    key: 'thanh-toan-qr-vietqr',
    category: 'chinh-sach-thanh-toan',
    type: 'MANUAL',
    title: 'Hướng dẫn thanh toán bằng mã QR (VietQR)',
    body: `## Các bước
1. Mở mục Thanh toán trong đơn (hoặc quét mã QR studio đưa tại quầy).
2. Dùng ứng dụng ngân hàng quét mã QR. Số tiền và nội dung chuyển khoản được điền sẵn.
3. Giữ nguyên số tiền và nội dung chuyển khoản, trong đó có mã thanh toán của đơn, rồi xác nhận chuyển.
4. Hệ thống tự nhận giao dịch qua ngân hàng và cập nhật đơn, thường trong vài phút.

## Lưu ý quan trọng
- Không sửa nội dung chuyển khoản: hệ thống dựa vào mã thanh toán để khớp tiền với đơn.
- Chuyển đúng và đủ số tiền trong một lần.
- Mã QR thanh toán ngay chỉ dùng trong thời gian giữ lịch 30 phút.
- Không chuyển khoản vào tài khoản cá nhân của nhân viên; chỉ thanh toán qua mã QR của đơn hoặc tại quầy.

## Chứng từ thanh toán
Studio có thể lập chứng từ thanh toán cho đơn đã nhận đủ tiền. Đây là chứng từ nội bộ của studio, không phải hóa đơn giá trị gia tăng.`,
  }),
  doc({
    key: 'thanh-toan-sau-buoi-chup',
    category: 'chinh-sach-thanh-toan',
    type: 'MANUAL',
    title: 'Thanh toán sau buổi chụp diễn ra thế nào',
    body: `## Thời điểm
Ngay sau khi buổi chụp kết thúc (đơn ở trạng thái Đã chụp xong).

## Cách trả
- Quét mã QR do studio hoặc nhiếp ảnh gia mở trong mục Thanh toán của đơn, hoặc mã QR hiển thị tại quầy.
- Trả tiền mặt hoặc chuyển khoản tại quầy; nhân viên ghi nhận vào đơn.

## Số tiền
Toàn bộ giá đã chốt khi đặt lịch (gói cộng dịch vụ bổ sung). Không có phụ thu phát sinh trong đơn.

## Chưa thanh toán thì sao
Ảnh chưa được chuyển sang bước chọn ảnh và hậu kỳ cho tới khi đơn được thanh toán đủ. Nếu chụp ngoại cảnh và không tiện thanh toán tại chỗ, bạn quét mã QR trong mục Thanh toán của đơn khi studio mở.`,
  }),
  doc({
    key: 'thanh-toan-chua-ghi-nhan',
    category: 'chinh-sach-thanh-toan',
    type: 'MANUAL',
    title: 'Đã chuyển khoản nhưng hệ thống chưa ghi nhận',
    body: `## Chờ vài phút
Giao dịch thường được ghi nhận trong vài phút. Tải lại trang đơn trước khi làm bước tiếp theo.

## Kiểm tra giao dịch
- Nội dung chuyển khoản có đúng mã thanh toán của đơn không.
- Số tiền có đúng bằng số tiền yêu cầu không.
- Tiền có chuyển đến đúng tài khoản ghi trên mã QR không.

## Không chuyển khoản lần nữa
Chuyển thêm lần hai có thể khiến bạn trả trùng tiền. Thay vào đó:
1. Tạo yêu cầu hỗ trợ loại Thanh toán, ghi mã đơn.
2. Đính kèm hoặc mô tả thông tin giao dịch: thời gian, số tiền, ngân hàng chuyển, nội dung chuyển khoản.
Giao dịch sai mã hoặc sai số tiền được đưa vào danh sách chờ đối soát; studio kiểm tra và cập nhật đơn hoặc hoàn tiền.

## Đơn thanh toán ngay đã hết hạn giữ lịch
Nếu tiền đến sau khi đơn đã hết hạn, khoản tiền được ghi nhận là thanh toán muộn và studio hoàn lại cho bạn. Khung giờ có thể đã được người khác đặt; bạn đặt lại khung giờ còn trống.`,
  }),
  doc({
    key: 'thanh-toan-chuyen-nham',
    category: 'chinh-sach-thanh-toan',
    type: 'MANUAL',
    title: 'Xử lý giao dịch thất bại, chuyển nhầm, thừa hoặc thiếu tiền',
    simulated: 'Thời gian xử lý đối soát là cam kết giả lập.',
    body: `## Giao dịch thất bại
Nếu ngân hàng báo giao dịch không thành công, đơn không thay đổi. Với đơn thanh toán ngay, bạn thử lại khi còn trong 30 phút giữ lịch.

## Chuyển thiếu tiền
Đơn chưa được xác nhận vì chưa đủ số tiền. Tạo yêu cầu hỗ trợ loại Thanh toán; studio đối soát và hướng dẫn bạn xử lý phần còn thiếu hoặc hoàn khoản đã chuyển.

## Chuyển thừa hoặc chuyển hai lần
Hệ thống phát hiện và đưa giao dịch vào danh sách đối soát. Studio hoàn lại phần thừa về tài khoản đã chuyển sau khi xác minh.

## Quên nội dung hoặc sai mã thanh toán
Giao dịch không tự khớp được với đơn. Tạo yêu cầu hỗ trợ kèm thông tin giao dịch; studio đối soát thủ công.

## Thời gian xử lý
Studio xử lý đối soát trong 1 đến 2 ngày làm việc; khoản hoàn được chuyển trong 3 đến 5 ngày làm việc sau khi xác minh.`,
  }),
  doc({
    key: 'thanh-toan-khong-coc-khuyen-mai',
    category: 'chinh-sach-thanh-toan',
    type: 'MANUAL',
    title: 'Giá niêm yết, đặt cọc và khuyến mãi',
    body: `## Giá niêm yết
Giá trên trang gói là giá niêm yết, áp dụng như nhau ở mọi cơ sở và với cả hai cách thanh toán. Giá được chốt vào đơn lúc đặt; studio đổi giá sau đó không ảnh hưởng đơn của bạn.

## Không đặt cọc
Lumora không thu tiền cọc. Bạn trả toàn bộ một lần: ngay khi đặt (thanh toán ngay) hoặc sau buổi chụp.

## Khuyến mãi và mã giảm giá
Hệ thống hiện không có chương trình khuyến mãi, mã giảm giá hay quà tặng. Trợ lý và nhân viên không hứa ưu đãi ngoài giá niêm yết. Nếu studio có chương trình mới, thông tin sẽ được công bố chính thức trên website.

## Tổng tiền của đơn
Tổng tiền = giá gói + giá các dịch vụ bổ sung đã chọn. Bạn xem tổng tiền trước khi xác nhận đặt lịch; trợ lý cũng có thể báo giá trọn đơn.`,
  }),
  doc({
    key: 'thanh-toan-hoan-tien',
    category: 'chinh-sach-thanh-toan',
    type: 'MANUAL',
    title: 'Điều kiện và quy trình hoàn tiền',
    simulated: 'Thời gian chuyển khoản hoàn tiền là cam kết giả lập.',
    body: `## Các trường hợp được hoàn tiền
- Bạn hủy đơn đã thanh toán ngay: hoàn theo các mốc trong Chính sách hủy lịch.
- Studio hủy buổi chụp vì lý do từ phía studio: hoàn 100%.
- Tiền đến sau khi đơn đã hết hạn hoặc đã hủy: hoàn toàn bộ khoản đến muộn.
- Chuyển thừa hoặc chuyển hai lần: hoàn phần thừa.
Đơn thanh toán sau buổi chụp hủy trước giờ chụp không có khoản hoàn vì chưa trả tiền.

## Quy trình
1. Khi hủy, nhập tài khoản ngân hàng nhận hoàn (ngân hàng, số tài khoản, tên chủ tài khoản).
2. Khoản hoàn ở trạng thái Chờ hoàn tiền.
3. Studio chuyển khoản hoàn, thường trong 3 đến 5 ngày làm việc.
4. Khi ngân hàng xác nhận giao dịch hoàn, trạng thái chuyển thành Đã hoàn tiền.

## Lưu ý
Hãy kiểm tra kỹ tên chủ tài khoản và số tài khoản. Nếu nhập sai, tạo yêu cầu hỗ trợ loại Thanh toán càng sớm càng tốt để studio cập nhật trước khi chuyển.`,
  }),
  doc({
    key: 'thanh-toan-khieu-nai',
    category: 'ho-tro-khieu-nai',
    type: 'MANUAL',
    title: 'Khiếu nại liên quan đến thanh toán',
    body: `## Khi nào nên khiếu nại
Tiền đã trừ nhưng đơn chưa cập nhật sau một ngày làm việc, khoản hoàn chưa nhận sau thời gian cam kết, số tiền hoàn khác số tiền hiển thị khi hủy, hoặc bị yêu cầu thanh toán khoản không có trong đơn.

## Cách gửi
Tạo yêu cầu hỗ trợ loại Thanh toán (hoặc Khiếu nại nếu đã trao đổi mà chưa được giải quyết), ghi mã đơn, mô tả sự việc và thông tin giao dịch. Mỗi yêu cầu có lịch sử trao đổi để bạn theo dõi.

## Studio xử lý
Studio đối chiếu giao dịch ngân hàng, lịch sử thanh toán và hoàn tiền của đơn, phản hồi trong yêu cầu hỗ trợ và cập nhật trạng thái đến khi giải quyết xong.

## Nguyên tắc
Lumora chỉ thu tiền qua mã QR của đơn hoặc tại quầy, và mọi khoản thu đều nằm trong đơn. Nếu ai đó yêu cầu chuyển khoản theo cách khác, hãy báo ngay cho studio.`,
  }),
];
