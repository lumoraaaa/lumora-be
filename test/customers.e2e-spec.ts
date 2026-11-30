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

describe('Admin customers (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const email = (name: string) => `crm-${name}-${suffix}@example.test`;
  const password = 'CustomerCrm2026!';
  const ids: Record<string, string> = {};
  let profileId = '';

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
    for (const [name, role] of [
      ['admin', 'ADMIN'],
      ['nag', 'PHOTOGRAPHER'],
      ['loyal', 'CUSTOMER'],
      ['fresh', 'CUSTOMER'],
    ] as const) {
      const user = await prisma.user.create({
        data: {
          name: `CRM ${name} ${suffix}`,
          email: email(name),
          role,
          status: 'ACTIVE',
          passwordHash: await hashPassword(password),
          ...(role === 'PHOTOGRAPHER'
            ? { photographer: { create: { displayName: `CRM ${name}` } } }
            : {}),
        },
        include: { photographer: true },
      });
      ids[name] = user.id;
      if (user.photographer) profileId = user.photographer.id;
    }
    const day = 86_400_000;
    const booking = (offsetDays: number, status: 'COMPLETED' | 'CONFIRMED') =>
      prisma.shootBooking.create({
        data: {
          code: `CRM-${randomUUID().slice(0, 8)}`,
          customerId: ids.loyal,
          createdById: ids.loyal,
          photographerId: profileId,
          customerName: 'CRM loyal',
          location: 'Studio',
          startAt: new Date(Date.now() + offsetDays * day),
          endAt: new Date(Date.now() + offsetDays * day + 7_200_000),
          status,
          priceSnapshotVnd: 2_000_000,
          payments:
            status === 'COMPLETED'
              ? {
                  create: {
                    kind: 'DEPOSIT',
                    method: 'CASH',
                    status: 'SUCCEEDED',
                    amountVnd: 2_000_000,
                    receivedVnd: 2_000_000,
                  },
                }
              : undefined,
        },
      });
    await booking(-60, 'COMPLETED');
    await booking(-20, 'COMPLETED');
    await booking(5, 'CONFIRMED');
  });

  afterAll(async () => {
    const bookings = await prisma.shootBooking.findMany({
      where: { customerId: ids.loyal },
      select: { id: true },
    });
    await prisma.payment.deleteMany({
      where: { bookingId: { in: bookings.map((b) => b.id) } },
    });
    await prisma.shootBooking.deleteMany({ where: { customerId: ids.loyal } });
    await prisma.photographerProfile.deleteMany({ where: { userId: ids.nag } });
    await prisma.user.deleteMany({
      where: { email: { in: Object.keys(ids).map(email) } },
    });
    await app.close();
  });

  it('lists, segments, exports, annotates and suspends customers', async () => {
    const server = app.getHttpServer();
    const admin = request.agent(server);
    const nag = request.agent(server);
    const fresh = request.agent(server);
    for (const [agent, name] of [
      [admin, 'admin'],
      [nag, 'nag'],
      [fresh, 'fresh'],
    ] as const)
      await agent
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);

    await nag.get('/api/v1/admin/customers').expect(403);
    await fresh.get('/api/v1/admin/customers').expect(403);

    const list = await admin
      .get(`/api/v1/admin/customers?q=${suffix}&sort=netPaidVnd&order=desc`)
      .expect(200);
    expect(list.body.total).toBe(2);
    expect(list.body.rows[0]).toMatchObject({
      id: ids.loyal,
      bookings: 3,
      completed: 2,
      netPaidVnd: 4_000_000,
    });
    expect(list.body.rows[0].nextBookingAt).toBeTruthy();
    expect(
      list.body.rows.some((row: { id: string }) => row.id === ids.nag),
    ).toBe(false);

    const repeat = await admin
      .get(`/api/v1/admin/customers?q=${suffix}&segment=repeat`)
      .expect(200);
    expect(repeat.body.rows.map((row: { id: string }) => row.id)).toEqual([
      ids.loyal,
    ]);
    const fresher = await admin
      .get(`/api/v1/admin/customers?q=${suffix}&segment=upcoming`)
      .expect(200);
    expect(fresher.body.total).toBe(1);
    await admin.get('/api/v1/admin/customers?sort=password').expect(400);
    // Search terms are bound parameters, not SQL.
    await admin
      .get(`/api/v1/admin/customers?q=${encodeURIComponent("' OR 1=1 --")}`)
      .expect(200)
      .then((response) => expect(response.body.total).toBe(0));

    const csv = await admin
      .get(`/api/v1/admin/customers/export?q=${suffix}`)
      .expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain(email('loyal'));

    const tagged = await admin
      .patch(`/api/v1/admin/customers/${ids.loyal}`)
      .send({ phone: '0901 234 567', tags: ['VIP', ' VIP ', 'Gia đình'] })
      .expect(200);
    expect(tagged.body.tags).toEqual(['VIP', 'Gia đình']);
    expect(tagged.body.stats.averageOrderVnd).toBe(2_000_000);
    await admin
      .patch(`/api/v1/admin/customers/${ids.loyal}`)
      .send({ phone: 'abc' })
      .expect(400);
    const byTag = await admin
      .get(`/api/v1/admin/customers?q=${suffix}&tag=VIP`)
      .expect(200);
    expect(byTag.body.total).toBe(1);

    const notes = await admin
      .post(`/api/v1/admin/customers/${ids.loyal}/notes`)
      .send({ body: 'Thích chụp buổi sáng', pinned: true })
      .expect(201);
    expect(notes.body[0]).toMatchObject({ pinned: true });
    await admin
      .delete(`/api/v1/admin/customers/${ids.fresh}/notes/${notes.body[0].id}`)
      .expect(404);

    // Customers with open bookings cannot be locked out.
    await admin
      .patch(`/api/v1/admin/customers/${ids.loyal}/status`)
      .send({ status: 'SUSPENDED', reason: 'Spam' })
      .expect(409);
    await admin
      .patch(`/api/v1/admin/customers/${ids.fresh}/status`)
      .send({ status: 'SUSPENDED' })
      .expect(400);
    await admin
      .patch(`/api/v1/admin/customers/${ids.fresh}/status`)
      .send({ status: 'SUSPENDED', reason: 'Tạo nhiều đơn ảo' })
      .expect(200);
    // Suspension takes effect on the next request.
    await fresh.get('/api/v1/me/bookings').expect(401);
    await admin
      .patch(`/api/v1/admin/customers/${ids.nag}/status`)
      .send({ status: 'SUSPENDED', reason: 'x x x' })
      .expect(404);
    const restored = await admin
      .patch(`/api/v1/admin/customers/${ids.fresh}/status`)
      .send({ status: 'ACTIVE' })
      .expect(200);
    expect(restored.body.notes.map((n: { body: string }) => n.body)).toEqual(
      expect.arrayContaining([
        'Khóa tài khoản: Tạo nhiều đơn ảo',
        'Mở khóa tài khoản.',
      ]),
    );
  });
});
