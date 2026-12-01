import { doc } from './handbook-types.js';

/** A. Giới thiệu và thông tin studio. */
export const studioDocs = [
  doc({
    key: 'studio-phong-cach',
    category: 'thong-tin-studio',
    type: 'MANUAL',
    title: 'Thương hiệu và phong cách nhiếp ảnh của Lumora',
    body: `## Lumora là ai
Lumora là studio chụp ảnh tại TP. Hồ Chí Minh, nhận chụp chân dung và profile, ảnh thẻ và CV, gia đình, mẹ bầu và newborn, ảnh cưới, kỷ yếu, sự kiện, ảnh sản phẩm và lookbook. Toàn bộ quá trình từ chọn gói, đặt lịch, thanh toán đến chọn ảnh và nhận ảnh đều thực hiện trực tuyến trong tài khoản Lumora.

## Phong cách hình ảnh
- Ánh sáng mềm, ưu tiên ánh sáng tự nhiên hoặc đèn studio tạo cảm giác tự nhiên.
- Màu ảnh trong, ấm, giữ đúng màu da; không lạm dụng filter.
- Ưu tiên biểu cảm thật: nhiếp ảnh gia hướng dẫn tạo dáng nhẹ nhàng thay vì bắt tạo dáng cứng.
- Hậu kỳ tinh tế: làm sạch da, cân màu, chỉnh ánh sáng; không thay đổi gương mặt hay vóc dáng đến mức khác người thật.

## Lumora phù hợp với ai
Những người muốn bộ ảnh tự nhiên, có cảm xúc và dùng được lâu dài: ảnh gia đình để lưu giữ, ảnh profile cho công việc, ảnh cưới và kỷ yếu nhẹ nhàng, ảnh sản phẩm sạch và rõ chi tiết. Nếu bạn cần phong cách rất kịch tính hoặc kỹ xảo nặng, hãy trao đổi trước với studio để được tư vấn có phù hợp hay không.`,
  }),
  doc({
    key: 'studio-co-so-chi-nhanh',
    category: 'thong-tin-studio',
    type: 'MANUAL',
    title: 'Cơ sở, chi nhánh và địa điểm chụp',
    simulated:
      'Cách dùng chi nhánh: hệ thống chưa có trường chọn chi nhánh, khách ghi tên cơ sở ở ô Địa điểm chụp.',
    body: `## Các cơ sở của Lumora
Lumora có một cơ sở chính và các chi nhánh trong TP. Hồ Chí Minh. Địa chỉ từng cơ sở được ghi trong mục Thông tin studio và ở chân trang website. Các cơ sở có cùng quy trình, cùng chất lượng hậu kỳ và cùng bảng giá.

## Chọn nơi chụp khi đặt lịch
Trang đặt lịch có ô "Địa điểm chụp". Bạn ghi:
- Tên cơ sở muốn chụp, ví dụ "Lumora Thảo Điền", nếu chụp trong studio.
- Hoặc địa chỉ cụ thể nếu chụp ngoại cảnh, tại nhà, tại văn phòng hay tại địa điểm tổ chức sự kiện.
Hệ thống chưa có nút chọn chi nhánh riêng, vì vậy hãy ghi rõ ở ô này. Studio sẽ sắp xếp nhiếp ảnh gia đến đúng nơi bạn ghi và nhắn lại trong mục Tin nhắn của đơn nếu cần trao đổi thêm.

## Chụp ngoài studio
- Địa điểm nên nằm trong khu vực phục vụ của Lumora (xem Thông tin studio).
- Vé vào cửa, phí địa điểm hay phí gửi xe tại nơi chụp (nếu có) do khách chi trả trực tiếp cho địa điểm, không thu qua đơn đặt lịch.
- Với địa điểm ngoài khu vực phục vụ, hãy hỏi studio trước khi đặt.`,
  }),
  doc({
    key: 'studio-khong-gian-thiet-bi',
    category: 'thong-tin-studio',
    type: 'MANUAL',
    title: 'Không gian, cơ sở vật chất và thiết bị tại studio',
    simulated: 'Mô tả không gian và thiết bị là giả lập cho demo.',
    body: `## Không gian chụp
- Phòng chụp chính với phông nền trơn nhiều màu trung tính (trắng, kem, xám, nâu đất), phù hợp chân dung, ảnh thẻ, profile và gia đình.
- Góc ánh sáng tự nhiên cạnh cửa sổ lớn cho ảnh chân dung mềm, mẹ bầu và cặp đôi.
- Góc newborn được sưởi ấm, có nệm tạo dáng và vải lót vệ sinh sau mỗi buổi.
- Bàn chụp sản phẩm với hộp sáng và nền đổi màu.

## Tiện ích
- Phòng thay đồ có gương lớn, móc treo và khu để đồ cá nhân.
- Khu trang điểm với đèn bàn trang điểm, dùng cho khách tự trang điểm hoặc khi đặt dịch vụ trang điểm.
- Khu chờ cho người đi cùng, nước uống miễn phí.

## Thiết bị
Lumora dùng máy ảnh full-frame, ống kính chân dung khẩu lớn và hệ đèn studio có softbox. Nhiếp ảnh gia mang theo đèn và phụ kiện cần thiết khi chụp ngoại cảnh hoặc sự kiện. Thiết bị được kiểm tra trước mỗi buổi chụp.

## Đạo cụ
Studio có sẵn một số đạo cụ cơ bản như ghế, ghế đẩu, khung, hoa khô, chăn và phụ kiện newborn; khách được sử dụng miễn phí trong buổi chụp. Trang phục, đạo cụ riêng theo ý tưởng của bạn thì bạn tự chuẩn bị.`,
  }),
  doc({
    key: 'studio-doi-ngu',
    category: 'thong-tin-studio',
    type: 'MANUAL',
    title: 'Đội ngũ nhiếp ảnh gia và cách phân công',
    body: `## Đội ngũ
Lumora có các nhiếp ảnh gia theo từng thế mạnh: chân dung và profile, gia đình và trẻ em, cưới và sự kiện, sản phẩm. Hồ sơ và bộ ảnh tiêu biểu của studio được giới thiệu ở trang Thư viện.

## Studio phân công nhiếp ảnh gia
- Khi bạn đặt lịch, hệ thống chỉ hiện những khung giờ còn nhiếp ảnh gia nhận lịch. Studio phân công người phụ trách phù hợp với gói và lịch làm việc.
- Khách không chọn được một nhiếp ảnh gia cụ thể khi đặt. Nếu bạn mong muốn được chụp bởi người đã từng chụp cho mình, hãy ghi vào ô "Yêu cầu riêng"; studio sẽ cố gắng sắp xếp nhưng không thể cam kết.
- Trong trường hợp cần thiết (ốm đau, sự cố), studio có thể đổi nhiếp ảnh gia phụ trách trước buổi chụp. Giờ chụp, gói và giá của bạn giữ nguyên.

## Ai làm việc với bạn
Nhiếp ảnh gia phụ trách sẽ chụp, tải ảnh xem trước, hậu kỳ và bàn giao ảnh. Bạn trao đổi với nhiếp ảnh gia và studio trong mục Tin nhắn của đơn.`,
  }),
  doc({
    key: 'studio-lien-he-ho-tro',
    category: 'ho-tro-khieu-nai',
    type: 'MANUAL',
    title: 'Các kênh liên hệ và hỗ trợ khách hàng',
    simulated: 'Thời gian phản hồi là cam kết giả lập.',
    body: `## Kênh liên hệ
- Trợ lý tư vấn trên website: trả lời về gói chụp, lịch trống, quy trình và chính sách mọi lúc.
- Mục Tin nhắn trong từng đơn (Đơn của tôi): trao đổi trực tiếp với studio và nhiếp ảnh gia về ý tưởng, trang phục, địa điểm của buổi chụp đó.
- Yêu cầu hỗ trợ (Tài khoản → Hỗ trợ): dùng cho vấn đề cần theo dõi như thanh toán, ảnh, đặt lịch hoặc khiếu nại. Mỗi yêu cầu có mã và trạng thái xử lý.
- Hotline và email của studio: ghi trong mục Thông tin studio và chân trang website.

## Thời gian phản hồi
- Tin nhắn và yêu cầu hỗ trợ được xử lý trong giờ mở cửa của studio, thường trong ngày làm việc.
- Việc gấp trong ngày chụp (đến muộn, không tìm được địa điểm): gọi hotline để được hỗ trợ nhanh nhất.

## Nên chọn kênh nào
Câu hỏi chung: hỏi trợ lý. Việc liên quan một đơn cụ thể: nhắn trong đơn. Vấn đề cần giải quyết hoặc khiếu nại: tạo yêu cầu hỗ trợ để có mã theo dõi.`,
  }),
  doc({
    key: 'studio-gio-hoat-dong',
    category: 'thong-tin-studio',
    type: 'MANUAL',
    title: 'Giờ hoạt động, ngày lễ và ngày nghỉ',
    simulated: 'Quy ước nghỉ Tết và ngày lễ là giả lập.',
    body: `## Giờ mở cửa
Giờ mở cửa từng ngày trong tuần được ghi trong mục Thông tin studio. Ngày không có giờ mở cửa là ngày studio nghỉ.

## Lịch trống là chính xác nhất
Khung giờ hiện trên trang đặt lịch đã tính giờ mở cửa, ca làm việc và ngày nghỉ của nhiếp ảnh gia cùng các buổi chụp đã có. Nếu một ngày không còn khung giờ nào, nghĩa là ngày đó đã kín lịch hoặc studio nghỉ.

## Ngày lễ, Tết
- Lumora nghỉ dịp Tết Nguyên đán; lịch nghỉ cụ thể được thông báo trên website và phản ánh trên lịch trống.
- Các ngày lễ khác studio vẫn nhận lịch nếu còn nhiếp ảnh gia làm việc; dịp lễ thường kín lịch sớm, nên đặt trước.

## Buổi chụp kéo dài qua giờ đóng cửa
Hệ thống chỉ cho đặt khung giờ để buổi chụp kết thúc trong giờ mở cửa. Gói dài (cưới, kỷ yếu một ngày, chiến dịch hình ảnh) cần chọn giờ bắt đầu sớm.`,
  }),
  doc({
    key: 'studio-tro-ly-ai',
    category: 'ho-tro-khieu-nai',
    type: 'MANUAL',
    title: 'Trợ lý tư vấn của Lumora làm được gì',
    body: `## Trợ lý có thể
- Giới thiệu các gói chụp, so sánh gói, gợi ý gói theo nhu cầu và ngân sách bạn nêu.
- Báo giá gói và dịch vụ bổ sung lấy trực tiếp từ hệ thống.
- Xem khung giờ còn trống của một gói theo ngày.
- Giải thích quy trình đặt lịch, thanh toán, đổi lịch, hủy lịch, chọn ảnh và nhận ảnh; trích nguồn từ tài liệu của studio.
- Chuyển yêu cầu sang nhân viên khi bạn cần hỗ trợ trực tiếp.

## Trợ lý không thể
- Đặt, đổi hay hủy lịch thay bạn: bạn tự thao tác trên trang đặt lịch và trong Đơn của tôi.
- Xem đơn, thanh toán hay ảnh của người khác, hoặc tiết lộ thông tin khách hàng.
- Hứa giảm giá, khuyến mãi hay điều kiện ngoài chính sách của studio.

## Khi trợ lý chưa có câu trả lời
Trợ lý sẽ nói rõ là chưa có thông tin chính thức và gợi ý bạn liên hệ studio qua tin nhắn, yêu cầu hỗ trợ hoặc hotline.`,
  }),
  doc({
    key: 'studio-tai-khoan',
    category: 'huong-dan-khac',
    type: 'MANUAL',
    title: 'Tài khoản khách hàng Lumora',
    body: `## Vì sao cần tài khoản
Đặt lịch trực tuyến cần đăng nhập. Tài khoản là nơi bạn theo dõi đơn, thanh toán, nhắn tin với studio, chọn ảnh và tải ảnh thành phẩm.

## Các mục trong tài khoản
- Đơn của tôi: danh sách đơn, trạng thái, giá đã chốt, chính sách áp dụng, đổi lịch, hủy lịch, thanh toán và tin nhắn.
- Album: ảnh xem trước để chọn, ảnh thành phẩm để tải về, yêu cầu chỉnh sửa và duyệt hoàn tất.
- Thông báo: nhắc các mốc quan trọng như ảnh sẵn sàng để chọn hoặc ảnh đã bàn giao; các mốc này cũng được gửi qua email.
- Hỗ trợ: tạo và theo dõi yêu cầu hỗ trợ.
- Cài đặt: cập nhật họ tên, số điện thoại, mật khẩu.

## Đặt lịch trực tiếp tại studio
Bạn có thể đặt tại quầy, nhân viên tạo đơn giúp bạn. Nếu đã có tài khoản, hãy báo email hoặc số điện thoại để nhân viên gắn đơn vào tài khoản ngay khi tạo. Nếu chưa có tài khoản, đơn được lưu theo họ tên và số điện thoại, nhưng bạn sẽ không có album riêng để chọn và tải ảnh trực tuyến; nên đăng ký tài khoản trước khi ra quầy.

## Quên mật khẩu
Dùng chức năng Quên mật khẩu ở trang đăng nhập; liên kết đặt lại được gửi qua email.`,
  }),
];
