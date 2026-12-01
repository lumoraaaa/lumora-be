/**
 * Builds knowledge documents from content Lumora already shows customers.
 * Pure functions: used by KnowledgeSyncService and prisma/seed-knowledge.ts.
 *
 * Nothing here is invented. Each document is either data from the database
 * (StudioSettings, published packages, published articles) or text copied
 * verbatim from a
 * customer-facing page; the comment on each page entry names the component
 * that renders it, so both stay in sync when the copy changes.
 */
import { readTiers } from '../../bookings/cancellation-policy.js';
import { foldVietnamese } from './normalize.js';

export type WebsiteKnowledgeDocument = {
  sourceRef: string;
  sourceType: 'WEBSITE_PAGE' | 'STUDIO_SETTINGS' | 'ARTICLE';
  categorySlug: string;
  title: string;
  content: string;
  sourceUrl: string | null;
  sourcePublic: boolean;
};

type StudioInput = {
  name?: string | null;
  tagline?: string | null;
  introduction?: string | null;
  address?: string | null;
  branches?: unknown;
  serviceAreas?: string[] | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  openingHours?: unknown;
  paymentPolicy?: string | null;
  reschedulePolicy?: string | null;
  rescheduleCutoffHours?: number | null;
  cancellationPolicy?: string | null;
  cancellationTiers?: unknown;
};

export type PackageInput = {
  slug: string;
  name: string;
  summary: string | null;
  description: string | null;
  durationMinutes: number;
  deliveredPhotoCount: number;
  editedPhotoCount: number;
  deliveryDays: number | null;
  styleTags: string[];
  category: { slug: string; name: string };
  addOns: { name: string; description: string | null }[];
};

type ArticleNode = {
  type: string;
  text?: string;
  attrs?: { level?: number };
  content?: ArticleNode[];
};

export type ArticleInput = {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content: unknown;
};

const WEEK: [string, string][] = [
  ['monday', 'Thứ Hai'],
  ['tuesday', 'Thứ Ba'],
  ['wednesday', 'Thứ Tư'],
  ['thursday', 'Thứ Năm'],
  ['friday', 'Thứ Sáu'],
  ['saturday', 'Thứ Bảy'],
  ['sunday', 'Chủ nhật'],
];

const clean = (value: string | null | undefined) =>
  value?.replace(/\s+/g, ' ').trim() || null;

