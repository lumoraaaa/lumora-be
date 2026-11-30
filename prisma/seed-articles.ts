import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

if (process.env.NODE_ENV === 'production')
  throw new Error('Article demo seed is for local development only.');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const bucket = process.env.STORAGE_S3_BUCKET ?? 'lumora-portfolio';
const storage = new S3Client({
  endpoint: process.env.STORAGE_S3_ENDPOINT ?? 'http://localhost:9000',
  region: process.env.STORAGE_S3_REGION ?? 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.STORAGE_S3_ACCESS_KEY ?? 'lumora_local',
    secretAccessKey: process.env.STORAGE_S3_SECRET_KEY ?? 'lumora_local_secret',
  },
});

const stories = [
  {
    slug: 'demo-anh-sang-va-cau-chuyen-cua-ban',
    title: 'Ánh sáng kể câu chuyện của bạn như thế nào?',
    excerpt:
      'Một buổi chụp đáng nhớ bắt đầu từ sự thoải mái và nguồn sáng phù hợp với chính bạn.',
    cover: 'ai-portrait-ivory.jpg',
    inline: 'ai-studio-bts.jpg',
    sections: [
      {
        title: 'Bắt đầu từ cảm xúc',
        text: 'Ở Lumora, chúng tôi bắt đầu bằng câu chuyện bạn muốn giữ lại: một cột mốc, một người thương hoặc phiên bản chân thật của bản thân. Khi có thời gian làm quen với không gian, những biểu cảm tự nhiên sẽ xuất hiện.',
      },
      {
        title: 'Ánh sáng tạo chiều sâu',
        text: 'Ánh sáng mềm giúp khuôn mặt dịu hơn và giữ được chất liệu da. Ánh sáng có hướng làm nổi bật đường nét, tạo cảm giác giàu chiều sâu. Không có công thức cố định cho mọi người; lựa chọn tốt nhất là lựa chọn tôn lên cá tính của bạn.',
      },
      {
        title: 'Một buổi chụp thuộc về bạn',
        text: 'Hãy mang theo trang phục bạn thấy tự tin, một vài món đồ có ý nghĩa và tâm trạng sẵn sàng trải nghiệm. Ảnh đẹp giúp bạn nhận ra điều đáng quý trong chính khoảnh khắc đang sống.',
      },
    ],
  },
  {
    slug: 'demo-chup-anh-gia-dinh-tu-nhien',
    title: 'Ghi lại gia đình qua những khoảnh khắc thật',
    excerpt:
      'Để cả nhà thoải mái trước máy ảnh, hãy để buổi chụp giống một khoảng thời gian bên nhau.',
    cover: 'ai-family-warm.jpg',
    inline: 'web-family-playful.jpg',
    sections: [
      {
        title: 'Đừng cố để mọi thứ hoàn hảo',
        text: 'Trẻ nhỏ có thể chạy quanh, người lớn có thể bật cười khi chưa kịp nhìn vào ống kính. Những điều ấy không làm hỏng buổi chụp. Chúng thường trở thành phần đáng nhớ nhất của bộ ảnh gia đình.',
      },
      {
        title: 'Chọn một nhịp độ phù hợp',
        text: 'Một buổi chụp gia đình cần có khoảng nghỉ. Chúng tôi dành thời gian để trẻ làm quen với không gian và để người lớn không phải liên tục nhìn đồng hồ. Với trẻ nhỏ, hãy ưu tiên khung giờ sau khi bé ngủ đủ.',
      },
      {
        title: 'Những bức ảnh để cùng xem lại',
        text: 'Sau nhiều năm, điều ta nhớ không chỉ là bộ trang phục hay phông nền. Đó là cách cả nhà đứng cạnh nhau, ánh mắt của cha mẹ và tiếng cười của con trong một buổi chiều bình thường.',
      },
    ],
  },
  {
    slug: 'demo-chuan-bi-buoi-chup-chan-dung',
    title: 'Chuẩn bị gì cho buổi chụp chân dung đầu tiên?',
    excerpt:
      'Trang phục, màu sắc và vài lưu ý nhỏ giúp bạn bước vào buổi chụp với tâm thế tự tin.',
    cover: 'ai-brand-founder.jpg',
    inline: 'web-portrait-monochrome.jpg',
    sections: [
      {
        title: 'Chọn trang phục đúng với bạn',
        text: 'Trang phục nên vừa vặn và khiến bạn có thể cử động tự nhiên. Màu trung tính dễ kết hợp với nhiều bối cảnh, còn một màu nhấn có thể thể hiện rõ cá tính. Nếu chưa chắc, hãy mang theo hai đến ba phương án.',
      },
      {
        title: 'Chuẩn bị vừa đủ',
        text: 'Ngủ đủ và uống nước là hai việc nhỏ mang lại khác biệt lớn. Bạn không cần luyện trước hàng chục kiểu tạo dáng; buổi chụp sẽ có hướng dẫn từng bước. Hãy chia sẻ trước mục đích sử dụng ảnh để studio chọn bố cục phù hợp.',
      },
      {
        title: 'Hãy để mình được tự nhiên',
        text: 'Ống kính có thể khiến bất kỳ ai ngại ngùng lúc đầu. Chúng tôi sẽ bắt đầu với những khung hình đơn giản, nói chuyện và điều chỉnh theo nhịp của bạn. Tấm chân dung tốt nhất là tấm ảnh khiến bạn nhận ra chính mình.',
      },
    ],
  },
] as const;

