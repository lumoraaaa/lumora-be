import { doc } from './handbook-types.js';

/**
 * B. Dịch vụ và gói chụp. Thông tin từng gói (thời lượng, số ảnh, thời gian
 * bàn giao, dịch vụ bổ sung) nằm ở tài liệu đồng bộ package:<slug>; giá do
 * công cụ báo giá đọc trực tiếp. Ở đây chỉ có tư vấn chọn gói.
 */
export const serviceDocs = [
  doc({
    key: 'goi-tong-quan-danh-muc',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Tổng quan các nhóm dịch vụ của Lumora',
    body: `## Các nhóm dịch vụ
- Chân dung: chân dung cơ bản, chân dung thương hiệu, chân dung concept, profile cá nhân, profile chuyên nghiệp.
- Ảnh thẻ và CV: ảnh thẻ tiêu chuẩn, ảnh CV chuyên nghiệp.
- Gia đình: gia đình nhỏ, gia đình ấm áp, khoảnh khắc gia đình, đại gia đình và gói mẹ bầu trong studio.
- Mẹ và bé: mẹ bầu, newborn đầu đời.
- Ảnh cưới: cưới phim trường, cưới ngoại cảnh, cưới trọn gói.
- Kỷ yếu: kỷ yếu trong studio, kỷ yếu ngoài trời, kỷ yếu một ngày.
- Sự kiện: sự kiện thân mật, sự kiện thương hiệu.
- Sản phẩm và lookbook: sản phẩm cơ bản, lookbook thương hiệu, chiến dịch hình ảnh.

## Xem chi tiết và giá
Mỗi gói có trang riêng ở mục Dịch vụ, ghi thời lượng, số ảnh bàn giao, số ảnh chỉnh sửa, thời gian bàn giao và dịch vụ bổ sung. Giá hiển thị là giá niêm yết, giống nhau ở mọi cơ sở. Bạn có thể nhờ trợ lý so sánh hoặc báo giá trọn đơn kèm dịch vụ bổ sung.`,
  }),
  doc({
    key: 'goi-cach-doc-thong-tin',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Cách đọc thông tin một gói chụp',
    body: `## Các thông số của gói
- Thời lượng: thời gian chụp thực tế tính từ giờ bắt đầu đã đặt. Thời gian thay trang phục, trang điểm tại studio nằm trong thời lượng này.
- Ảnh bàn giao: tổng số ảnh bạn nhận ở bản thành phẩm, đã được cân màu và ánh sáng cơ bản.
- Ảnh chỉnh sửa: số ảnh bạn được chọn để hậu kỳ kỹ (retouch da, chi tiết, bố cục). Đây cũng là giới hạn số ảnh bạn chọn ở bước chọn ảnh.
- Thời gian bàn giao: số ngày tối đa sau buổi chụp để studio bàn giao ảnh thành phẩm.
- Dịch vụ bổ sung: các tùy chọn có thể thêm khi đặt lịch, như retouch thêm ảnh, trang điểm, in ảnh, album hoặc giao ảnh nhanh. Mỗi gói có danh sách dịch vụ bổ sung riêng.

## Giá được chốt khi đặt
Khi bạn đặt lịch, hệ thống lưu lại giá gói, giá từng dịch vụ bổ sung, thời lượng, số ảnh và chính sách studio tại thời điểm đó. Nếu sau này studio đổi giá hay nội dung gói, đơn đã đặt của bạn vẫn giữ nguyên.

## Số người trong buổi chụp
Gói không giới hạn cứng số người. Số người phù hợp phụ thuộc thời lượng và loại gói; trợ lý và studio chỉ đưa ra gợi ý, hãy ghi số người vào ô Yêu cầu riêng khi đặt để studio chuẩn bị.`,
  }),
  doc({
    key: 'goi-tu-van-ngan-sach',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Tư vấn chọn gói theo ngân sách',
    body: `## Cách trợ lý tư vấn theo ngân sách
Khi bạn nêu số tiền dự kiến, trợ lý tìm các gói có giá niêm yết trong khoảng đó ngay từ hệ thống, rồi gợi ý theo mục đích chụp. Giá luôn lấy từ hệ thống tại thời điểm hỏi, không ước lượng.

## Nguyên tắc chọn gói khi ngân sách có hạn
1. Xác định mục đích trước: dùng cho hồ sơ công việc, lưu giữ gia đình, đăng mạng xã hội hay in ảnh lớn.
2. Ưu tiên đúng nhóm dịch vụ: gói đúng nhóm luôn phù hợp hơn gói nhiều ảnh nhưng sai mục đích.
3. So sánh số ảnh chỉnh sửa thay vì chỉ nhìn tổng số ảnh: ảnh chỉnh sửa là ảnh đẹp nhất bạn sẽ dùng.
4. Dành phần ngân sách cho dịch vụ bổ sung thật cần thiết (ví dụ trang điểm nếu bạn không tự trang điểm được).
5. Tổng tiền phải trả là giá gói cộng dịch vụ bổ sung đã chọn; Lumora không thu đặt cọc và không có phụ thu ẩn trong đơn.

## Khi ngân sách thấp hơn mọi gói phù hợp
Trợ lý sẽ nói rõ gói thấp nhất của nhóm dịch vụ đó và gợi ý gói thuộc nhóm gần nhất trong ngân sách. Lumora không có mã giảm giá hay khuyến mãi; giá hiển thị là giá niêm yết.`,
  }),
  doc({
    key: 'goi-chan-dung-profile',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Chọn gói chân dung và profile',
    body: `## Profile cá nhân
Gói ngắn và gọn nhất nhóm chân dung. Phù hợp khi bạn cần vài ảnh sáng rõ, chuyên nghiệp cho hồ sơ, LinkedIn, ảnh đại diện công việc.

## Profile chuyên nghiệp
Nhiều góc chụp và nhiều trang phục hơn profile cá nhân. Phù hợp người làm thương hiệu cá nhân, tư vấn viên, giảng viên, người cần bộ ảnh dùng cho website và truyền thông.

## Chân dung cơ bản
Buổi chụp chân dung nhẹ nhàng, nhịp chụp thoải mái. Phù hợp chụp kỷ niệm sinh nhật, cột mốc cá nhân hoặc lần đầu chụp ảnh studio.

## Chân dung thương hiệu
Chân dung chỉn chu cho hồ sơ và hình ảnh cá nhân, thời lượng và số ảnh nhiều hơn chân dung cơ bản. Phù hợp người cần ảnh nhận diện cho doanh nghiệp nhỏ, chuyên gia, nhà sáng tạo nội dung.

## Chân dung concept
Bộ ảnh theo ý tưởng riêng, chú trọng ánh sáng và biểu cảm, kiểu editorial. Phù hợp khi bạn có moodboard rõ ràng và muốn một bộ ảnh mang tính nghệ thuật.

## Gợi ý nhanh
Cần ảnh dùng cho công việc: Profile cá nhân hoặc Profile chuyên nghiệp. Muốn bộ ảnh đẹp để lưu giữ: Chân dung cơ bản. Muốn ý tưởng riêng: Chân dung concept. Chỉ cần ảnh thẻ: xem nhóm Ảnh thẻ và CV.`,
  }),
  doc({
    key: 'goi-anh-the-cv',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Chọn gói ảnh thẻ và ảnh CV',
    body: `## Ảnh thẻ tiêu chuẩn
Ảnh thẻ đúng kích thước với nền màu phù hợp mục đích như hồ sơ, giấy tờ, thẻ nhân viên. Khi đặt lịch, hãy ghi vào ô Yêu cầu riêng kích thước và màu nền bạn cần (ví dụ 3×4 hoặc 4×6, nền trắng hoặc xanh) cùng mục đích sử dụng để nhiếp ảnh gia chụp đúng quy chuẩn.

## Ảnh CV chuyên nghiệp
Ảnh hồ sơ gần gũi, chỉn chu, dùng cho CV, LinkedIn hay hồ sơ ứng tuyển. Có nhiều ảnh hơn ảnh thẻ để bạn chọn tấm ưng ý nhất.

## Lưu ý
- Hai gói này chụp nhanh nên nên đến đúng giờ; đến muộn sẽ ảnh hưởng thời gian chụp.
- Với giấy tờ có quy định riêng (không đeo kính, lộ tai, không trang điểm đậm), hãy kiểm tra quy định của nơi nhận hồ sơ và ghi chú cho studio.
- Ảnh thẻ được bàn giao dạng file trong tài khoản. Nếu cần in, hãy hỏi studio về dịch vụ in đi kèm gói.`,
  }),
  doc({
    key: 'goi-gia-dinh',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Chọn gói chụp ảnh gia đình',
    body: `## Gia đình nhỏ
Buổi chụp nhẹ nhàng cho gia đình nhỏ, thường là bố mẹ và một đến hai con. Thời lượng vừa phải, hợp với trẻ nhỏ dễ mệt.

## Gia đình ấm áp
Lưu giữ những cái ôm, ánh nhìn và tiếng cười của cả nhà, thời gian rộng hơn để chụp nhiều cụm hình.

## Khoảnh khắc gia đình
Dành cho buổi sum họp nhiều thế hệ trong không gian studio ấm cúng, nhiều ảnh và nhiều ảnh chỉnh sửa hơn.

## Đại gia đình
Lưu giữ cuộc gặp gỡ của nhiều thế hệ, phù hợp gia đình đông người, có thời gian cho ảnh tổng thể và ảnh từng nhánh gia đình.

## Gợi ý theo số người
- Ba đến bốn người: Gia đình nhỏ hoặc Gia đình ấm áp.
- Năm đến tám người: Gia đình ấm áp hoặc Khoảnh khắc gia đình.
- Từ ba thế hệ hoặc trên tám người: Khoảnh khắc gia đình hoặc Đại gia đình.
Đây là gợi ý; gói không giới hạn cứng số người. Hãy ghi số người lớn, trẻ em và người cao tuổi vào ô Yêu cầu riêng để studio sắp xếp bối cảnh và ghế ngồi.

## Mẹ bầu trong nhóm gia đình
Nhóm Gia đình còn có gói "Mẹ bầu dịu dàng" chụp trong studio, khác với gói cùng tên ở nhóm Mẹ và bé. Xem tài liệu chọn gói mẹ bầu và newborn để phân biệt.`,
  }),
  doc({
    key: 'goi-me-bau-newborn',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Chọn gói mẹ bầu và newborn',
    body: `## Hai gói "Mẹ bầu dịu dàng"
Lumora hiện có hai gói cùng tên "Mẹ bầu dịu dàng" ở hai nhóm dịch vụ khác nhau:
- Thuộc nhóm Gia đình: buổi chụp dài hơn, nhiều ảnh hơn, có thể chụp cùng chồng và các con.
- Thuộc nhóm Mẹ và bé: buổi chụp gọn hơn, tập trung vào mẹ bầu.
Khi hỏi giá hay đặt lịch, hãy nói rõ nhóm dịch vụ (hoặc chọn đúng trang gói) để tránh nhầm. Thời lượng, số ảnh và giá của từng gói xem trên trang gói.

## Newborn đầu đời
Buổi chụp theo nhịp sinh hoạt của em bé: dừng để bé bú, ngủ, thay tã khi cần, nên thời lượng dài hơn thời gian chụp thực tế. Chụp trong góc newborn được sưởi ấm, đạo cụ được vệ sinh sau mỗi buổi.

## Thời điểm nên chụp
- Mẹ bầu: thường đẹp nhất khoảng tuần thai 28 đến 34, khi bụng đã rõ và mẹ còn đi lại thoải mái. Hãy hỏi ý kiến bác sĩ nếu thai kỳ có lưu ý riêng.
- Newborn: thường trong khoảng 5 đến 14 ngày tuổi, bé ngủ sâu và dễ tạo dáng. Bé lớn hơn vẫn chụp được, ảnh sẽ theo hướng tự nhiên, thức chơi.

## Gợi ý
Muốn ảnh cả nhà chờ đón em bé: gói Mẹ bầu dịu dàng nhóm Gia đình. Chỉ cần ảnh mẹ bầu nhẹ nhàng: gói nhóm Mẹ và bé. Đặt lịch newborn sớm từ khi còn mang thai và đổi lịch khi biết ngày sinh thực tế.`,
  }),
  doc({
    key: 'goi-cuoi',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Chọn gói chụp ảnh cưới',
    simulated: 'Studio không cho thuê váy cưới, vest: quy ước giả lập.',
    body: `## Cưới phim trường
Chụp trong phim trường với ánh sáng được chuẩn bị riêng, không phụ thuộc thời tiết. Phù hợp cặp đôi bận rộn, muốn ảnh chỉn chu, nhiều bối cảnh trong một buổi.

## Cưới ngoại cảnh
Ghi lại câu chuyện của hai bạn ở các bối cảnh ngoài trời trong khu vực phục vụ. Ảnh tự nhiên, nhiều cảm xúc nhưng phụ thuộc thời tiết và ánh sáng.

## Cưới trọn gói
Một ngày chụp với nhiều bối cảnh kết hợp trong và ngoài studio, nhiều ảnh và nhiều ảnh chỉnh sửa nhất nhóm cưới.

## Những điều cần biết
- Lumora không cho thuê váy cưới, áo dài hay vest; cặp đôi tự chuẩn bị trang phục. Studio có thể tư vấn phối trang phục theo bối cảnh.
- Trang điểm: chọn dịch vụ bổ sung trang điểm nếu gói có, hoặc tự sắp xếp chuyên viên trang điểm riêng.
- Gói cưới dài nên cần bắt đầu sớm trong ngày; hãy đặt trước để có ngày đẹp.
- Ảnh cưới ngoại cảnh: xem chính sách đổi lịch do thời tiết.`,
  }),
  doc({
    key: 'goi-ky-yeu',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Chọn gói chụp kỷ yếu',
    body: `## Kỷ yếu thanh xuân
Bộ ảnh kỷ niệm lớp trong không gian studio, phù hợp lớp muốn chụp gọn trong một buổi, không phụ thuộc thời tiết.

## Kỷ yếu ngoài trời
Những khoảnh khắc tự nhiên của tập thể tại địa điểm lớp yêu thích, như sân trường hay công viên.

## Kỷ yếu một ngày
Theo chân cả lớp qua nhiều bối cảnh trong một ngày, nhiều ảnh nhất nhóm kỷ yếu.

## Đặt lịch kỷ yếu
- Một người đại diện (lớp trưởng hoặc giáo viên) tạo tài khoản và đặt lịch cho cả lớp; mọi trao đổi đi qua mục Tin nhắn của đơn đó.
- Ghi sĩ số, trang phục dự kiến (đồng phục, áo lớp, áo dài) và địa điểm vào ô Yêu cầu riêng.
- Nhiều trường chụp kỷ yếu cùng mùa (thường cuối học kỳ hai), lịch kín sớm; nên đặt trước vài tuần.
- Ảnh bàn giao trong tài khoản người đặt; người đại diện tải về và chia sẻ cho cả lớp.`,
  }),
  doc({
    key: 'goi-su-kien',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Chọn gói chụp sự kiện',
    body: `## Sự kiện thân mật
Phóng sự hình ảnh cho những dịp như tiệc cưới nhỏ, lễ đính hôn, sinh nhật, kỷ niệm. Ghi lại nhịp điệu và cảm xúc của buổi gặp gỡ.

## Sự kiện thương hiệu
Ghi lại hoạt động, con người và khoảnh khắc nổi bật của sự kiện doanh nghiệp: hội thảo, ra mắt sản phẩm, tiệc tất niên. Thời lượng dài, nhiều ảnh bàn giao.

## Khi đặt lịch sự kiện
- Ghi địa chỉ tổ chức ở ô Địa điểm chụp và gửi lịch trình (agenda) qua mục Tin nhắn của đơn.
- Cho biết các khoảnh khắc bắt buộc phải có (phát biểu, cắt băng, ảnh tập thể) và người liên hệ tại sự kiện.
- Giờ bắt đầu nên trùng giờ khách mời đến; thời lượng tính theo gói, không tự động kéo dài theo sự kiện.`,
  }),
  doc({
    key: 'goi-san-pham',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Chọn gói chụp sản phẩm và lookbook',
    body: `## Sản phẩm cơ bản
Ảnh sản phẩm rõ chất liệu và chi tiết trên nền sạch, dùng cho sàn thương mại điện tử, website, catalogue.

## Lookbook thương hiệu
Bộ ảnh giới thiệu bộ sưu tập với một câu chuyện thị giác, thường có người mẫu và bối cảnh.

## Chiến dịch hình ảnh
Buổi chụp cho chiến dịch quảng bá với nhiều góc nhìn và bối cảnh, nhiều ảnh nhất nhóm.

## Chuẩn bị cho chụp sản phẩm
- Gửi danh sách sản phẩm (số lượng mẫu, kích thước, màu) và ảnh tham khảo qua mục Tin nhắn của đơn trước buổi chụp.
- Người mẫu, stylist và trang phục cho lookbook do thương hiệu tự chuẩn bị, trừ khi đã thống nhất khác với studio.
- Sản phẩm được mang đến studio vào ngày chụp và mang về sau buổi chụp; studio không nhận lưu kho hàng mẫu.
- Ảnh bàn giao dạng file chất lượng cao trong tài khoản; thương hiệu được sử dụng cho mục đích thương mại của mình.`,
  }),
  doc({
    key: 'goi-dich-vu-bo-sung',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Dịch vụ bổ sung và chi phí ngoài gói',
    simulated:
      'Chi phí trả trực tiếp cho địa điểm ngoại cảnh là quy ước giả lập.',
    body: `## Các dịch vụ bổ sung
Tùy từng gói, khi đặt lịch bạn có thể chọn thêm:
- Retouch thêm 5 ảnh: tăng số ảnh được hậu kỳ kỹ ngoài số ảnh chỉnh sửa của gói.
- Trang điểm tự nhiên: chuyên viên trang điểm nhẹ nhàng tại studio trước giờ chụp.
- In ảnh, album mini, in album mini, bộ ảnh in chọn lọc: sản phẩm in từ ảnh thành phẩm.
- Giao ảnh nhanh: ưu tiên hậu kỳ để bàn giao sớm hơn thời gian bàn giao của gói.
Danh sách dịch vụ bổ sung khác nhau theo gói và hiển thị trên trang gói, trang đặt lịch. Giá từng dịch vụ lấy từ hệ thống khi báo giá.

## Chọn khi nào
Dịch vụ bổ sung được chọn ngay khi đặt lịch và được cộng vào tổng tiền của đơn. Sau khi đặt, đơn không tự thêm được dịch vụ; nếu muốn thay đổi, hãy nhắn studio để được tư vấn phương án.

## Chi phí ngoài đơn
- Lumora không có phụ thu ẩn: mọi khoản thu của studio đều nằm trong đơn.
- Vé vào cửa, phí chụp tại địa điểm, phí gửi xe khi chụp ngoại cảnh (nếu địa điểm thu) do khách trả trực tiếp cho địa điểm.
- Trang phục, đạo cụ riêng, chuyên viên trang điểm thuê ngoài do khách tự lo.`,
  }),
  doc({
    key: 'goi-doi-goi-sau-dat',
    category: 'chinh-sach-dat-lich',
    type: 'MANUAL',
    title: 'Muốn đổi gói hoặc thay đổi nội dung đơn sau khi đã đặt',
    body: `## Đơn đã đặt được chốt nội dung
Mỗi đơn lưu cố định gói, dịch vụ bổ sung và giá tại thời điểm đặt. Hệ thống không cho tự đổi gói hay thêm bớt dịch vụ bổ sung trên đơn đã đặt.

## Cách đổi sang gói khác
1. Đặt một đơn mới với gói bạn muốn, chọn khung giờ còn trống.
2. Hủy đơn cũ trong Đơn của tôi:
   - Đơn thanh toán sau buổi chụp: hủy trước giờ chụp không mất phí.
   - Đơn đã thanh toán ngay: số tiền được hoàn theo các mốc trong Chính sách hủy lịch; hãy nhắn studio trước khi hủy để được tư vấn nếu bạn chỉ đổi sang gói khác cùng ngày.
Nên đặt đơn mới trước rồi mới hủy đơn cũ để không mất khung giờ.

## Chỉ đổi ngày giờ
Nếu giữ nguyên gói và chỉ đổi thời gian, hãy dùng chức năng đổi lịch thay vì hủy và đặt lại.`,
  }),
  doc({
    key: 'goi-trang-phuc-makeup-trong-goi',
    category: 'dich-vu-goi-chup',
    type: 'MANUAL',
    title: 'Trang phục, phụ kiện, trang điểm và concept trong gói chụp',
    simulated: 'Phạm vi đạo cụ có sẵn là giả lập.',
    body: `## Gói chụp bao gồm
- Thời gian chụp với nhiếp ảnh gia phụ trách và không gian, thiết bị, ánh sáng của studio (hoặc tại địa điểm bạn chọn).
- Đạo cụ cơ bản có sẵn tại studio.
- Hậu kỳ và bàn giao ảnh theo số lượng của gói.
- Tư vấn concept và trang phục qua tin nhắn trước buổi chụp.

## Gói chụp không bao gồm
- Trang phục: khách tự chuẩn bị; Lumora không cho thuê trang phục.
- Trang điểm và làm tóc: không có trong gói, trừ khi bạn chọn dịch vụ bổ sung Trang điểm tự nhiên (với gói có dịch vụ này).
- Đạo cụ riêng theo ý tưởng, hoa tươi, bánh, bóng bay trang trí.

## Concept
Concept được thống nhất trước buổi chụp dựa trên gói, ảnh tham khảo bạn gửi và điều kiện thực tế. Các gói concept và editorial có nhiều thời gian chuẩn bị bối cảnh hơn gói cơ bản.`,
  }),
];
