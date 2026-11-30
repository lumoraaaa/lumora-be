import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Server as HttpServer } from 'node:http';
import { AppModule } from '../src/app.module.js';
import { AuthRateLimitService } from '../src/modules/auth/auth-rate-limit.service.js';
import { MailService } from '../src/modules/auth/mail.service.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { PrismaService } from '../src/modules/database/prisma.service.js';

describe('Customer reviews and support (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const password = 'AftercareTest2026!';
  const names = ['admin', 'photo', 'customer', 'other'] as const;
  const email = (name: string) => `aftercare-${name}-${suffix}@example.test`;
  const agents = {} as Record<
    (typeof names)[number],
    ReturnType<typeof request.agent>
  >;
  const ids: Record<string, string> = {};
  let bookingId = '';
  let pendingId = '';
  let foreignId = '';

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
    vi.spyOn(app.get(MailService), 'send').mockResolvedValue();
    for (const name of names) {
      const role =
        name === 'admin'
          ? 'ADMIN'
          : name === 'photo'
            ? 'PHOTOGRAPHER'
            : 'CUSTOMER';
      const user = await prisma.user.create({
        data: {
          name: `Aftercare ${name}`,
          email: email(name),
          role,
          status: 'ACTIVE',
          passwordHash: await hashPassword(password),
          ...(role === 'PHOTOGRAPHER'
            ? { photographer: { create: { displayName: 'Aftercare photo' } } }
            : {}),
        },
        include: { photographer: true },
      });
      ids[name] = user.id;
      if (name === 'photo') ids.profile = user.photographer!.id;
      agents[name] = request.agent(app.getHttpServer());
      await agents[name]
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);
    }
    const startAt = new Date(Date.now() + 86_400_000);
    const makeBooking = async (
      customerId: string,
      status: 'COMPLETED' | 'CONFIRMED',
      code: string,
    ) =>
      prisma.shootBooking.create({
        data: {
          code,
          customerId,
          createdById: customerId,
          photographerId: ids.profile,
          customerName: 'Aftercare customer',
          location: 'Studio',
          startAt,
          endAt: new Date(startAt.getTime() + 3_600_000),
          status,
        },
      });
    bookingId = (await makeBooking(ids.customer, 'COMPLETED', `AC-${suffix}-1`))
      .id;
    pendingId = (await makeBooking(ids.customer, 'CONFIRMED', `AC-${suffix}-2`))
      .id;
    foreignId = (await makeBooking(ids.other, 'COMPLETED', `AC-${suffix}-3`))
      .id;
  });

  afterAll(async () => {
    await prisma.bookingReview.deleteMany({
      where: { bookingId: { in: [bookingId, pendingId, foreignId] } },
    });
    await prisma.supportTicket.deleteMany({
      where: { customerId: { in: [ids.customer, ids.other] } },
    });
    await prisma.shootBooking.deleteMany({
      where: { id: { in: [bookingId, pendingId, foreignId] } },
    });
    await prisma.photographerProfile.deleteMany({ where: { id: ids.profile } });
    await prisma.user.deleteMany({
      where: { email: { in: names.map(email) } },
    });
    await app.close();
  });

  it('enforces one completed-booking review, moderation and public visibility', async () => {
    const { admin, photo, customer, other } = agents;
    await photo.get('/api/v1/me/reviews').expect(403);
    await customer
      .post('/api/v1/me/reviews')
      .send({ bookingId: pendingId, rating: 5, body: 'Buổi chụp rất tốt.' })
      .expect(400);
    await customer
      .post('/api/v1/me/reviews')
      .send({ bookingId: foreignId, rating: 5, body: 'Buổi chụp rất tốt.' })
      .expect(404);
    await customer
      .post('/api/v1/me/reviews')
      .send({ bookingId, rating: 6, body: 'Buổi chụp rất tốt.' })
      .expect(400);
    const submitted = await customer
      .post('/api/v1/me/reviews')
      .send({
        bookingId,
        rating: 5,
        title: 'Rất hài lòng',
        body: 'Ảnh đẹp và làm việc đúng hẹn.',
      })
      .expect(201);
    const reviewId = submitted.body.id as string;
    await customer
      .post('/api/v1/me/reviews')
      .send({ bookingId, rating: 4, body: 'Thử đánh giá lần nữa.' })
      .expect(409);
    expect((await other.get('/api/v1/me/reviews').expect(200)).body.total).toBe(
      0,
    );
    expect(
      (await request(app.getHttpServer()).get('/api/v1/reviews').expect(200))
        .body.total,
    ).toBe(0);
    expect(
      (
        await admin.get('/api/v1/admin/reviews?status=PENDING').expect(200)
      ).body.rows.some((item: { id: string }) => item.id === reviewId),
    ).toBe(true);
    await admin
      .patch(`/api/v1/admin/reviews/${reviewId}`)
      .send({ status: 'REJECTED' })
      .expect(400);
    await admin
      .patch(`/api/v1/admin/reviews/${reviewId}`)
      .send({ status: 'APPROVED', adminResponse: 'Cảm ơn bạn đã tin tưởng.' })
      .expect(200);
    const publicReviews = await request(app.getHttpServer())
      .get('/api/v1/reviews')
      .expect(200);
    expect(
      publicReviews.body.rows.some(
        (item: { id: string }) => item.id === reviewId,
      ),
    ).toBe(true);
    expect(publicReviews.body.rows[0]).not.toHaveProperty('customerId');
    expect(
      (await admin.get(`/api/v1/admin/reviews/${reviewId}`).expect(200)).body
        .events,
    ).toHaveLength(2);
    expect(
      (
        await customer
          .get(`/api/v1/me/reviews?bookingId=${bookingId}`)
          .expect(200)
      ).body.rows[0].adminResponse,
    ).toBe('Cảm ơn bạn đã tin tưởng.');
    await admin
      .patch(`/api/v1/admin/reviews/${reviewId}`)
      .send({ status: 'REJECTED', adminResponse: 'Nội dung không phù hợp.' })
      .expect(200);
    expect(
      (await request(app.getHttpServer()).get('/api/v1/reviews').expect(200))
        .body.total,
    ).toBe(0);
  });

  it('scopes tickets and preserves public conversation, internal notes and status history', async () => {
    const { admin, photo, customer, other } = agents;
    await photo.get('/api/v1/admin/support').expect(403);
    await customer
      .post('/api/v1/me/support')
      .send({
        bookingId: foreignId,
        category: 'PHOTOS',
        subject: 'Cần hỗ trợ',
        body: 'Tôi cần hỗ trợ về bộ ảnh.',
      })
      .expect(404);
    const created = await customer
      .post('/api/v1/me/support')
      .send({
        bookingId,
        category: 'PHOTOS',
        subject: 'Cần chỉnh màu ảnh',
        body: 'Ảnh thành phẩm có màu hơi tối.',
      })
      .expect(201);
    const ticketId = created.body.id as string;
    expect(created.body.messages).toHaveLength(1);
    await other.get(`/api/v1/me/support/${ticketId}`).expect(404);
    await other
      .post(`/api/v1/me/support/${ticketId}/messages`)
      .send({ body: 'Không được phép.' })
      .expect(404);
    await customer
      .post(`/api/v1/me/support/${ticketId}/messages`)
      .send({ body: 'Ghi chú lén', internal: true })
      .expect(400);
    expect(
      (await customer.get('/api/v1/me/support').expect(200)).body.rows.some(
        (row: { id: string }) => row.id === ticketId,
      ),
    ).toBe(true);
    expect((await other.get('/api/v1/me/support').expect(200)).body.total).toBe(
      0,
    );
    await admin
      .patch(`/api/v1/admin/support/${ticketId}`)
      .send({ category: 'COMPLAINT', status: 'IN_PROGRESS' })
      .expect(200);
    await admin
      .post(`/api/v1/admin/support/${ticketId}/messages`)
      .send({ body: 'Trao đổi nội bộ về chỉnh màu.', internal: true })
      .expect(201);
    expect(
      (await customer.get(`/api/v1/me/support/${ticketId}`).expect(200)).body
        .messages,
    ).toHaveLength(1);
    await admin
      .post(`/api/v1/admin/support/${ticketId}/messages`)
      .send({ body: 'Studio sẽ chỉnh lại ảnh cho bạn.' })
      .expect(201);
    expect(
      (await customer.get(`/api/v1/me/support/${ticketId}`).expect(200)).body
        .messages,
    ).toHaveLength(2);
    await admin
      .patch(`/api/v1/admin/support/${ticketId}`)
      .send({ status: 'RESOLVED' })
      .expect(200);
    await customer
      .post(`/api/v1/me/support/${ticketId}/messages`)
      .send({ body: 'Vẫn còn hơi tối.' })
      .expect(201);
    expect(
      (await admin.get(`/api/v1/admin/support/${ticketId}`).expect(200)).body
        .status,
    ).toBe('OPEN');
    expect(
      (await admin.get(`/api/v1/admin/support/${ticketId}`).expect(200)).body
        .events.length,
    ).toBeGreaterThanOrEqual(4);
    await admin
      .patch(`/api/v1/admin/support/${ticketId}`)
      .send({ status: 'CLOSED' })
      .expect(200);
    await customer
      .post(`/api/v1/me/support/${ticketId}/messages`)
      .send({ body: 'Thử thêm.' })
      .expect(400);
    expect(
      (
        await admin.get('/api/v1/admin/support?status=CLOSED').expect(200)
      ).body.rows.some((row: { id: string }) => row.id === ticketId),
    ).toBe(true);
  });
});