const paragraph = (value: string) => ({
  type: 'paragraph',
  content: [{ type: 'text', text: value }],
});

async function uploadImage(articleId: string, slug: string, fileName: string) {
  const data = await readFile(
    new URL(`./seed-assets/${fileName}`, import.meta.url),
  );
  const objectKey = `articles/seed/${slug}/${fileName}`;
  await storage.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      Body: data,
      ContentType: 'image/jpeg',
      ContentLength: data.length,
    }),
  );
  return prisma.articleAsset.create({
    data: {
      articleId,
      objectKey,
      originalName: fileName,
      contentType: 'image/jpeg',
      sizeBytes: data.length,
      status: 'READY',
      uploadExpiresAt: new Date(),
    },
  });
}

async function main() {
  const admin = process.env.SEED_ARTICLES_ADMIN_EMAIL
    ? await prisma.user.findUnique({
        where: { email: process.env.SEED_ARTICLES_ADMIN_EMAIL.toLowerCase() },
      })
    : await prisma.user.findFirst({
        where: { role: 'ADMIN' },
        orderBy: { createdAt: 'asc' },
      });
  if (!admin || admin.role !== 'ADMIN')
    throw new Error(
      'Create an admin with pnpm db:seed before seeding articles.',
    );
  try {
    await storage.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await storage.send(new CreateBucketCommand({ Bucket: bucket }));
  }
  let created = 0;
  for (const story of stories) {
    if (await prisma.article.findUnique({ where: { slug: story.slug } }))
      continue;
    const article = await prisma.article.create({
      data: {
        authorId: admin.id,
        slug: story.slug,
        title: story.title,
        excerpt: story.excerpt,
        content: {
          type: 'doc',
          content: [paragraph('Đang chuẩn bị nội dung.')],
        },
      },
    });
    try {
      const cover = await uploadImage(article.id, story.slug, story.cover);
      const inline = await uploadImage(article.id, story.slug, story.inline);
      const content = story.sections.flatMap((section, index) => [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: section.title }],
        },
        paragraph(section.text),
        ...(index === 0
          ? [
              {
                type: 'image',
                attrs: {
                  src: `article-asset:${inline.id}`,
                  alt: section.title,
                },
              },
            ]
          : []),
      ]);
      await prisma.article.update({
        where: { id: article.id },
        data: {
          content: { type: 'doc', content },
          coverAssetId: cover.id,
          status: 'PUBLISHED',
          publishedAt: new Date(),
        },
      });
      created++;
    } catch (error) {
      await prisma.article.delete({ where: { id: article.id } });
      throw error;
    }
  }
  console.info(
    `Article seed completed: ${created} new articles, ${stories.length} samples available.`,
  );
}

try {
  await main();
} finally {
  storage.destroy();
  await prisma.$disconnect();
}