/** Studio facts and the policy texts the admin configured in /admin/settings. */
export function studioDocuments(
  studio: StudioInput,
): WebsiteKnowledgeDocument[] {
  const name = clean(studio.name) ?? 'Lumora';
  const docs: WebsiteKnowledgeDocument[] = [];
  const hours =
    studio.openingHours &&
    typeof studio.openingHours === 'object' &&
    !Array.isArray(studio.openingHours)
      ? (studio.openingHours as Record<string, unknown>)
      : null;
  const info: string[] = [];
  if (clean(studio.tagline)) info.push(clean(studio.tagline)!);
  if (clean(studio.introduction)) info.push(clean(studio.introduction)!);
  const contact: string[] = [];
  if (clean(studio.address))
    contact.push(`- Địa chỉ cơ sở chính: ${clean(studio.address)}`);
  for (const branch of studioBranches(studio.branches))
    contact.push(`- Địa chỉ chi nhánh ${branch.name}: ${branch.address}`);
  if (studio.serviceAreas?.length)
    contact.push(`- Khu vực phục vụ: ${studio.serviceAreas.join(', ')}`);
  if (clean(studio.contactPhone))
    contact.push(`- Điện thoại: ${clean(studio.contactPhone)}`);
  if (clean(studio.contactEmail))
    contact.push(`- Email: ${clean(studio.contactEmail)}`);
  const hourLines = hours
    ? WEEK.map(([key, label]) => {
        const value = hours[key];
        return `- ${label}: ${typeof value === 'string' && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(value) ? value.replace('-', '–') : 'nghỉ'}`;
      })
    : [];
  if (info.length || contact.length || hourLines.length)
    docs.push({
      sourceRef: 'studio:info',
      sourceType: 'STUDIO_SETTINGS',
      categorySlug: 'thong-tin-studio',
      title: `Thông tin studio ${name}`,
      content: [
        `# Thông tin studio ${name}`,
        info.join('\n\n'),
        contact.length
          ? `## Địa chỉ, chi nhánh, liên hệ và khu vực phục vụ\n\n${contact.join('\n')}`
          : '',
        hourLines.length ? `## Giờ mở cửa\n\n${hourLines.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      sourceUrl: '/',
      sourcePublic: true,
    });
  if (clean(studio.paymentPolicy))
    docs.push({
      sourceRef: 'studio:payment-policy',
      sourceType: 'STUDIO_SETTINGS',
      categorySlug: 'chinh-sach-thanh-toan',
      title: 'Chính sách thanh toán',
      content: `# Chính sách thanh toán\n\n${clean(studio.paymentPolicy)}`,
      sourceUrl: null,
      sourcePublic: false,
    });
  const cutoff = studio.rescheduleCutoffHours ?? 0;
  if (clean(studio.reschedulePolicy) || cutoff > 0)
    docs.push({
      sourceRef: 'studio:reschedule-policy',
      sourceType: 'STUDIO_SETTINGS',
      categorySlug: 'chinh-sach-doi-huy',
      title: 'Chính sách đổi lịch',
      content: [
        '# Chính sách đổi lịch',
        clean(studio.reschedulePolicy) ?? '',
        cutoff > 0
          ? `Yêu cầu đổi lịch cần được gửi trước giờ chụp ít nhất ${cutoff} giờ; giờ mới cũng phải cách thời điểm gửi yêu cầu ít nhất ${cutoff} giờ.`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      sourceUrl: null,
      sourcePublic: false,
    });
  if (clean(studio.cancellationPolicy))
    docs.push({
      sourceRef: 'studio:cancellation-policy',
      sourceType: 'STUDIO_SETTINGS',
      categorySlug: 'chinh-sach-doi-huy',
      title: 'Chính sách hủy lịch',
      content: [
        '# Chính sách hủy lịch',
        clean(studio.cancellationPolicy)!,
        `## Mốc hoàn tiền khi hủy đơn đã thanh toán ngay\n\n${cancellationTierLines(studio.cancellationTiers).join('\n')}`,
      ].join('\n\n'),
      sourceUrl: null,
      sourcePublic: false,
    });
  return docs;
}

function studioBranches(value: unknown): { name: string; address: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const branch = item as { name?: unknown; address?: unknown };
    const name = typeof branch.name === 'string' ? clean(branch.name) : null;
    const address =
      typeof branch.address === 'string' ? clean(branch.address) : null;
    return name && address ? [{ name, address }] : [];
  });
}

/** The refund tiers the booking service applies (same fallback as bookings). */
function cancellationTierLines(value: unknown): string[] {
  return readTiers(value).map((tier, index, tiers) => {
    const upper = index > 0 ? tiers[index - 1].minHoursBefore : null;
    const when =
      upper === null
        ? `Hủy trước giờ chụp từ ${tier.minHoursBefore} giờ trở lên`
        : tier.minHoursBefore === 0
          ? `Hủy trong vòng ${upper} giờ trước giờ chụp`
          : `Hủy trước giờ chụp từ ${tier.minHoursBefore} đến dưới ${upper} giờ`;
    return `- ${when}: hoàn ${tier.refundPercent}% số tiền đã thanh toán${tier.refundPercent < 100 ? `, phí hủy ${100 - tier.refundPercent}%` : ''}.`;
  });
}

const minutes = (value: number) =>
  value % 60 === 0
    ? `${value / 60} giờ`
    : value > 60
      ? `${Math.floor(value / 60)} giờ ${value % 60} phút`
      : `${value} phút`;

/**
 * One document per published package (/services/:slug): the facts shown on
 * the package page except the price, which tools read live.
 */
