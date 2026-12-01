import { doc } from './handbook-types.js';

/** H. Chính sách và quy định. */
export const policyDocs = [
  doc({
    key: 'chinh-sach-bao-mat-thong-tin',
    category: 'quyen-rieng-tu',
    type: 'MANUAL',
    title: 'Chính sách bảo mật thông tin khách hàng',
    simulated: 'Thời hạn và cách xử lý yêu cầu xóa dữ liệu là quy ước giả lập.',
    body: `## Thông tin Lumora thu thập
Họ tên, email, số điện thoại, thông tin đơn đặt lịch (gói, ngày giờ, địa điểm, yêu cầu riêng), lịch sử thanh toán và tài khoản nhận hoàn tiền khi bạn hủy đơn đã thanh toán.

## Mục đích sử dụng
Chỉ để thực hiện dịch vụ: xác nhận lịch, liên hệ về buổi chụp, thanh toán, hoàn tiền, gửi thông báo và chăm sóc sau bàn giao.

## Ai được xem
- Bạn chỉ xem được đơn, ảnh và yêu cầu hỗ trợ của chính mình.
- Nhiếp ảnh gia chỉ xem các buổi chụp mình phụ trách.
- Ghi chú nội bộ của studio không hiển thị cho khách và cũng không chứa dữ liệu nhạy cảm như mật khẩu.
- Lumora không bán hay chia sẻ thông tin khách hàng cho bên thứ ba vì mục đích quảng cáo.

## Bảo mật tài khoản
Mật khẩu được mã hóa; studio không biết mật khẩu của bạn. Lumora không bao giờ hỏi mật khẩu hay mã OTP ngân hàng qua tin nhắn, điện thoại.

## Yêu cầu về dữ liệu
Bạn có thể yêu cầu xem, sửa hoặc xóa thông tin cá nhân bằng yêu cầu hỗ trợ. Dữ liệu giao dịch cần lưu theo quy định kế toán sẽ được giữ lại ở mức tối thiểu.`,
  }),
  doc({
    key: 'chinh-sach-quyen-rieng-tu-hinh-anh',
    category: 'quyen-rieng-tu',
    type: 'MANUAL',
    title: 'Quyền riêng tư đối với hình ảnh',
    body: `## Ảnh được lưu riêng tư
Ảnh xem trước và ảnh thành phẩm lưu trong kho riêng tư, không có đường dẫn công khai. Mỗi lần xem hay tải, hệ thống kiểm tra quyền rồi mới tạo liên kết có thời hạn ngắn.

## Ai xem được ảnh của bạn
- Bạn (chủ đơn) trong album của tài khoản.
- Nhiếp ảnh gia phụ trách và quản lý studio để hậu kỳ, bàn giao và hỗ trợ.
Không ai khác xem được ảnh của bạn trên hệ thống. Trợ lý tư vấn không truy cập ảnh của khách.

## Chia sẻ ảnh
Ảnh chỉ rời hệ thống khi chính bạn tải về. Nhân viên không gửi ảnh của bạn qua mạng xã hội, ứng dụng nhắn tin hay cho người khác.

## Bản quyền và quyền sử dụng
Bạn được sử dụng ảnh thành phẩm cho mục đích cá nhân và cho mục đích đã thống nhất khi đặt lịch (ví dụ ảnh sản phẩm cho kinh doanh của thương hiệu). Việc studio dùng ảnh của bạn để giới thiệu dịch vụ được quy định trong chính sách sử dụng hình ảnh cho portfolio.`,
  }),
  doc({
    key: 'chinh-sach-su-dung-anh-portfolio',
    category: 'quyen-rieng-tu',
    type: 'MANUAL',
    title: 'Quyền sử dụng hình ảnh cho portfolio và truyền thông',
    simulated:
      'Cơ chế đồng ý và gỡ ảnh khỏi portfolio là chính sách giả lập, xử lý thủ công qua tin nhắn hoặc yêu cầu hỗ trợ.',
    body: `## Nguyên tắc
Lumora chỉ đăng ảnh của khách lên Thư viện trên website, mạng xã hội hay tài liệu truyền thông khi khách đồng ý. Ảnh trẻ em, mẹ bầu, newborn và ảnh sản phẩm chưa ra mắt luôn cần sự đồng ý riêng.

## Cách bày tỏ mong muốn
- Không muốn studio đăng ảnh: ghi "Không đăng ảnh" vào ô Yêu cầu riêng khi đặt lịch, hoặc nhắn trong đơn bất cứ lúc nào. Studio tôn trọng và không cần lý do.
- Đồng ý cho đăng: nhắn trong đơn; studio sẽ gửi lại những ảnh dự kiến dùng để bạn xác nhận.

## Gỡ ảnh đã đăng
Bạn có thể yêu cầu gỡ ảnh đã đăng bất cứ lúc nào bằng yêu cầu hỗ trợ; studio gỡ khỏi website và tài khoản mạng xã hội của studio trong vòng 3 ngày làm việc.

## Bộ ảnh trên Thư viện
Các bộ ảnh trên Thư viện được nhiếp ảnh gia gửi và quản lý studio duyệt trước khi hiển thị, để bảo đảm chất lượng và quyền riêng tư.`,
  }),
  doc({
    key: 'chinh-sach-chup-tre-em',
    category: 'quyen-rieng-tu',
    type: 'MANUAL',
    title: 'Quy định khi chụp ảnh trẻ em',
    simulated: 'Quy định chụp trẻ em là chính sách giả lập.',
    body: `## Giám sát
Trẻ em dưới 16 tuổi chụp ảnh phải có cha mẹ hoặc người giám hộ đi cùng trong suốt buổi chụp. Newborn và trẻ sơ sinh luôn có bố hoặc mẹ trong phòng chụp.

## An toàn
- Nhiếp ảnh gia không tạo tư thế có nguy cơ; tư thế newborn khó được thực hiện bằng cách ghép ảnh có người lớn đỡ bé.
- Đạo cụ cho bé được vệ sinh trước mỗi buổi; góc newborn được sưởi ấm.
- Dừng chụp ngay khi bé mệt, đói hoặc không thoải mái.

## Trang phục và hình ảnh nhạy cảm
Lumora không chụp và không lưu ảnh khỏa thân của trẻ em, kể cả theo yêu cầu. Ảnh newborn luôn có tã hoặc khăn quấn che phủ phù hợp.

## Đăng ảnh trẻ em
Studio không đăng ảnh trẻ em lên Thư viện, mạng xã hội khi chưa có sự đồng ý của cha mẹ, và không gắn tên hay thông tin nhận dạng của trẻ.`,
  }),
  doc({
    key: 'chinh-sach-trach-nhiem',
    category: 'quyen-rieng-tu',
    type: 'MANUAL',
    title: 'Trách nhiệm của studio và của khách hàng',
    simulated: 'Danh mục trách nhiệm là điều khoản dịch vụ giả lập.',
    body: `## Lumora chịu trách nhiệm
- Chụp đúng gói, đúng thời lượng và khung giờ đã xác nhận.
- Bàn giao đủ số ảnh của gói, đúng hạn bàn giao ghi trên đơn.
- Bảo mật thông tin và hình ảnh của khách.
- Thông báo sớm và có phương án (đổi nhiếp ảnh gia, dời lịch, hoàn 100%) khi studio không thể thực hiện buổi chụp.
- Thu tiền đúng giá đã chốt trong đơn, không phụ thu ngoài đơn.

## Khách hàng chịu trách nhiệm
- Cung cấp thông tin liên hệ chính xác và kiểm tra thông tin đơn.
- Đến đúng giờ và báo sớm khi cần đổi hoặc hủy lịch.
- Chuẩn bị trang phục, đạo cụ riêng và xin phép địa điểm chụp ngoại cảnh (nếu cần).
- Giám sát trẻ em và thú cưng đi cùng.
- Thanh toán đúng hạn theo cách đã chọn.
- Tuân thủ nội quy studio.`,
  }),
  doc({
    key: 'chinh-sach-tai-san-ca-nhan',
    category: 'quyen-rieng-tu',
    type: 'MANUAL',
    title: 'Chính sách bảo quản tài sản cá nhân',
    simulated: 'Chính sách tài sản cá nhân là quy định giả lập.',
    body: `## Khu để đồ
Studio có khu để đồ cạnh phòng thay đồ cho trang phục, túi xách của khách trong thời gian chụp.

## Đồ có giá trị
Tiền mặt, trang sức, điện thoại, máy tính và giấy tờ quan trọng, khách tự giữ hoặc gửi người đi cùng giữ. Lumora không chịu trách nhiệm với đồ giá trị để ở khu để đồ.

## Đồ để quên
Studio giữ đồ để quên trong 30 ngày và liên hệ qua thông tin trong đơn. Sau 30 ngày, đồ không có người nhận sẽ được xử lý theo quy định của studio.

## Trang phục, đạo cụ của khách
Studio cẩn thận khi hỗ trợ chỉnh trang phục, đạo cụ của khách nhưng không chịu trách nhiệm với hư hỏng do chất liệu hoặc hao mòn tự nhiên.`,
  }),
  doc({
    key: 'chinh-sach-khieu-nai',
    category: 'ho-tro-khieu-nai',
    type: 'MANUAL',
    title: 'Quy trình tiếp nhận và giải quyết khiếu nại',
    simulated: 'Thời hạn phản hồi và giải quyết khiếu nại là cam kết giả lập.',
    body: `## Gửi khiếu nại
1. Vào Tài khoản → Hỗ trợ, tạo yêu cầu mới.
2. Chọn loại phù hợp: Lịch chụp, Thanh toán, Ảnh & bàn giao, Khiếu nại, Tư vấn chung hoặc Khác.
3. Ghi mã đơn liên quan, mô tả sự việc và mong muốn của bạn.

## Trạng thái xử lý
- Mới: studio đã nhận yêu cầu.
- Đang xử lý: nhân viên đang kiểm tra và trao đổi với bạn ngay trong yêu cầu.
- Đã giải quyết: studio đã đưa ra phương án; bạn có thể phản hồi nếu chưa đồng ý, yêu cầu sẽ được mở lại.
- Đã đóng: yêu cầu kết thúc.

## Thời hạn
Studio phản hồi lần đầu trong vòng một ngày làm việc và giải quyết dứt điểm trong vòng 5 ngày làm việc với trường hợp thông thường.

## Nguyên tắc giải quyết
Studio dựa trên thông tin đã chốt trong đơn (giá, chính sách, số ảnh, hạn bàn giao) và lịch sử trao đổi. Lỗi từ phía studio được khắc phục không thu phí. Bạn cũng có thể gọi hotline để trao đổi trực tiếp.`,
  }),
  doc({
    key: 'chinh-sach-thong-bao',
    category: 'huong-dan-khac',
    type: 'MANUAL',
    title: 'Thông báo và email từ Lumora',
    body: `## Bạn nhận thông báo khi nào
- Ảnh xem trước sẵn sàng để chọn.
- Ảnh thành phẩm được bàn giao hoặc bàn giao lại sau chỉnh sửa.
- Đơn bị hủy.
- Studio phản hồi yêu cầu hỗ trợ, kiểm duyệt đánh giá của bạn.
Thông báo hiện ở biểu tượng chuông trong tài khoản; các sự kiện quan trọng được gửi thêm qua email đăng ký.

## Tin nhắn trong đơn
Tin nhắn trao đổi với studio và nhiếp ảnh gia hiển thị trong mục Tin nhắn của đơn. Hãy mở đơn thường xuyên trước ngày chụp.

## Cảnh giác lừa đảo
Email của Lumora không yêu cầu bạn chuyển khoản vào tài khoản khác ngoài mã QR của đơn, không hỏi mật khẩu hay mã OTP.`,
  }),
];
