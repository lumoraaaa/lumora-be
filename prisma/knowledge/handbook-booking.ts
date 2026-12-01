import { doc } from './handbook-types.js';

/** C. Quy trình đặt lịch; D. Đổi, hủy và tình huống trong ngày chụp. */
export const bookingDocs = [
  doc({
    key: 'dat-lich-huong-dan-online',
    category: 'chinh-sach-dat-lich',
    type: 'MANUAL',
    title: 'Hướng dẫn đặt lịch chụp trực tuyến',
    body: `## Các bước đặt lịch
1. Vào mục Dịch vụ, mở trang gói muốn chụp và bấm Đặt lịch.
2. Đăng nhập hoặc tạo tài khoản Lumora (bắt buộc để đặt trực tuyến).
3. Chọn ngày, sau đó chọn một khung giờ còn trống.
4. Chọn dịch vụ bổ sung nếu cần.
5. Ghi Địa điểm chụp: tên cơ sở Lumora hoặc địa chỉ ngoại cảnh, tại nhà, tại sự kiện.
6. Ghi Yêu cầu riêng (không bắt buộc): số người, ý tưởng, trang phục, lưu ý về trẻ nhỏ hay người cao tuổi.
7. Chọn cách thanh toán: thanh toán ngay bằng mã QR hoặc thanh toán sau buổi chụp.
8. Kiểm tra tổng tiền và xác nhận đặt lịch.

## Sau khi bấm xác nhận
- Thanh toán sau buổi chụp: lịch được xác nhận ngay.
- Thanh toán ngay: khung giờ được giữ 30 phút để bạn quét mã QR; thanh toán xong thì lịch được xác nhận.
Đơn xuất hiện trong Đơn của tôi cùng giá đã chốt, chính sách áp dụng và lịch sử trạng thái.

## Trợ lý có đặt hộ được không
Không. Trợ lý giúp bạn chọn gói và xem khung giờ trống; bạn bấm Đặt lịch trên thẻ lịch trống để tự hoàn tất ở trang đặt lịch. Khung giờ chỉ được giữ khi bạn xác nhận trên trang đặt lịch.`,
  }),
  doc({
    key: 'dat-lich-xac-nhan',
    category: 'chinh-sach-dat-lich',
    type: 'MANUAL',
    title: 'Quy trình xác nhận lịch hẹn',
    body: `## Khi nào lịch được xác nhận
- Chọn thanh toán sau buổi chụp: đơn chuyển sang Đã xác nhận ngay khi đặt, khung giờ được giữ cho bạn.
- Chọn thanh toán ngay: đơn ở trạng thái Chờ thanh toán. Khi hệ thống nhận đúng số tiền với đúng mã thanh toán, đơn tự chuyển sang Đã xác nhận. Quá 30 phút chưa nhận được tiền, đơn chuyển sang Hết hạn thanh toán và khung giờ được nhả cho khách khác.

## Xem lịch hẹn ở đâu
Mục Đơn của tôi hiển thị ngày giờ, gói, dịch vụ bổ sung, tổng tiền, cách thanh toán, địa điểm và trạng thái. Bạn có thể nhắn studio ngay trong đơn.

## Studio liên hệ trước buổi chụp
Trước buổi chụp, studio hoặc nhiếp ảnh gia có thể nhắn trong mục Tin nhắn của đơn để thống nhất concept, trang phục và địa điểm. Hãy bật thông báo email để không bỏ lỡ.

## Không thấy đơn sau khi đặt
Kiểm tra đã đăng nhập đúng tài khoản. Nếu đã chuyển khoản mà đơn hết hạn, xem tài liệu xử lý chuyển khoản chưa được ghi nhận.`,
  }),
  doc({
    key: 'dat-lich-khung-gio-dat-truoc',
    category: 'chinh-sach-dat-lich',
    type: 'MANUAL',
    title: 'Khung giờ và quy định đặt lịch trước',
    simulated:
      'Khuyến nghị đặt trước bao lâu là lời khuyên vận hành, hệ thống không bắt buộc.',
    body: `## Khung giờ được hiển thị
- Giờ bắt đầu cách nhau 30 phút (ví dụ 9:00, 9:30, 10:00).
- Chỉ hiện khung giờ trong tương lai, nằm trong giờ mở cửa và để buổi chụp kết thúc trước giờ đóng cửa.
- Chỉ hiện khi còn nhiếp ảnh gia nhận lịch, có tính thời gian chuẩn bị giữa hai buổi chụp và số buổi tối đa mỗi ngày của nhiếp ảnh gia.
- Lượt giữ chỗ của người khác đang chờ thanh toán cũng làm khung giờ tạm thời không hiện.

## Nên đặt trước bao lâu
Hệ thống cho đặt bất kỳ khung giờ nào còn trống. Kinh nghiệm của studio:
- Ảnh thẻ, profile: vài ngày trước là đủ.
- Gia đình, chân dung cuối tuần: nên đặt trước một đến hai tuần.
- Cưới, kỷ yếu, sự kiện, chiến dịch hình ảnh: nên đặt trước vài tuần, nhất là mùa cưới, mùa tốt nghiệp và dịp lễ.

## Xem lịch trống nhanh
Hỏi trợ lý "gói … còn lịch ngày … không" để xem khung giờ trống thực tế của ngày đó.`,
  }),
  doc({
    key: 'dat-lich-het-lich-trung-lich',
    category: 'chinh-sach-dat-lich',
    type: 'MANUAL',
    title: 'Xử lý khi hết lịch hoặc trùng lịch',
    body: `## Ngày mong muốn đã kín
- Thử các khung giờ khác trong ngày hoặc ngày lân cận; trợ lý có thể xem nhanh nhiều ngày.
- Lượt giữ chỗ chờ thanh toán của người khác sẽ tự nhả sau 30 phút nếu họ không thanh toán, nên khung giờ có thể xuất hiện lại.
- Lumora chưa có danh sách chờ. Với ngày đặc biệt, hãy liên hệ studio để được tư vấn khung giờ gần nhất.

## Khung giờ vừa bị người khác đặt
Nếu lúc bạn xác nhận, khung giờ vừa có người đặt trước, hệ thống báo khung giờ không còn trống và không tạo đơn. Hãy tải lại lịch trống và chọn khung giờ khác. Bạn không bị trừ tiền trong trường hợp này.

## Không đặt trùng
Hệ thống không cho hai buổi chụp chồng lên nhau ở cùng một nhiếp ảnh gia. Mỗi lần bấm xác nhận chỉ tạo một đơn, kể cả khi mạng chập chờn và bạn bấm lại.`,
  }),
  doc({
    key: 'dat-lich-tiep-nhan-tai-studio',
    category: 'quy-trinh-chup',
    type: 'MANUAL',
    title: 'Quy trình tiếp nhận khách hàng tại studio',
    simulated: 'Quy trình check-in là quy trình vận hành giả lập.',
    body: `## Trước giờ hẹn
- Nên đến trước giờ hẹn 10 đến 15 phút để gửi đồ, thay trang phục đầu tiên và làm quen không gian. Nếu đặt dịch vụ trang điểm, hãy đến sớm hơn theo hướng dẫn của studio trong tin nhắn.
- Thời lượng chụp tính từ giờ bắt đầu đã đặt.

## Khi đến studio
1. Báo tên và mã đơn hoặc số điện thoại đặt lịch tại quầy.
2. Nhân viên xác nhận gói, dịch vụ bổ sung, cách thanh toán và số người.
3. Gửi đồ cá nhân tại khu để đồ; đồ giá trị nên tự giữ.
4. Nhiếp ảnh gia phụ trách trao đổi nhanh về concept, trang phục và thứ tự chụp.

## Đặt lịch trực tiếp tại quầy
Nhân viên có thể tạo đơn tại quầy nếu khung giờ còn trống, với giá niêm yết như khi đặt trực tuyến. Bạn chọn thanh toán ngay bằng QR tại quầy hoặc thanh toán sau buổi chụp.`,
  }),
  doc({
    key: 'doi-lich-quy-trinh',
    category: 'chinh-sach-doi-huy',
    type: 'MANUAL',
    title: 'Quy trình đổi lịch hẹn',
    body: `## Cách gửi yêu cầu đổi lịch
1. Vào Đơn của tôi, mở đơn cần đổi.
2. Chọn Đổi lịch, chọn thời gian mới (mốc 30 phút) và ghi lý do.
3. Gửi yêu cầu. Đơn chuyển sang trạng thái Đang yêu cầu đổi lịch.

## Điều kiện
- Đơn phải ở trạng thái Đã xác nhận. Đơn chọn thanh toán ngay phải thanh toán xong mới đổi lịch được.
- Cả giờ chụp hiện tại và giờ mới đều phải còn cách thời điểm gửi yêu cầu nhiều hơn thời hạn đổi lịch của studio (ghi trong Chính sách đổi lịch). Thời hạn được chốt vào đơn lúc đặt.
- Thời gian mới phải khác lịch hiện tại.

## Trong lúc chờ duyệt
Lịch cũ vẫn được giữ nguyên cho bạn. Studio kiểm tra lại giờ mở cửa và lịch nhiếp ảnh gia:
- Duyệt: đơn chuyển sang giờ mới, giữ nguyên gói, giá và cách thanh toán.
- Từ chối hoặc giờ mới đã kín: đơn giữ lịch cũ; studio ghi lý do để bạn chọn thời gian khác.

## Phí đổi lịch
Đổi lịch không phát sinh phí. Nếu đã quá thời hạn đổi lịch, hãy nhắn studio để được hỗ trợ trong trường hợp đặc biệt.`,
  }),
  doc({
    key: 'huy-lich-quy-trinh',
    category: 'chinh-sach-doi-huy',
    type: 'MANUAL',
    title: 'Quy trình hủy lịch hẹn và nhận hoàn tiền',
    simulated: 'Thời gian chuyển khoản hoàn tiền là cam kết giả lập.',
    body: `## Cách hủy lịch
1. Vào Đơn của tôi, mở đơn cần hủy và chọn Hủy lịch.
2. Hệ thống hiện trước số tiền được hoàn và phí hủy (nếu có) tại thời điểm đó.
3. Nhập lý do hủy. Nếu có tiền hoàn, nhập tài khoản ngân hàng nhận hoàn (ngân hàng, số tài khoản, tên chủ tài khoản).
4. Xác nhận hủy. Khung giờ được nhả ngay.

## Được hủy khi nào
Bạn tự hủy được trước giờ chụp khi đơn đang Chờ thanh toán, Đã xác nhận, hoặc Đang yêu cầu đổi lịch. Sau giờ chụp, buổi chụp đã diễn ra hoặc đã bắt đầu thì không hủy trên hệ thống được; hãy liên hệ studio.

## Số tiền hoàn
- Đơn thanh toán sau buổi chụp: chưa trả tiền nên không có khoản hoàn; hủy trước giờ chụp không mất phí.
- Đơn đã thanh toán ngay: hoàn theo các mốc trong Chính sách hủy lịch, tính theo số giờ còn lại trước giờ chụp. Mốc hoàn được chốt vào đơn lúc đặt.
- Studio chủ động hủy: hoàn 100%.

## Nhận tiền hoàn
Khoản hoàn ở trạng thái Chờ hoàn tiền cho tới khi studio chuyển khoản, thường trong 3 đến 5 ngày làm việc; khi giao dịch hoàn được đối soát, trạng thái chuyển thành Đã hoàn tiền. Hãy kiểm tra kỹ số tài khoản trước khi xác nhận.`,
  }),
  doc({
    key: 'tinh-huong-den-muon',
    category: 'chinh-sach-doi-huy',
    type: 'MANUAL',
    title: 'Khách đến muộn',
    simulated:
      'Toàn bộ quy định đến muộn là chính sách vận hành giả lập; hệ thống không tự áp dụng.',
    body: `## Nguyên tắc
Buổi chụp kết thúc đúng giờ đã đặt vì sau đó nhiếp ảnh gia và không gian có thể đã có lịch khác. Đến muộn bao nhiêu thì thời gian chụp thực tế giảm bấy nhiêu; giá và số ảnh bàn giao của gói giữ nguyên.

## Muộn dưới 15 phút
Buổi chụp diễn ra bình thường; nhiếp ảnh gia ưu tiên các cụm ảnh quan trọng nhất.

## Muộn khoảng 30 phút
- Báo ngay cho studio qua hotline hoặc tin nhắn trong đơn.
- Nếu nhiếp ảnh gia không có lịch ngay sau đó, studio có thể linh động kéo dài phần thời gian bị trễ.
- Nếu không kéo dài được, bạn chụp trong thời gian còn lại; studio ưu tiên số ảnh chỉnh sửa của gói.
- Với gói ngắn (ảnh thẻ, CV, profile), muộn 30 phút có thể hết giờ chụp; studio sẽ đề xuất chụp bù vào khung giờ trống gần nhất trong ngày hoặc hẹn ngày khác.

## Muộn trên một nửa thời lượng gói hoặc không thể đến
Hãy liên hệ studio trước giờ chụp. Nếu còn trước thời hạn đổi lịch, tự gửi yêu cầu đổi lịch trong Đơn của tôi.`,
  }),
  doc({
    key: 'tinh-huong-khong-den',
    category: 'chinh-sach-doi-huy',
    type: 'MANUAL',
    title: 'Khách không đến buổi chụp',
    simulated:
      'Xử lý khách không đến là chính sách vận hành giả lập; hệ thống không có trạng thái riêng.',
    body: `## Studio xử lý thế nào
Sau giờ hẹn 30 phút, nếu không liên lạc được với khách qua số điện thoại và tin nhắn trong đơn, studio coi như khách không đến và hủy buổi chụp.

## Tiền đã trả
- Đơn thanh toán sau buổi chụp: không phát sinh khoản thu.
- Đơn đã thanh toán ngay: xử lý như hủy sát giờ chụp, áp dụng mốc hoàn thấp nhất trong Chính sách hủy lịch đã chốt vào đơn.

## Nếu bạn gặp sự cố bất khả kháng
Hãy liên hệ studio càng sớm càng tốt và tạo yêu cầu hỗ trợ kèm lý do. Studio xem xét từng trường hợp như tai nạn, ốm đột xuất có xác nhận.

## Đặt lại
Bạn có thể đặt lịch mới bất cứ lúc nào với khung giờ còn trống.`,
  }),
  doc({
    key: 'tinh-huong-thoi-tiet-su-co',
    category: 'chinh-sach-doi-huy',
    type: 'MANUAL',
    title: 'Đổi lịch do thời tiết hoặc sự cố',
    simulated:
      'Miễn thời hạn đổi lịch khi thời tiết xấu hoặc sự cố là chính sách giả lập, studio xử lý thủ công.',
    body: `## Buổi chụp ngoài trời gặp mưa
- Trước ngày chụp, nếu dự báo mưa lớn, bạn có thể tự gửi yêu cầu đổi lịch khi còn trước thời hạn đổi lịch.
- Sát giờ chụp (đã quá thời hạn tự đổi lịch), nhiếp ảnh gia và bạn thống nhất: chờ tạnh trong thời lượng gói, chuyển vào studio nếu gói phù hợp, hoặc dời lịch. Trường hợp dời lịch do thời tiết, studio hỗ trợ đổi lịch thủ công và không tính phí, không áp dụng thời hạn đổi lịch.
- Buổi chụp trong studio diễn ra bình thường khi mưa.

## Sự cố từ phía studio
Nếu nhiếp ảnh gia ốm hoặc có sự cố thiết bị, mất điện, studio sẽ:
1. Ưu tiên đổi nhiếp ảnh gia khác cùng khung giờ (giữ nguyên giá).
2. Nếu không được, liên hệ bạn để dời lịch theo thời gian bạn chọn.
3. Nếu bạn không muốn dời, studio hủy đơn và hoàn 100% số tiền đã thanh toán.

## Sự cố từ phía khách
Ốm, tai nạn, việc đột xuất: gửi yêu cầu đổi lịch nếu còn trong thời hạn; nếu đã quá hạn, liên hệ studio để được xem xét.`,
  }),
];