export function packageDocuments(
  packages: PackageInput[],
): WebsiteKnowledgeDocument[] {
  return packages.map((item) => {
    const about = [clean(item.summary), clean(item.description)]
      .filter((text, index, all): text is string =>
        Boolean(text && all.indexOf(text) === index),
      )
      .join('\n\n');
    const facts = [
      `- Danh mục: ${item.category.name}`,
      `- Thời lượng buổi chụp: ${minutes(item.durationMinutes)}`,
      `- Ảnh bàn giao: ${item.deliveredPhotoCount} ảnh`,
      `- Ảnh chỉnh sửa (retouch theo lựa chọn của bạn): ${item.editedPhotoCount} ảnh`,
      item.deliveryDays
        ? `- Thời gian bàn giao: trong ${item.deliveryDays} ngày sau buổi chụp`
        : null,
      item.styleTags.length
        ? `- Phong cách: ${item.styleTags.join(', ')}`
        : null,
      item.addOns.length
        ? `- Dịch vụ bổ sung có thể chọn khi đặt lịch: ${item.addOns.map((addOn) => addOn.name).join(', ')}`
        : null,
      '- Giá gói và giá dịch vụ bổ sung: xem trên trang gói hoặc hỏi báo giá; giá luôn lấy trực tiếp từ hệ thống tại thời điểm đặt.',
    ].filter(Boolean);
    return {
      sourceRef: `package:${item.slug}`,
      sourceType: 'WEBSITE_PAGE' as const,
      categorySlug: 'dich-vu-goi-chup',
      title: `Gói ${item.name} (${item.category.name})`,
      content: [
        `# Gói ${item.name} — ${item.category.name}`,
        about,
        `## Thông tin gói ${item.name}\n\n${facts.join('\n')}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
      sourceUrl: `/services/${item.slug}`,
      sourcePublic: true,
    };
  });
}

/** TipTap JSON (article editor) to Markdown, keeping headings and lists. */
export function articleMarkdown(content: unknown): string {
  const doc = content as ArticleNode | null;
  if (!doc || typeof doc !== 'object') return '';
  const inline = (node: ArticleNode): string =>
    node.type === 'text'
      ? (node.text ?? '')
      : node.type === 'hardBreak'
        ? '\n'
        : (node.content ?? []).map(inline).join('');
  const block = (node: ArticleNode, depth = 0): string[] => {
    switch (node.type) {
      case 'heading':
        return [
          `${'#'.repeat(Math.min(6, Math.max(2, node.attrs?.level ?? 2)))} ${inline(node).trim()}`,
        ];
      case 'paragraph': {
        const text = inline(node).trim();
        return text ? [text] : [];
      }
      case 'bulletList':
      case 'orderedList':
        return [
          (node.content ?? [])
            .map((item, index) => {
              const [first = '', ...rest] = (item.content ?? []).flatMap(
                (child) => block(child, depth + 1),
              );
              const marker =
                node.type === 'orderedList' ? `${index + 1}. ` : '- ';
              return [`${'  '.repeat(depth)}${marker}${first}`, ...rest].join(
                '\n',
              );
            })
            .join('\n'),
        ];
      case 'blockquote':
        return (node.content ?? [])
          .flatMap((child) => block(child, depth))
          .map((line) => `> ${line}`);
      case 'codeBlock':
        return [inline(node)];
      case 'doc':
        return (node.content ?? []).flatMap((child) => block(child, depth));
      default:
        return [];
    }
  };
  return block(doc).join('\n\n');
}

function articleCategory(title: string) {
  const folded = foldVietnamese(title);
  if (/chuan bi|truoc buoi chup/.test(folded)) return 'chuan-bi';
  if (/trang phuc|concept|phong cach|mac gi/.test(folded))
    return 'trang-phuc-concept';
  if (/quy trinh|cac buoc/.test(folded)) return 'quy-trinh-chup';
  return 'huong-dan-khac';
}

/** Published blog articles (/blog/:slug). */
export function articleDocuments(
  articles: ArticleInput[],
): WebsiteKnowledgeDocument[] {
  return articles.map((article) => ({
    sourceRef: `article:${article.id}`,
    sourceType: 'ARTICLE' as const,
    categorySlug: articleCategory(article.title),
    title: article.title,
    content: [
      `# ${article.title}`,
      clean(article.excerpt) ?? '',
      articleMarkdown(article.content),
    ]
      .filter(Boolean)
      .join('\n\n'),
    sourceUrl: `/blog/${article.slug}`,
    sourcePublic: true,
  }));
}

