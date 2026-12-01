import { doc } from './handbook-types.js';

/** F. Hậu kỳ và bàn giao sản phẩm. */
export const deliveryDocs = [
  doc({
    key: 'hau-ky-chon-anh',
    category: 'chinh-sua-ban-giao',
    type: 'MANUAL',
    title: 'Quy trình lựa chọn ảnh để hậu kỳ',
    body: `## Khi nào được chọn ảnh
Sau buổi chụp, nhiếp ảnh gia tải ảnh xem trước (preview) lên album của đơn. Khi ảnh sẵn sàng, bạn nhận thông báo trong tài khoản và qua email; đơn chuyển sang trạng thái Chọn ảnh.
Với đơn thanh toán sau buổi chụp, studio chỉ chuyển sang bước chọn ảnh và hậu kỳ khi đơn đã được thanh toán đủ.

## Cách chọn
1. Vào Album (hoặc Đơn của tôi → Ảnh & trao đổi).
2. Đánh dấu những ảnh muốn hậu kỳ. Số ảnh chọn tối đa bằng số ảnh chỉnh sửa của gói đã chốt vào đơn. Nếu bạn đã đặt thêm Retouch thêm 5 ảnh, ghi các ảnh muốn retouch thêm vào phần ghi chú hoặc nhắn studio.
3. Ghi chú mong muốn chung (ví dụ làm sáng da, giữ tàn nhang, xóa vết bầm) và gửi lựa chọn.
Studio có thể chọn giúp nếu bạn nhờ qua tin nhắn.

## Mẹo chọn ảnh
- Ưu tiên ảnh có biểu cảm tự nhiên và mắt mở rõ; lỗi nhỏ về da, tóc sẽ được xử lý ở hậu kỳ.
- Với ảnh gia đình, chọn đủ ảnh tổng thể và ảnh từng nhóm.
- Ảnh đã gửi chọn sẽ không bị xóa khỏi album.`,
  }),
  doc({
    key: 'hau-ky-thoi-gian',
    category: 'chinh-sua-ban-giao',
    type: 'MANUAL',
    title: 'Thời gian chỉnh sửa và bàn giao ảnh',
    body: `## Hạn bàn giao
Hạn bàn giao ảnh thành phẩm bằng ngày chụp cộng số ngày bàn giao của gói (ghi trên trang gói, mục "Thời gian bàn giao"). Số ngày này được chốt vào đơn lúc đặt lịch. Nhiếp ảnh gia được nhắc khi sắp đến hạn và khi quá hạn.

## Các yếu tố ảnh hưởng
- Bạn gửi lựa chọn ảnh càng sớm, ảnh thành phẩm về càng sớm.
- Đơn thanh toán sau buổi chụp cần thanh toán đủ trước khi vào hậu kỳ.
- Mùa cao điểm (cưới, kỷ yếu, Tết) vẫn áp dụng đúng hạn của gói.

## Khi ảnh sẵn sàng
Bạn nhận thông báo trong tài khoản và email; đơn chuyển sang Đã bàn giao. Xem, tải từng ảnh, yêu cầu chỉnh sửa hoặc duyệt hoàn tất ngay trong album.

## Cần ảnh sớm hơn
Chọn dịch vụ bổ sung Giao ảnh nhanh khi đặt lịch (với gói có dịch vụ này); xem tài liệu về nhận ảnh gấp.`,
  }),
  doc({
    key: 'hau-ky-pham-vi-retouch',
    category: 'chinh-sua-ban-giao',
    type: 'MANUAL',
    title: 'Phạm vi chỉnh sửa và retouch',
    simulated: 'Phạm vi retouch cụ thể là tiêu chuẩn giả lập.',
    body: `## Ảnh bàn giao
Tất cả ảnh bàn giao được cân màu, ánh sáng, cắt cúp và làm thẳng; đây là chỉnh sửa cơ bản.

## Ảnh chỉnh sửa (retouch kỹ)
Những ảnh bạn chọn được hậu kỳ chi tiết:
- Làm sạch da: mụn, vết thâm, quầng mắt; vẫn giữ kết cấu da tự nhiên.
- Chỉnh tóc rối, nếp nhăn trang phục, vật thể gây rối ở nền.
- Tinh chỉnh ánh sáng khuôn mặt, màu môi, lòng trắng mắt.
- Làm gọn nhẹ đường nét ở mức tự nhiên khi bạn yêu cầu.

## Không thực hiện
- Thay đổi gương mặt, vóc dáng đến mức khác người thật.
- Ghép thêm người không có mặt trong buổi chụp, thay toàn bộ bối cảnh.
- Chỉnh ảnh giấy tờ trái quy định của cơ quan nhận hồ sơ.

## Ghi chú mong muốn
Hãy ghi rõ mong muốn khi gửi lựa chọn ảnh (giữ nốt ruồi, tàn nhang, màu ảnh ấm hay lạnh) để ảnh đúng ý ngay lần đầu.`,
  }),
  doc({
    key: 'hau-ky-yeu-cau-chinh-sua',
    category: 'chinh-sua-ban-giao',
    type: 'MANUAL',
    title: 'Yêu cầu chỉnh sửa lại ảnh đã bàn giao',
    simulated:
      'Khuyến nghị số lượt sửa và thời gian xử lý là quy ước vận hành giả lập; hệ thống không giới hạn số lượt.',
    body: `## Cách yêu cầu
1. Mở album của đơn đã bàn giao.
2. Chọn ảnh cần sửa và ghi rõ điểm muốn chỉnh (vùng ảnh, mức độ).
3. Gửi yêu cầu. Đơn quay lại trạng thái Đang hậu kỳ; nhiếp ảnh gia sửa và bàn giao lại.
Ảnh sửa lại chỉ hiển thị khi được bàn giao lại; bạn sẽ nhận thông báo.

## Phạm vi
Yêu cầu sửa áp dụng cho ảnh đã bàn giao, trong phạm vi retouch của studio. Studio khuyến khích gom toàn bộ góp ý của một ảnh trong một lần gửi; thông thường hai lượt là đủ để hoàn thiện. Yêu cầu ngoài phạm vi retouch (ghép người, đổi bối cảnh) sẽ được nhiếp ảnh gia trao đổi lại.

## Thời gian
Ảnh sửa lại thường được bàn giao trong 2 đến 3 ngày làm việc tùy số lượng.

## Duyệt hoàn tất
Khi đã hài lòng và không còn yêu cầu sửa đang mở, bấm Duyệt để hoàn tất đơn.`,
  }),
  doc({
    key: 'hau-ky-ban-giao-tai-anh',
    category: 'chinh-sua-ban-giao',
    type: 'MANUAL',
    title: 'Nhận và tải ảnh thành phẩm',
    body: `## Ảnh được bàn giao ở đâu
Ảnh thành phẩm nằm trong Album của tài khoản đặt lịch. Chỉ chủ đơn xem và tải được; nhân viên chỉ thấy ảnh của buổi chụp mình phụ trách.

## Tải ảnh
- Bấm tải từng ảnh thành phẩm. Liên kết tải có hiệu lực trong 15 phút vì lý do bảo mật; nếu hết hạn, chỉ cần bấm tải lại.
- Ảnh được tải ở chất lượng đầy đủ, dùng được để in.
- Ảnh vừa sửa trong vòng chỉnh sửa chỉ tải được khi đã bàn giao lại.

## Chia sẻ
Bạn tự tải và chia sẻ ảnh cho người thân. Lumora không gửi ảnh qua mạng xã hội hay ứng dụng nhắn tin cá nhân.

## Khách đặt tại quầy chưa có tài khoản
Đơn không có album trực tuyến; liên hệ studio để được hướng dẫn nhận ảnh.`,
  }),
  doc({
    key: 'hau-ky-anh-goc',
    category: 'chinh-sua-ban-giao',
    type: 'MANUAL',
    title: 'Chính sách nhận ảnh gốc',
    simulated: 'Chính sách không giao file RAW là chính sách giả lập.',
    body: `## Ảnh bạn nhận được
- Toàn bộ ảnh bàn giao theo số lượng của gói, đã chỉnh màu và ánh sáng cơ bản, định dạng JPEG chất lượng cao.
- Các ảnh bạn chọn được retouch kỹ.

## File RAW và toàn bộ ảnh chưa chọn lọc
Lumora không bàn giao file RAW và không bàn giao toàn bộ ảnh chưa chọn lọc. Ảnh chưa qua xử lý chưa phản ánh chất lượng hoàn chỉnh của studio. Số ảnh bàn giao của mỗi gói đã được tính để bạn có đủ lựa chọn.

## Muốn nhiều ảnh hơn
- Chọn gói có số ảnh bàn giao lớn hơn.
- Chọn thêm dịch vụ bổ sung Retouch thêm 5 ảnh khi đặt lịch để có thêm ảnh hậu kỳ kỹ.`,
  }),
  doc({
    key: 'hau-ky-in-anh-album',
    category: 'chinh-sua-ban-giao',
    type: 'MANUAL',
    title: 'In ảnh, album và sản phẩm bổ sung',
    simulated: 'Cách nhận sản phẩm in là quy ước vận hành giả lập.',
    body: `## Sản phẩm in
Tùy gói, khi đặt lịch bạn có thể chọn dịch vụ in như In ảnh 20×30, Album mini, In album mini hoặc Bộ ảnh in chọn lọc. Danh sách và giá theo từng gói hiển thị trên trang gói và trang đặt lịch.

## Quy trình
1. Sau khi bạn duyệt ảnh thành phẩm, studio chọn ảnh in theo lựa chọn của bạn (nhắn trong đơn nếu muốn chỉ định).
2. Studio in, kiểm tra màu và đóng gói.
3. Studio nhắn khi sản phẩm sẵn sàng; bạn nhận tại cơ sở đã chụp.

## Lưu ý
- Sản phẩm in chỉ đặt kèm khi đặt lịch; sau khi đặt, hãy nhắn studio để được tư vấn.
- Bạn luôn có thể tự in từ file ảnh thành phẩm tải về.`,
  }),
  doc({
    key: 'hau-ky-luu-tru',
    category: 'chinh-sua-ban-giao',
    type: 'MANUAL',
    title: 'Thời gian lưu trữ ảnh',
    simulated: 'Thời hạn lưu trữ 12 tháng là chính sách giả lập.',
    body: `## Lưu trữ trên tài khoản
Ảnh thành phẩm được lưu trong tài khoản Lumora ít nhất 12 tháng kể từ ngày bàn giao. Ảnh được lưu riêng tư, chỉ chủ đơn xem được.

## Khuyến nghị
Hãy tải toàn bộ ảnh về và sao lưu ở ít nhất hai nơi (máy tính và dịch vụ lưu trữ đám mây) ngay sau khi nhận ảnh.

## Sau thời hạn lưu trữ
Nếu cần lấy lại ảnh cũ sau thời hạn, hãy tạo yêu cầu hỗ trợ; studio sẽ kiểm tra và báo khả năng khôi phục. Studio không cam kết còn lưu ảnh sau thời hạn.`,
  }),
  doc({
    key: 'hau-ky-khong-hai-long',
    category: 'ho-tro-khieu-nai',
    type: 'MANUAL',
    title: 'Khi không hài lòng với ảnh',
    simulated:
      'Cam kết chụp bổ sung khi lỗi từ studio là chính sách giả lập, xử lý thủ công.',
    body: `## Bước 1: Yêu cầu chỉnh sửa
Phần lớn góp ý về màu, da, ánh sáng, chi tiết được giải quyết bằng yêu cầu chỉnh sửa trên từng ảnh trong album.

## Bước 2: Trao đổi với studio
Nếu sau khi chỉnh sửa vẫn chưa hài lòng, nhắn trong đơn hoặc tạo yêu cầu hỗ trợ loại Khiếu nại, mô tả cụ thể và đính kèm ví dụ.

## Studio xử lý thế nào
- Lỗi kỹ thuật từ phía studio (ảnh mờ, sai nét, thiếu số lượng ảnh bàn giao, sai màu nghiêm trọng): studio khắc phục, kể cả hẹn chụp bổ sung không thu phí.
- Khác biệt về gu thẩm mỹ: studio hỗ trợ chỉnh sửa thêm trong phạm vi retouch và tư vấn phương án.
- Mỗi trường hợp được ghi nhận, phản hồi và giải quyết qua yêu cầu hỗ trợ để bạn theo dõi.

## Lưu ý
Hãy góp ý ngay trong buổi chụp nếu chưa ưng tư thế hay trang phục; điều chỉnh tại chỗ luôn hiệu quả hơn sửa sau.`,
  }),
  doc({
    key: 'hau-ky-giao-anh-nhanh',
    category: 'chinh-sua-ban-giao',
    type: 'MANUAL',
    title: 'Nhận ảnh gấp và dịch vụ giao ảnh nhanh',
    simulated:
      'Việc không cam kết trả ảnh trong ngày là quy ước vận hành giả lập.',
    body: `## Dịch vụ Giao ảnh nhanh
Với các gói có dịch vụ bổ sung Giao ảnh nhanh, bạn chọn khi đặt lịch. Ảnh của bạn được ưu tiên hậu kỳ để bàn giao sớm hơn thời gian bàn giao thông thường của gói; studio thống nhất ngày nhận cụ thể với bạn trong tin nhắn của đơn.

## Nhận ảnh trong ngày
Lumora không cam kết trả ảnh thành phẩm trong ngày chụp vì cần thời gian chọn ảnh và hậu kỳ. Nếu bạn cần ảnh gấp cho hồ sơ, sự kiện, hãy:
- Báo ngay khi đặt lịch ở ô Yêu cầu riêng.
- Chọn ảnh nhanh khi ảnh xem trước được tải lên.
- Hỏi studio trước khi đặt để biết khả năng đáp ứng.

## Đơn thanh toán sau buổi chụp
Thanh toán ngay sau buổi chụp để không làm chậm bước chọn ảnh và hậu kỳ.`,
  }),
  doc({
    key: 'hau-ky-duyet-danh-gia',
    category: 'chinh-sua-ban-giao',
    type: 'MANUAL',
    title: 'Duyệt hoàn tất đơn và đánh giá dịch vụ',
    body: `## Duyệt hoàn tất
Khi đã nhận đủ ảnh và không còn yêu cầu chỉnh sửa đang mở, bấm Duyệt trong album. Đơn chuyển sang Hoàn tất. Studio cũng có thể hoàn tất đơn nếu bạn đã nhận ảnh nhưng chưa bấm duyệt.

## Đánh giá
Sau khi đơn hoàn tất, bạn có thể để lại một đánh giá cho buổi chụp. Đánh giá được studio kiểm duyệt trước khi hiển thị công khai trên website; studio có thể phản hồi nhưng không sửa nội dung của bạn. Trên website chỉ hiện tên gọi của bạn, không hiện email hay số điện thoại.

## Sau khi hoàn tất
Bạn vẫn xem và tải ảnh trong thời gian lưu trữ. Nếu phát hiện vấn đề, tạo yêu cầu hỗ trợ loại Ảnh & bàn giao.`,
  }),
];
