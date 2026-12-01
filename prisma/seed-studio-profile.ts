/**
 * Hoàn thiện hồ sơ studio demo trong /admin/settings: giới thiệu, cơ sở chính,
 * chi nhánh, khu vực phục vụ, liên hệ, chính sách đổi/hủy và liên kết mạng
 * xã hội ở chân trang.
 *
 * Dữ liệu là GIẢ LẬP cho môi trường demo (tên, địa chỉ, số điện thoại, tài
 * khoản mạng xã hội không thuộc doanh nghiệp có thật). Chỉ điền những trường
 * đang trống hoặc còn nội dung mặc định của seed: giá trị admin đã chỉnh được
 * giữ nguyên. Chạy lại không thay đổi gì thêm.
 *
 *   pnpm db:seed:studio
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../src/generated/prisma/client.js';
import { DEFAULT_CANCELLATION_TIERS } from '../src/modules/bookings/cancellation-policy.js';
import { defaultWebsiteGlobal } from '../src/modules/website/website.service.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Thiếu DATABASE_URL.');
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

const SEED_INTRODUCTIONS = [
  'Những bức ảnh chân dung và gia đình được tạo nên từ ánh sáng, sự gần gũi và những khoảnh khắc rất riêng.',
  'Dịch vụ chụp ảnh chân dung, gia đình và sự kiện tại Lumora.',
];

export const STUDIO_PROFILE = {
  introduction:
    'Lumora là studio chụp ảnh tại TP. Hồ Chí Minh, chuyên chân dung, gia đình, mẹ và bé, ảnh cưới, kỷ yếu, sự kiện và ảnh sản phẩm. Chúng tôi theo đuổi phong cách ánh sáng tự nhiên, màu ảnh trong và ấm, ưu tiên biểu cảm thật thay vì tạo dáng gượng ép. Mỗi buổi chụp bắt đầu từ việc lắng nghe câu chuyện của bạn; ảnh được chọn lọc, hậu kỳ và bàn giao trực tuyến ngay trong tài khoản Lumora.',
  address: '46 Trần Quốc Thảo, Phường Xuân Hòa, TP. Hồ Chí Minh',
  branches: [
    {
      id: '7d0f3c1e-8a52-4c6b-9f1d-2b6e5a4c3d01',
      name: 'Lumora Thảo Điền',
      address: '21 Đường số 44, Phường An Khánh, TP. Hồ Chí Minh',
    },
    {
      id: '7d0f3c1e-8a52-4c6b-9f1d-2b6e5a4c3d02',
      name: 'Lumora Gò Vấp',
      address: '360 Phan Huy Ích, Phường An Hội Tây, TP. Hồ Chí Minh',
    },
  ],
  serviceAreas: [
    'Trung tâm TP.HCM',
    'Thủ Đức',
    'Gò Vấp',
    'Phú Nhuận',
    'Bình Thạnh',
    'Tân Bình',
    'Nam Sài Gòn',
  ],
  contactEmail: 'hello@lumora.kdigital.vn',
  contactPhone: '028 3622 2026',
  bookingBufferMinutes: 30,
  rescheduleCutoffHours: 24,
  reschedulePolicy:
    'Bạn có thể gửi yêu cầu đổi lịch trong mục Đơn của tôi, kèm thời gian mới và lý do. Lịch cũ vẫn được giữ cho tới khi studio duyệt; nếu khung giờ mới đã kín, studio sẽ báo để bạn chọn thời gian khác. Đơn chọn thanh toán ngay chỉ đổi lịch được sau khi đã thanh toán. Đổi lịch không phát sinh phí.',
  cancellationPolicy:
    'Bạn có thể hủy lịch trong mục Đơn của tôi trước giờ chụp và cần ghi lý do. Đơn thanh toán sau buổi chụp: hủy trước giờ chụp không mất phí. Đơn đã thanh toán ngay: số tiền được hoàn theo các mốc bên dưới, tính theo thời gian còn lại trước giờ chụp; khoản hoàn được chuyển về tài khoản ngân hàng bạn nhập khi hủy. Nếu studio phải hủy vì lý do từ phía studio, bạn được hoàn 100%.',
  social: [
    {
      label: 'Facebook',
      href: 'https://www.facebook.com/lumora.studio.demo',
    },
    {
      label: 'Instagram',
      href: 'https://www.instagram.com/lumora.studio.demo',
    },
    { label: 'TikTok', href: 'https://www.tiktok.com/@lumora.studio.demo' },
  ],
};

const blank = (value: string | null | undefined) => !value?.trim();

try {
  const studio = await prisma.studioSettings.findUnique({
    where: { id: 'lumora' },
  });
  if (!studio)
    throw new Error('Thiếu StudioSettings. Chạy pnpm db:seed trước.');
  const data: Prisma.StudioSettingsUpdateInput = {};
  const filled: string[] = [];
  const set = <K extends keyof Prisma.StudioSettingsUpdateInput>(
    key: K,
    value: Prisma.StudioSettingsUpdateInput[K],
  ) => {
    data[key] = value;
    filled.push(String(key));
  };

  if (
    blank(studio.introduction) ||
    SEED_INTRODUCTIONS.includes(studio.introduction!.trim())
  )
    set('introduction', STUDIO_PROFILE.introduction);
  if (blank(studio.address)) set('address', STUDIO_PROFILE.address);
  if (!Array.isArray(studio.branches) || studio.branches.length === 0)
    set('branches', STUDIO_PROFILE.branches);
  if (
    studio.serviceAreas.length === 0 ||
    (studio.serviceAreas.length === 1 &&
      studio.serviceAreas[0] === 'TP. Hồ Chí Minh')
  )
    set('serviceAreas', STUDIO_PROFILE.serviceAreas);
  if (blank(studio.contactEmail))
    set('contactEmail', STUDIO_PROFILE.contactEmail);
  if (blank(studio.contactPhone))
    set('contactPhone', STUDIO_PROFILE.contactPhone);
  if (studio.bookingBufferMinutes === 0)
    set('bookingBufferMinutes', STUDIO_PROFILE.bookingBufferMinutes);
  if (studio.rescheduleCutoffHours === 0)
    set('rescheduleCutoffHours', STUDIO_PROFILE.rescheduleCutoffHours);
  if (blank(studio.reschedulePolicy))
    set('reschedulePolicy', STUDIO_PROFILE.reschedulePolicy);
  if (blank(studio.cancellationPolicy))
    set('cancellationPolicy', STUDIO_PROFILE.cancellationPolicy);
  if (studio.cancellationTiers === null)
    set(
      'cancellationTiers',
      DEFAULT_CANCELLATION_TIERS as unknown as Prisma.InputJsonValue,
    );

  const footer =
    (studio.websiteFooterLinks as
      typeof defaultWebsiteGlobal.footerLinks | null) ??
    defaultWebsiteGlobal.footerLinks;
  if (!footer.social?.length)
    set('websiteFooterLinks', {
      ...footer,
      social: STUDIO_PROFILE.social,
    } as Prisma.InputJsonValue);

  if (filled.length)
    await prisma.studioSettings.update({ where: { id: 'lumora' }, data });
  console.log(
    filled.length
      ? `Hồ sơ studio: đã điền ${filled.join(', ')}.`
      : 'Hồ sơ studio: không có trường nào cần điền (giữ nguyên dữ liệu hiện có).',
  );
} finally {
  await prisma.$disconnect();
}
