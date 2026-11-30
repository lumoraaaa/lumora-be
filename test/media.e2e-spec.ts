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

describe('Media library permissions (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const email = (name: string) => `media-${name}-${suffix}@example.test`;
  const password = 'MediaTest2026!';
  const ids: Record<string, string> = {};
  const profiles: Record<string, string> = {};

  beforeAll(async () => {
    const storage = {
      uploadUrl: vi.fn(async (key: string) => `http://example.test/${key}`),
      viewUrl: vi.fn(async (key: string) => `http://example.test/${key}`),
      verifyImage: vi.fn(async () => undefined),
      remove: vi.fn(async () => undefined),
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PortfolioStorageService)
      .useValue(storage)
      .compile();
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
    for (const [name, role] of [
      ['admin', 'ADMIN'],
      ['a', 'PHOTOGRAPHER'],
      ['b', 'PHOTOGRAPHER'],
      ['customer', 'CUSTOMER'],
    ] as const) {
      const user = await prisma.user.create({
        data: {
          name,
          email: email(name),
          role,
          passwordHash: await hashPassword(password),
          ...(role === 'PHOTOGRAPHER'
            ? { photographer: { create: { displayName: name } } }
            : {}),
        },
        include: { photographer: true },
      });
      ids[name] = user.id;
      if (user.photographer) profiles[name] = user.photographer.id;
    }
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.shootBooking.deleteMany({
        where: { createdById: ids.admin },
      });
      await prisma.portfolio.deleteMany({
        where: { photographerId: { in: [profiles.a, profiles.b] } },
      });
      await prisma.article.deleteMany({ where: { authorId: ids.admin } });
      await prisma.mediaAsset.deleteMany({
        where: { ownerUserId: { in: [ids.a, ids.b] } },
      });
      await prisma.photographerProfile.deleteMany({
        where: { id: { in: [profiles.a, profiles.b] } },
      });
      await prisma.user.deleteMany({
        where: { email: { in: ['admin', 'a', 'b', 'customer'].map(email) } },
      });
    }
    if (app) await app.close();
  });

  it('scopes library and linked images, including after reassignment', async () => {
    const server = app.getHttpServer();
    const admin = request.agent(server);
    const a = request.agent(server);
    const b = request.agent(server);
    const customer = request.agent(server);
    for (const [agent, name] of [
      [admin, 'admin'],
      [a, 'a'],
      [b, 'b'],
      [customer, 'customer'],
    ] as const)
      await agent
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);

    const upload = await a
      .post('/api/v1/staff/media/upload-url')
      .send({
        fileName: 'portrait.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 15,
      })
      .expect(201);
    expect(upload.body.uploadUrl).toContain('/media/');
    await a.post(`/api/v1/staff/media/${upload.body.id}/complete`).expect(201);
    await b.get(`/api/v1/staff/media/${upload.body.id}/url`).expect(404);
    await b
      .patch(`/api/v1/staff/media/${upload.body.id}`)
      .send({ title: 'stolen' })
      .expect(404);
    await b.delete(`/api/v1/staff/media/${upload.body.id}`).expect(404);
    await customer.get('/api/v1/staff/media').expect(403);
    await customer.get('/api/v1/admin/media').expect(403);
    const own = await a.get('/api/v1/staff/media?q=portrait').expect(200);
    expect(own.body.total).toBe(1);
    expect(own.body.rows[0]).not.toHaveProperty('objectKey');
    expect(own.body.rows[0].url).toContain('/media/');
    await a
      .patch(`/api/v1/staff/media/${upload.body.id}`)
      .send({ title: 'Chân dung', alt: 'Ảnh chân dung' })
      .expect(200);
    const searchable = await admin
      .get('/api/v1/admin/media?q=chân')
      .expect(200);
    expect(searchable.body.total).toBe(1);
    await a
      .post('/api/v1/staff/media/upload-url')
      .send({ fileName: 'bad.svg', contentType: 'image/svg+xml', sizeBytes: 1 })
      .expect(400);

    const portfolio = await prisma.portfolio.create({
      data: {
        photographerId: profiles.a,
        slug: `media-${suffix}`,
        title: 'Bộ ảnh A',
      },
    });
    await prisma.portfolioPhoto.create({
      data: {
        portfolioId: portfolio.id,
        uploaderUserId: ids.a,
        objectKey: `test/media/${suffix}/portfolio`,
        originalName: 'portfolio.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 12,
        status: 'READY',
        uploadExpiresAt: new Date(),
      },
    });
    expect(
      (await a.get('/api/v1/staff/media?source=PORTFOLIO').expect(200)).body
        .total,
    ).toBe(1);
    expect(
      (await b.get('/api/v1/staff/media?source=PORTFOLIO').expect(200)).body
        .total,
    ).toBe(0);

    const start = new Date(Date.now() + 86400000);
    const booking = await prisma.shootBooking.create({
      data: {
        photographerId: profiles.a,
        createdById: ids.admin,
        customerName: 'Khách A',
        location: 'Studio',
        startAt: start,
        endAt: new Date(start.getTime() + 3600000),
        status: 'CONFIRMED',
      },
    });
    await prisma.shootPhoto.create({
      data: {
        bookingId: booking.id,
        uploaderUserId: ids.a,
        objectKey: `test/media/${suffix}/shoot`,
        originalName: 'shoot.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 12,
        kind: 'PREVIEW',
        status: 'READY',
        uploadExpiresAt: new Date(),
      },
    });
    expect(
      (await a.get('/api/v1/staff/media?source=SHOOT').expect(200)).body.total,
    ).toBe(1);
    expect(
      (await b.get('/api/v1/staff/media?source=SHOOT').expect(200)).body.total,
    ).toBe(0);
    await prisma.shootBooking.update({
      where: { id: booking.id },
      data: { photographerId: profiles.b },
    });
    expect(
      (await a.get('/api/v1/staff/media?source=SHOOT').expect(200)).body.total,
    ).toBe(0);
    expect(
      (await b.get('/api/v1/staff/media?source=SHOOT').expect(200)).body.total,
    ).toBe(1);

    const article = await prisma.article.create({
      data: {
        authorId: ids.admin,
        slug: `media-${suffix}`,
        title: 'Bài viết mẫu',
        content: { type: 'doc', content: [] },
      },
    });
    await prisma.articleAsset.create({
      data: {
        articleId: article.id,
        objectKey: `test/media/${suffix}/article`,
        originalName: `article-${suffix}.jpg`,
        contentType: 'image/jpeg',
        sizeBytes: 12,
        status: 'READY',
        uploadExpiresAt: new Date(),
      },
    });
    await a.get('/api/v1/staff/media?source=ARTICLE').expect(403);
    expect(
      (
        await admin
          .get(`/api/v1/admin/media?source=ARTICLE&q=${suffix}`)
          .expect(200)
      ).body.total,
    ).toBe(1);
    await admin.delete(`/api/v1/admin/media/${upload.body.id}`).expect(200);
    expect((await a.get('/api/v1/staff/media').expect(200)).body.total).toBe(0);
  });
});
