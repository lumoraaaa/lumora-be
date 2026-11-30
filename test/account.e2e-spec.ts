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
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';

describe('Customer account (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const email = `account-${suffix}@example.test`;
  const nagEmail = `account-nag-${suffix}@example.test`;
  const password = 'AccountTest2026!';
  const newPassword = 'AccountTest2026!new';
  let userId = '';
  let profileId = '';
  const sent: string[] = [];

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
    vi.spyOn(app.get(MailService), 'send').mockImplementation((to) => {
      sent.push(to);
      return Promise.resolve();
    });
    const user = await prisma.user.create({
      data: {
        name: 'Account Customer',
        email,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        passwordHash: await hashPassword(password),
      },
    });
    userId = user.id;
    const nag = await prisma.user.create({
      data: {
        name: 'Account NAG',
        email: nagEmail,
        role: 'PHOTOGRAPHER',
        status: 'ACTIVE',
        passwordHash: await hashPassword(password),
        photographer: { create: { displayName: 'Account NAG' } },
      },
      include: { photographer: true },
    });
    profileId = nag.photographer!.id;
  });

  afterAll(async () => {
    await prisma.shootBooking.deleteMany({ where: { customerId: userId } });
    await prisma.photographerProfile.deleteMany({ where: { id: profileId } });
    await prisma.user.deleteMany({
      where: { email: { in: [email, nagEmail] } },
    });
    await app.close();
  });

  const login = async (
    secret: string,
    agent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Chrome/130.0 Safari/537.36',
  ) => {
    const client = request.agent(app.getHttpServer());
    await client
      .post('/api/v1/auth/login')
      .set('User-Agent', agent)
      .send({ email, password: secret })
      .expect(200);
    return client;
  };

  it('manages profile, preferences, password and sessions', async () => {
    const laptop = await login(password);
    const phone = await login(
      password,
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
    );

    const profile = await laptop
      .patch('/api/v1/me/account')
      .send({
        name: 'Khách Tài Khoản',
        phone: '0901 222 333',
        emailNotifications: false,
      })
      .expect(200);
    expect(profile.body).toMatchObject({
      name: 'Khách Tài Khoản',
      phone: '0901 222 333',
      emailNotifications: false,
    });
    expect(profile.body.passwordHash).toBeUndefined();
    await laptop.patch('/api/v1/me/account').send({ phone: 'abc' }).expect(400);
    await laptop
      .patch('/api/v1/me/account')
      .send({ email: 'x@y.z' })
      .expect(400);

    // Email preference is honoured; in-app notifications are still stored.
    await app.get(NotificationsService).notify({
      type: 'SHOOT_STATUS',
      title: 'Test',
      body: 'Test',
      recipients: { CUSTOMER: [userId] },
      email: true,
    });
    expect(sent).not.toContain(email);
    expect(
      (await laptop.get('/api/v1/me/notifications').expect(200)).body.total,
    ).toBe(1);

    const sessions = await laptop
      .get('/api/v1/me/account/sessions')
      .expect(200);
    expect(sessions.body).toHaveLength(2);
    const current = sessions.body.find((s: { current: boolean }) => s.current);
    const other = sessions.body.find((s: { current: boolean }) => !s.current);
    expect(current.device).toBe('Chrome · macOS');
    expect(other.device).toBe('Safari · iOS');
    await laptop
      .delete(`/api/v1/me/account/sessions/${current.id}`)
      .expect(400);

    await laptop
      .post('/api/v1/me/account/password')
      .send({ currentPassword: 'wrong-password', newPassword })
      .expect(401);
    await laptop
      .post('/api/v1/me/account/password')
      .send({ currentPassword: password, newPassword: 'short' })
      .expect(400);
    const changed = await laptop
      .post('/api/v1/me/account/password')
      .send({ currentPassword: password, newPassword })
      .expect(200);
    expect(changed.body.signedOutSessions).toBe(1);
    // The other device is signed out, this one stays signed in.
    await phone.get('/api/v1/me/account').expect(401);
    await laptop.get('/api/v1/me/account').expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(401);

    const tablet = await login(newPassword);
    const list = await laptop.get('/api/v1/me/account/sessions').expect(200);
    expect(list.body).toHaveLength(2);
    const tabletSession = list.body.find(
      (s: { current: boolean }) => !s.current,
    );
    await laptop
      .delete(`/api/v1/me/account/sessions/${tabletSession.id}`)
      .expect(200);
    await tablet.get('/api/v1/me/account').expect(401);
    const another = await login(newPassword);
    await laptop.post('/api/v1/me/account/sessions/revoke-others').expect(200);
    await another.get('/api/v1/me/account').expect(401);
  });

  it('summarises bookings and filters the booking list', async () => {
    const client = await login(newPassword);
    const day = 86_400_000;
    const make = (
      status:
        | 'PENDING_DEPOSIT'
        | 'CONFIRMED'
        | 'PHOTO_SELECTION'
        | 'DELIVERED'
        | 'COMPLETED'
        | 'CANCELLED',
      offset: number,
    ) =>
      prisma.shootBooking.create({
        data: {
          code: `ACC-${status.slice(0, 4)}${offset}-${suffix}`,
          customerId: userId,
          createdById: userId,
          photographerId: profileId,
          customerName: 'Account',
          location: 'Studio',
          startAt: new Date(Date.now() + offset * day),
          endAt: new Date(Date.now() + offset * day + 7_200_000),
          status,
          packageNameSnapshot: 'Gói tài khoản',
          ...(status === 'PENDING_DEPOSIT'
            ? { holdExpiresAt: new Date(Date.now() + 600_000) }
            : {}),
        },
      });
    const confirmed = await make('CONFIRMED', 3);
    await make('CONFIRMED', 10);
    const pending = await make('PENDING_DEPOSIT', 5);
    const selection = await make('PHOTO_SELECTION', -5);
    const delivered = await make('DELIVERED', -12);
    await make('COMPLETED', -40);
    await make('CANCELLED', -2);

    const overview = await client
      .get('/api/v1/me/account/overview')
      .expect(200);
    expect(overview.body.nextShoot.id).toBe(confirmed.id);
    expect(
      overview.body.actions.map(
        (a: { type: string; booking: { id: string } }) => [
          a.type,
          a.booking.id,
        ],
      ),
    ).toEqual([
      ['PAY_DEPOSIT', pending.id],
      ['SELECT_PHOTOS', selection.id],
      ['REVIEW_DELIVERY', delivered.id],
    ]);
    expect(overview.body.counts).toEqual({
      upcoming: 3,
      production: 2,
      done: 1,
      closed: 1,
    });

    const upcoming = await client
      .get('/api/v1/me/bookings?group=upcoming')
      .expect(200);
    expect(upcoming.body.total).toBe(3);
    expect(upcoming.body.rows[0].id).toBe(confirmed.id);
    const search = await client
      .get(`/api/v1/me/bookings?q=ACC-DELI-12-${suffix}`)
      .expect(200);
    expect(search.body.rows.map((r: { id: string }) => r.id)).toEqual([
      delivered.id,
    ]);
    await client.get('/api/v1/me/bookings?group=all').expect(400);

    // Staff cannot read the customer overview.
    const staff = request.agent(app.getHttpServer());
    await staff
      .post('/api/v1/auth/login')
      .send({ email: nagEmail, password })
      .expect(200);
    await staff.get('/api/v1/me/account/overview').expect(403);
    await staff.get('/api/v1/me/account').expect(200);
  });
});
