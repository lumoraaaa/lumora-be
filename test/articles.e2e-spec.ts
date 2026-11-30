import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Server as HttpServer } from 'node:http';
import { AppModule } from '../src/app.module.js';
import { AuthRateLimitService } from '../src/modules/auth/auth-rate-limit.service.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { PrismaService } from '../src/modules/database/prisma.service.js';
import { PortfolioStorageService } from '../src/modules/portfolio/portfolio-storage.service.js';

describe('Articles workflow (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const slug = `article-test-${suffix}`;
  const adminEmail = `article-admin-${suffix}@example.test`;
  const customerEmail = `article-customer-${suffix}@example.test`;
  const password = 'ArticleTestPassword2026!';
  let articleId = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);
    vi.spyOn(app.get(AuthRateLimitService), 'check').mockResolvedValue();
    for (const [email, role] of [
      [adminEmail, 'ADMIN'],
      [customerEmail, 'CUSTOMER'],
    ] as const) {
      await prisma.user.create({
        data: {
          email,
          name: role,
          role,
          passwordHash: await hashPassword(password),
        },
      });
    }
  });

  afterAll(async () => {
    if (articleId) {
      const assets = await prisma.articleAsset.findMany({
        where: { articleId },
        select: { objectKey: true },
      });
      await Promise.all(
        assets.map((asset) =>
          app
            .get(PortfolioStorageService)
            .remove(asset.objectKey)
            .catch(() => undefined),
        ),
      );
      await prisma.article.deleteMany({ where: { id: articleId } });
    }
    await prisma.user.deleteMany({
      where: { email: { in: [adminEmail, customerEmail] } },
    });
    await app.close();
  });

  it('keeps drafts private, validates content and images, and enforces admin rights', async () => {
    const server = app.getHttpServer();
    const admin = request.agent(server);
    const customer = request.agent(server);
    await admin
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password })
      .expect(200);
    await customer
      .post('/api/v1/auth/login')
      .send({ email: customerEmail, password })
      .expect(200);
    await customer
      .post('/api/v1/admin/articles')
      .send({ slug, title: 'Sai quyền' })
      .expect(403);

    const created = await admin
      .post('/api/v1/admin/articles')
      .send({ slug, title: 'Câu chuyện ánh sáng' })
      .expect(201);
    articleId = created.body.id;
    await request(server).get(`/api/v1/articles/${slug}`).expect(404);
    expect(
      (await request(server).get(`/api/v1/articles?q=${slug}`).expect(200)).body
        .total,
    ).toBe(0);
    await admin
      .patch(`/api/v1/admin/articles/${articleId}/status`)
      .send({ status: 'PUBLISHED' })
      .expect(400);
    await admin
      .patch(`/api/v1/admin/articles/${articleId}`)
      .send({
        content: {
          type: 'doc',
          content: [{ type: 'image', attrs: { src: 'javascript:alert(1)' } }],
        },
      })
      .expect(400);
    await admin
      .patch(`/api/v1/admin/articles/${articleId}`)
      .send({
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'heading', attrs: { level: 2 }, content: [] }],
            },
          ],
        },
      })
      .expect(400);
    await admin
      .patch(`/api/v1/admin/articles/${articleId}`)
      .send({
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Đọc tiếp',
                  marks: [
                    { type: 'link', attrs: { href: 'javascript:alert(1)' } },
                  ],
                },
              ],
            },
          ],
        },
      })
      .expect(400);

    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    const upload = await admin
      .post(`/api/v1/admin/articles/${articleId}/assets/upload-url`)
      .send({
        fileName: 'cover.png',
        contentType: 'image/png',
        sizeBytes: png.length,
      })
      .expect(201);
    expect(
      (
        await fetch(upload.body.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'image/png' },
          body: png,
        })
      ).ok,
    ).toBe(true);
    await admin
      .post(
        `/api/v1/admin/articles/${articleId}/assets/${upload.body.assetId}/complete`,
      )
      .expect(201);
    const media = await request(server)
      .get(`/api/v1/articles/media/${upload.body.assetId}`)
      .expect(200);
    expect(media.headers['content-type']).toMatch(/^image\/png/);

    await admin
      .patch(`/api/v1/admin/articles/${articleId}`)
      .send({
        excerpt: 'Một ngày trong studio.',
        coverAssetId: upload.body.assetId,
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Một khung hình đáng nhớ.' }],
            },
            {
              type: 'image',
              attrs: {
                src: `article-asset:${upload.body.assetId}`,
                alt: 'Ảnh studio',
              },
            },
          ],
        },
      })
      .expect(200);
    await admin
      .patch(`/api/v1/admin/articles/${articleId}/status`)
      .send({ status: 'PUBLISHED' })
      .expect(200);
    const publicArticle = await request(server)
      .get(`/api/v1/articles/${slug}`)
      .expect(200);
    expect(publicArticle.body.coverAssetId).toBe(upload.body.assetId);
    expect(publicArticle.body.content.content[1].attrs.src).toBe(
      `article-asset:${upload.body.assetId}`,
    );
    expect(
      (await request(server).get(`/api/v1/articles?q=${slug}`).expect(200)).body
        .total,
    ).toBe(1);
    await customer
      .patch(`/api/v1/admin/articles/${articleId}`)
      .send({ title: 'Sai quyền' })
      .expect(403);
    await admin
      .patch(`/api/v1/admin/articles/${articleId}/status`)
      .send({ status: 'ARCHIVED' })
      .expect(200);
    await request(server).get(`/api/v1/articles/${slug}`).expect(404);
  });
});
