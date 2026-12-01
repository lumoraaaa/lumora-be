import { doc } from './handbook-types.js';

/**
 * I. Câu hỏi thường gặp và tình huống thực tế. Mỗi mục `## …?` là một đoạn
 * tri thức riêng; câu trả lời ngắn, dẫn về tài liệu chi tiết khi cần.
 */
export const faqDocs = [
  doc({
    key: 'faq-chon-goi',
    category: 'cau-hoi-thuong-gap',
    type: 'FAQ',
    title: 'Câu hỏi thường gặp: chọn gói và ngân sách',
    body: `## Ngân sách khoảng 2 triệu đồng thì nên chọn gói nào?
Hãy cho trợ lý biết mục đích chụp và ngân sách; trợ lý sẽ lọc các gói có giá niêm yết trong khoảng đó trực tiếp từ hệ thống. Nguyên tắc: chọn đúng nhóm dịch vụ trước (gia đình, chân dung, profile…), sau đó so sánh số ảnh chỉnh sửa. Nhớ cộng giá dịch vụ bổ sung nếu chọn thêm; Lumora không thu cọc và không có phụ thu ngoài đơn.

## Gói nào rẻ nhất của Lumora?
Giá thay đổi theo thời điểm nên trợ lý sẽ tra trực tiếp danh sách gói đang mở bán và báo gói có giá thấp nhất. Gói ngắn nhất thường thuộc nhóm Ảnh thẻ và CV.

## Chụp ảnh đi xin việc nên chọn gói nào?
Cần ảnh thẻ dán hồ sơ: Ảnh thẻ tiêu chuẩn. Cần ảnh đẹp cho CV, LinkedIn: Ảnh CV chuyên nghiệp hoặc Profile cá nhân. Cần bộ ảnh nhiều trang phục cho thương hiệu cá nhân: Profile chuyên nghiệp.

## Hai gói "Mẹ bầu dịu dàng" khác nhau thế nào?
Một gói thuộc nhóm Gia đình (dài hơn, nhiều ảnh hơn, chụp được cùng gia đình) và một gói thuộc nhóm Mẹ và bé (gọn hơn, tập trung vào mẹ). Khi hỏi giá hay đặt lịch, hãy nói rõ nhóm để không nhầm.

## Có gói chụp combo nhiều dịch vụ không?
Hiện mỗi đơn là một gói. Nếu muốn chụp nhiều loại (ví dụ mẹ bầu rồi newborn), bạn đặt từng gói riêng vào các ngày phù hợp.

## Giá ở các chi nhánh có khác nhau không?
Không. Giá niêm yết của mỗi gói như nhau ở mọi cơ sở và với cả hai cách thanh toán.

## Có khuyến mãi hay mã giảm giá không?
Hiện Lumora không có khuyến mãi, mã giảm giá hay quà tặng. Giá hiển thị là giá niêm yết.`,
  }),
  doc({
    key: 'faq-dat-lich',
    category: 'cau-hoi-thuong-gap',
    type: 'FAQ',
    title: 'Câu hỏi thường gặp: đặt lịch',
    body: `## Có bắt buộc tạo tài khoản để đặt lịch không?
Đặt trực tuyến cần đăng nhập. Nếu đến quầy, nhân viên có thể tạo đơn cho bạn; nhưng có tài khoản thì bạn mới có album để chọn và tải ảnh trực tuyến.

## Có thể nhờ trợ lý đặt lịch giúp không?
Không. Trợ lý tìm gói, báo giá và xem khung giờ trống; bạn bấm Đặt lịch trên thẻ lịch trống để tự xác nhận ở trang đặt lịch.

## Có chọn được nhiếp ảnh gia không?
Studio phân công nhiếp ảnh gia phù hợp. Bạn có thể ghi mong muốn vào ô Yêu cầu riêng; studio cố gắng sắp xếp nhưng không cam kết.

## Muốn chụp ở chi nhánh Thảo Điền thì đặt thế nào?
Đặt lịch như bình thường và ghi "Lumora Thảo Điền" ở ô Địa điểm chụp. Hệ thống chưa có nút chọn chi nhánh; studio sắp xếp theo địa điểm bạn ghi.

## Có đặt lịch cho người khác được không?
Được. Bạn đặt bằng tài khoản của mình và ghi tên, số điện thoại người được chụp vào ô Yêu cầu riêng. Ảnh sẽ được bàn giao trong tài khoản của người đặt.

## Đặt nhầm ngày thì làm sao?
Gửi yêu cầu đổi lịch trong Đơn của tôi nếu còn trước thời hạn đổi lịch. Với đơn thanh toán ngay, cần thanh toán xong mới đổi lịch được; hoặc hủy đơn khi còn đang chờ thanh toán và đặt lại.

## Đặt lịch xong khi nào được xác nhận?
Thanh toán sau buổi chụp: xác nhận ngay. Thanh toán ngay: xác nhận khi hệ thống nhận đủ tiền trong 30 phút giữ lịch.

## Ngày tôi muốn không còn khung giờ nào thì sao?
Thử ngày lân cận hoặc khung giờ khác; lượt giữ chỗ chưa thanh toán của người khác sẽ tự nhả sau 30 phút. Lumora chưa có danh sách chờ.`,
  }),
  doc({
    key: 'faq-doi-huy',
    category: 'cau-hoi-thuong-gap',
    type: 'FAQ',
    title: 'Câu hỏi thường gặp: đổi lịch, hủy lịch và đến muộn',
    body: `## Đã đặt lịch nhưng trời mưa thì có được đổi lịch không?
Có. Trước ngày chụp, bạn tự gửi yêu cầu đổi lịch nếu còn trong thời hạn. Sát giờ chụp ngoài trời mà mưa lớn, nhiếp ảnh gia cùng bạn chọn chờ tạnh, chuyển vào studio hoặc dời lịch; dời lịch vì thời tiết được studio hỗ trợ không tính phí.

## Khách đến muộn 30 phút thì xử lý thế nào?
Báo ngay cho studio. Buổi chụp vẫn kết thúc theo giờ đã đặt nên thời gian chụp giảm tương ứng; nếu nhiếp ảnh gia không có lịch ngay sau, studio có thể linh động bù. Gói ngắn như ảnh thẻ, CV có thể phải hẹn chụp bù vào khung giờ trống gần nhất.

## Đổi lịch có mất phí không?
Không. Đổi lịch không phát sinh phí, miễn là gửi trước thời hạn đổi lịch của studio.

## Hủy lịch có mất phí không?
Đơn thanh toán sau buổi chụp: hủy trước giờ chụp không mất phí. Đơn đã thanh toán ngay: hoàn tiền theo các mốc trong Chính sách hủy lịch, tính theo số giờ còn lại trước giờ chụp.

## Studio hủy lịch thì sao?
Bạn được hoàn 100% số tiền đã thanh toán, hoặc chọn dời sang lịch khác.

## Muốn thay đổi gói dịch vụ sau khi đặt lịch thì sao?
Đơn đã đặt không tự đổi gói được. Hãy đặt đơn mới với gói mong muốn rồi hủy đơn cũ theo chính sách hủy; nên nhắn studio trước nếu đơn cũ đã thanh toán.

## Không đến được mà quên báo thì sao?
Sau 30 phút không liên lạc được, studio hủy buổi chụp. Đơn đã thanh toán ngay được xử lý như hủy sát giờ (mốc hoàn thấp nhất). Gặp sự cố bất khả kháng, hãy liên hệ studio sớm nhất để được xem xét.

## Bao lâu thì nhận được tiền hoàn?
Studio chuyển khoản hoàn thường trong 3 đến 5 ngày làm việc; trạng thái trong đơn chuyển từ Chờ hoàn tiền sang Đã hoàn tiền.`,
  }),
  doc({
    key: 'faq-thanh-toan',
    category: 'cau-hoi-thuong-gap',
    type: 'FAQ',
    title: 'Câu hỏi thường gặp: thanh toán',
    body: `## Có phải đặt cọc không?
Không. Lumora không thu cọc; bạn thanh toán toàn bộ một lần, ngay khi đặt hoặc sau buổi chụp.

## Đã chuyển khoản nhưng hệ thống chưa ghi nhận thì phải làm gì?
Chờ vài phút và tải lại trang đơn. Kiểm tra nội dung chuyển khoản có đúng mã thanh toán và số tiền có đủ không. Không chuyển thêm lần nữa; tạo yêu cầu hỗ trợ loại Thanh toán kèm thời gian, số tiền, nội dung giao dịch để studio đối soát.

## Thanh toán bằng tiền mặt được không?
Được, với đơn chọn thanh toán sau buổi chụp: trả tại quầy sau khi chụp xong. Đơn thanh toán ngay chỉ thanh toán bằng mã QR.

## Chuyển khoản quá 30 phút thì sao?
Đơn thanh toán ngay đã hết hạn và khung giờ được nhả. Khoản tiền đến muộn được studio hoàn lại; bạn đặt lại khung giờ còn trống.

## Có xuất hóa đơn không?
Studio lập được chứng từ thanh toán nội bộ cho đơn đã thanh toán đủ. Đây không phải hóa đơn giá trị gia tăng; hãy tạo yêu cầu hỗ trợ nếu bạn cần chứng từ.

## Có trả góp hay thanh toán nhiều lần không?
Không. Mỗi đơn được thanh toán toàn bộ một lần.

## Tổng tiền có phát sinh thêm không?
Tổng tiền là giá gói cộng dịch vụ bổ sung đã chọn, được chốt khi đặt. Chi phí trả trực tiếp cho địa điểm ngoại cảnh (vé, phí chụp, gửi xe) không thu qua đơn.`,
  }),
  doc({
    key: 'faq-anh-ban-giao',
    category: 'cau-hoi-thuong-gap',
    type: 'FAQ',
    title: 'Câu hỏi thường gặp: ảnh, chỉnh sửa và bàn giao',
    body: `## Có thể nhận toàn bộ ảnh gốc không?
Không. Lumora bàn giao đủ số ảnh của gói (đã chỉnh màu cơ bản) và retouch kỹ các ảnh bạn chọn; không bàn giao file RAW hay toàn bộ ảnh chưa chọn lọc.

## Muốn nhận ảnh gấp trong ngày có được không?
Studio không cam kết trả ảnh trong ngày. Với gói có dịch vụ Giao ảnh nhanh, chọn dịch vụ này khi đặt lịch để được ưu tiên hậu kỳ; báo nhu cầu gấp ở ô Yêu cầu riêng và chọn ảnh ngay khi ảnh xem trước được tải lên.

## Không hài lòng với ảnh đã chỉnh sửa thì làm thế nào?
Gửi yêu cầu chỉnh sửa trên từng ảnh trong album, ghi rõ điểm muốn sửa. Nếu vẫn chưa hài lòng, tạo yêu cầu hỗ trợ loại Khiếu nại; lỗi kỹ thuật từ studio được khắc phục, kể cả chụp bổ sung không thu phí.

## Bao lâu thì nhận được ảnh?
Trong số ngày bàn giao của gói tính từ ngày chụp (xem trang gói). Bạn chọn ảnh càng sớm thì nhận ảnh càng sớm.

## Được chọn bao nhiêu ảnh để chỉnh sửa?
Tối đa bằng số ảnh chỉnh sửa của gói đã đặt. Muốn thêm, chọn dịch vụ Retouch thêm 5 ảnh khi đặt lịch (nếu gói có).

## Ảnh được lưu bao lâu?
Ít nhất 12 tháng trong tài khoản kể từ ngày bàn giao. Hãy tải về và sao lưu sớm.

## Liên kết tải ảnh bị hết hạn?
Liên kết tải có hiệu lực 15 phút để bảo mật; chỉ cần bấm tải lại trong album.

## Có in ảnh, làm album không?
Có với gói có dịch vụ in như In ảnh 20×30, Album mini, In album mini hoặc Bộ ảnh in chọn lọc; chọn khi đặt lịch và nhận tại cơ sở đã chụp.`,
  }),
  doc({
    key: 'faq-gia-dinh-tre-em',
    category: 'cau-hoi-thuong-gap',
    type: 'FAQ',
    title: 'Câu hỏi thường gặp: gia đình, trẻ em và thú cưng',
    body: `## Gia đình 5 người muốn chụp ảnh thì cần chuẩn bị gì?
Chọn gói Gia đình ấm áp hoặc Khoảnh khắc gia đình (gợi ý). Ghi số người lớn, trẻ em vào ô Yêu cầu riêng; thống nhất trang phục cùng tông 2 đến 3 màu; chọn giờ trẻ tỉnh táo; mang đồ ăn nhẹ, nước, đồ chơi và quần áo dự phòng cho trẻ; đến trước giờ hẹn 10 đến 15 phút.

## Khách mang theo thú cưng có được không?
Được với gói chân dung, cặp đôi và gia đình. Báo trước loài và số lượng ở ô Yêu cầu riêng; thú cưng cần tiêm phòng, có dây dắt hoặc lồng và chủ đi cùng. Không nhận thú cưng trong buổi chụp newborn.

## Bé khóc, không hợp tác thì sao?
Nhiếp ảnh gia dừng nghỉ, chụp các thành viên khác rồi quay lại. Thời gian nghỉ tính trong thời lượng gói nên hãy chọn giờ bé thường vui vẻ.

## Newborn nên chụp lúc mấy ngày tuổi?
Thường khoảng 5 đến 14 ngày tuổi, khi bé ngủ sâu. Nên đặt lịch từ khi mang thai rồi đổi lịch khi biết ngày sinh.

## Người đi cùng có được vào phòng chụp không?
Được, nếu không ảnh hưởng không gian chụp; studio khuyến nghị không quá hai người đi cùng không tham gia chụp.

## Ông bà lớn tuổi có được hỗ trợ không?
Studio có ghế ngồi và sắp xếp ảnh tổng thể trước để người cao tuổi nghỉ sớm. Ghi chú trong Yêu cầu riêng để nhiếp ảnh gia chuẩn bị.`,
  }),
  doc({
    key: 'faq-quyen-rieng-tu',
    category: 'cau-hoi-thuong-gap',
    type: 'FAQ',
    title: 'Câu hỏi thường gặp: quyền riêng tư và sử dụng hình ảnh',
    body: `## Có thể yêu cầu studio không đăng ảnh lên mạng xã hội không?
Có. Ghi "Không đăng ảnh" ở ô Yêu cầu riêng khi đặt hoặc nhắn trong đơn bất cứ lúc nào. Studio chỉ đăng ảnh khi bạn đồng ý; ảnh đã đăng có thể yêu cầu gỡ qua yêu cầu hỗ trợ.

## Ai xem được ảnh của tôi?
Chỉ bạn, nhiếp ảnh gia phụ trách và quản lý studio. Ảnh lưu riêng tư, liên kết xem và tải có thời hạn ngắn.

## Trợ lý có xem được đơn và ảnh của tôi không?
Không. Trợ lý chỉ tra thông tin gói, giá, lịch trống và tài liệu chính sách; không truy cập đơn, thanh toán hay ảnh của khách.

## Studio có chia sẻ số điện thoại của tôi không?
Không. Thông tin chỉ dùng để thực hiện dịch vụ, không bán hay chia sẻ cho bên thứ ba vì mục đích quảng cáo.

## Tôi được dùng ảnh vào mục đích thương mại không?
Ảnh sản phẩm, lookbook, chiến dịch được dùng cho kinh doanh của thương hiệu đặt chụp. Ảnh cá nhân, gia đình dùng cho mục đích cá nhân; muốn dùng cho quảng cáo hãy trao đổi với studio.

## Có chụp ảnh khỏa thân cho bé không?
Không. Lumora không chụp ảnh khỏa thân trẻ em; ảnh newborn luôn có tã hoặc khăn quấn che phủ.`,
  }),
  doc({
    key: 'faq-buoi-chup',
    category: 'cau-hoi-thuong-gap',
    type: 'FAQ',
    title: 'Câu hỏi thường gặp: trong buổi chụp',
    body: `## Studio có cho thuê trang phục không?
Không. Khách tự chuẩn bị trang phục; nhiếp ảnh gia tư vấn phối đồ qua tin nhắn trước buổi chụp.

## Có người trang điểm không?
Có dịch vụ bổ sung Trang điểm tự nhiên với một số gói, chọn khi đặt lịch. Trang điểm cô dâu hay làm tóc cầu kỳ thì khách tự thuê chuyên viên.

## Được thay mấy bộ trang phục?
Không giới hạn số bộ, nhưng thời gian thay đồ tính trong thời lượng gói. Gợi ý khoảng một bộ cho mỗi 45 đến 60 phút chụp.

## Muốn chụp thêm giờ thì sao?
Đơn đã đặt không cộng thêm giờ. Bạn có thể đặt thêm một gói ở khung giờ liền sau nếu còn trống.

## Không biết tạo dáng có sao không?
Không sao. Nhiếp ảnh gia hướng dẫn từng tư thế và gợi ý hoạt động để bạn tự nhiên.

## Được quay video hậu trường không?
Người đi cùng được quay bằng điện thoại, không dùng đèn flash khi nhiếp ảnh gia đang chụp. Lumora không có dịch vụ quay phim.

## Mang đồ ăn vào studio được không?
Đồ ăn nhẹ, nước dùng ở khu chờ; không ăn uống trên khu vực phông nền và góc newborn.`,
  }),
];