/**
 * Customer-facing copy that lives in frontend components, copied verbatim.
 * Update these when the page text changes.
 */
export const WEBSITE_PAGE_DOCUMENTS: WebsiteKnowledgeDocument[] = [
  {
    // frontend/components/landing/landing-page.tsx — process steps under the hero.
    sourceRef: 'page:home-process',
    sourceType: 'WEBSITE_PAGE',
    categorySlug: 'quy-trinh-chup',
    title: 'Quy trình đặt lịch và chụp ảnh tại Lumora',
    content: [
      '# Quy trình đặt lịch và chụp ảnh tại Lumora',
      '1. Chọn gói — Tìm trải nghiệm phù hợp với bạn',
      '2. Chọn ngày — Dành một khoảng thời gian cho buổi chụp',
      '3. Chụp ảnh — Thoải mái thể hiện theo cách của mình',
      '4. Nhận ảnh — Chọn và lưu giữ khung hình yêu thích',
    ].join('\n'),
    sourceUrl: '/',
    sourcePublic: true,
  },
  {
    // frontend/components/landing/landing-page.tsx — Commitments ("Ba điều Lumora giữ").
    sourceRef: 'page:home-commitments',
    sourceType: 'WEBSITE_PAGE',
    categorySlug: 'thong-tin-studio',
    title: 'Cam kết của Lumora',
    content: [
      '# Cam kết của Lumora',
      '## Chọn gói phù hợp',
      'Thời lượng, số ảnh và chi phí được thể hiện cùng mỗi gói để bạn dễ cân nhắc.',
      '## Dành thời gian cho bạn',
      'Chọn ngày chụp phù hợp và chia sẻ những điều bạn mong muốn ở bộ ảnh.',
      '## Giữ trọn cảm xúc',
      'Từ lúc chuẩn bị đến khi chọn ảnh, điều quan trọng nhất vẫn là câu chuyện của bạn.',
    ].join('\n\n'),
    sourceUrl: '/#cam-ket',
    sourcePublic: true,
  },
  {
    // frontend/components/landing/landing-page.tsx — "Về Lumora" and "Khu vực phục vụ".
    sourceRef: 'page:home-about',
    sourceType: 'WEBSITE_PAGE',
    categorySlug: 'thong-tin-studio',
    title: 'Về Lumora',
    content: [
      '# Về Lumora',
      'Lumora studio kể chuyện bằng ánh sáng.',
      'Chúng tôi yêu những biểu cảm tự nhiên, cử chỉ gần gũi và ánh sáng khiến bạn muốn nhìn lại thật lâu. Mỗi buổi chụp bắt đầu từ câu chuyện của riêng bạn.',
      '## Địa điểm chụp',
      'Chia sẻ địa điểm bạn mong muốn khi đặt lịch để Lumora chuẩn bị phù hợp.',
    ].join('\n\n'),
    sourceUrl: '/',
    sourcePublic: true,
  },
  {
    // frontend/components/package-detail.tsx — steps on every package page.
    sourceRef: 'page:package-steps',
    sourceType: 'WEBSITE_PAGE',
    categorySlug: 'quy-trinh-chup',
    title: 'Các bước của một buổi chụp',
    content: [
      '# Các bước của một buổi chụp',
      '## Cùng lên ý tưởng',
      'Trao đổi concept, trang phục và mong muốn trước buổi chụp.',
      '## Thả lỏng trước ống kính',
      'Nhiếp ảnh gia hướng dẫn nhẹ nhàng để bạn tự nhiên nhất.',
      '## Giữ lại điều đẹp nhất',
      'Ảnh được chọn lọc, chỉnh sửa và trả trong tài khoản.',
    ].join('\n\n'),
    sourceUrl: '/services',
    sourcePublic: true,
  },
  {
    // frontend/components/customer-booking-page.tsx — note beside the booking summary.
    sourceRef: 'page:booking-confirmation',
    sourceType: 'WEBSITE_PAGE',
    categorySlug: 'chinh-sach-dat-lich',
    title: 'Xác nhận lịch hẹn và hướng dẫn thanh toán',
    content: [
      '# Xác nhận lịch hẹn và hướng dẫn thanh toán',
      'Khi đặt lịch, bạn chọn một trong hai cách thanh toán. Không có đặt cọc.',
      '## Thanh toán ngay',
      'Chuyển khoản toàn bộ giá gói bằng mã QR ngay sau khi đặt. Lumora giữ khung giờ cho bạn trong 30 phút; thanh toán xong thì lịch được xác nhận. Quá 30 phút chưa thanh toán, đơn tự hủy và khung giờ được nhả cho khách khác.',
      '## Thanh toán sau buổi chụp',
      'Lịch được xác nhận ngay. Sau khi chụp xong, studio hoặc nhiếp ảnh gia mở mã QR để bạn chuyển khoản toàn bộ, hoặc bạn trả tiền mặt tại studio.',
    ].join('\n\n'),
    sourceUrl: '/booking',
    sourcePublic: true,
  },
  {
    // frontend/components/customer-booking-detail.tsx — nextStepCopy (account area).
    sourceRef: 'page:booking-next-steps',
    sourceType: 'WEBSITE_PAGE',
    categorySlug: 'chinh-sua-ban-giao',
    title: 'Sau khi đặt lịch: thanh toán, chọn ảnh và nhận ảnh',
    content: [
      '# Sau khi đặt lịch: thanh toán, chọn ảnh và nhận ảnh',
      '## Lịch chụp đã được xác nhận',
      'Bạn có thể nhắn cho studio về trang phục, địa điểm hoặc ý tưởng trong mục Tin nhắn.',
      '## Chờ thanh toán',
      'Nếu bạn chọn thanh toán ngay, quét mã QR trong mục Thanh toán trước khi hết 30 phút giữ lịch.',
      '## Buổi chụp đã hoàn tất',
      'Nếu bạn chọn thanh toán sau buổi chụp, studio hoặc nhiếp ảnh gia sẽ mở mã QR trong mục Thanh toán để bạn chuyển khoản toàn bộ giá đã chốt.',
      '## Ảnh preview đã sẵn sàng',
      'Chọn những tấm bạn muốn hậu kỳ trong mục Ảnh & trao đổi bên dưới.',
      '## Nhiếp ảnh gia đang hậu kỳ',
      'Lumora sẽ báo cho bạn ngay khi ảnh thành phẩm sẵn sàng.',
      '## Ảnh thành phẩm đã được bàn giao',
      'Xem từng ảnh, yêu cầu chỉnh sửa nếu cần hoặc duyệt để hoàn tất.',
    ].join('\n\n'),
    sourceUrl: '/account/bookings',
    sourcePublic: false,
  },
  {
    // Shown in the booking detail ("Chính sách") of every new booking;
    // refunds follow the studio cancellation tiers for prepaid bookings.
    sourceRef: 'page:booking-cancellation',
    sourceType: 'WEBSITE_PAGE',
    categorySlug: 'chinh-sach-doi-huy',
    title: 'Hủy lịch hẹn',
    content: [
      '# Hủy lịch hẹn',
      'Đơn thanh toán sau buổi chụp: hủy trước giờ chụp không phát sinh phí.',
      'Đơn đã thanh toán ngay: số tiền được hoàn theo các mốc trong Chính sách hủy lịch của studio, tính theo thời gian còn lại trước buổi chụp. Studio chủ động hủy thì hoàn 100%.',
    ].join('\n\n'),
    sourceUrl: '/account/bookings',
    sourcePublic: false,
  },
];

/** Everything the website sync manages, keyed by `sourceRef`. */
export function websiteKnowledge(input: {
  studio: StudioInput | null;
  articles: ArticleInput[];
  packages?: PackageInput[];
}): WebsiteKnowledgeDocument[] {
  return [
    ...(input.studio ? studioDocuments(input.studio) : []),
    ...packageDocuments(input.packages ?? []),
    ...articleDocuments(input.articles),
    ...WEBSITE_PAGE_DOCUMENTS,
  ];
}
