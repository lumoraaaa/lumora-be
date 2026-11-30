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

type Route = { method: string; path: string; audiences: string[] };
type Module = { key: string; routes: Route[] };

describe('Members & permissions (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  let mails: { to: string; text: string }[] = [];
  const suffix = randomUUID().slice(0, 8);
  const email = (name: string) => `team-${name}-${suffix}@example.test`;
  const password = 'MembersTest2026!';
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
    vi.spyOn(app.get(MailService), 'send').mockImplementation(
      async (to, _subject, text) => {
        mails.push({ to, text });
      },
    );
    for (const [name, role] of [
      ['owner', 'ADMIN'],
      ['partner', 'ADMIN'],
      ['shooter', 'PHOTOGRAPHER'],
      ['client', 'CUSTOMER'],
    ] as const) {
      const user = await prisma.user.create({
        data: {
          name: `Team ${name} ${suffix}`,
          email: email(name),
          role,
          status: 'ACTIVE',
          passwordHash: await hashPassword(password),
          ...(role === 'PHOTOGRAPHER'
            ? { photographer: { create: { displayName: `Team ${name}` } } }
            : {}),
        },
        include: { photographer: true },
      });
      ids[name] = user.id;
      if (user.photographer) profileId = user.photographer.id;
    }
  });

  afterAll(async () => {
    const emails = [
      ...Object.keys(ids).map(email),
      email('new-shooter'),
      email('new-admin'),
    ];
    const users = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true },
    });
    const userIds = users.map((user) => user.id);
    await prisma.shootBooking.deleteMany({
      where: { createdById: { in: userIds } },
    });
    await prisma.memberAuditEvent.deleteMany({
      where: { targetEmail: { in: emails } },
    });
    await prisma.photographerProfile.deleteMany({
      where: { userId: { in: userIds } },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  const login = async (name: string) => {
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email: email(name), password })
      .expect(200);
    return agent;
  };

  it('keeps the members area for admins only', async () => {
    const shooter = await login('shooter');
    const client = await login('client');
    await shooter.get('/api/v1/admin/members').expect(403);
    await client.get('/api/v1/admin/members').expect(403);
    await client.get('/api/v1/admin/members/permissions').expect(403);
    await request(app.getHttpServer()).get('/api/v1/admin/members').expect(401);

    const owner = await login('owner');
    const list = await owner
      .get(`/api/v1/admin/members?q=${suffix}&perPage=50`)
      .expect(200);
    expect(list.body.total).toBe(3);
    expect(list.body.rows.map((row: { id: string }) => row.id).sort()).toEqual(
      [ids.owner, ids.partner, ids.shooter].sort(),
    );
    expect(list.body.summary.admins).toBeGreaterThanOrEqual(2);
    const shooterRow = list.body.rows.find(
      (row: { id: string }) => row.id === ids.shooter,
    );
    expect(shooterRow.activeSessions).toBe(1);
    expect(shooterRow.lastActiveAt).toBeTruthy();

    const admins = await owner
      .get(`/api/v1/admin/members?q=${suffix}&role=ADMIN`)
      .expect(200);
    expect(admins.body.total).toBe(2);
    await owner.get('/api/v1/admin/members?role=CUSTOMER').expect(400);
    await owner.get(`/api/v1/admin/members/${ids.client}`).expect(404);
  });

  it('invites members by role and lets them accept', async () => {
    const owner = await login('owner');
    mails = [];
    const shooter = await owner
      .post('/api/v1/admin/members')
      .send({
        email: email('new-shooter').toUpperCase(),
        name: 'New shooter',
        role: 'PHOTOGRAPHER',
        displayName: 'Ảnh Mới',
      })
      .expect(201);
    expect(shooter.body).toMatchObject({
      email: email('new-shooter'),
      role: 'PHOTOGRAPHER',
      status: 'INVITED',
      photographer: { displayName: 'Ảnh Mới' },
    });
    expect(shooter.body.invite.expired).toBe(false);
    expect(mails[0].text).toContain('nhiếp ảnh gia');

    const admin = await owner
      .post('/api/v1/admin/members')
      .send({ email: email('new-admin'), name: 'New admin', role: 'ADMIN' })
      .expect(201);
    expect(admin.body.photographer).toBeNull();
    expect(mails[1].text).toContain('quản trị viên');

    await owner
      .post('/api/v1/admin/members')
      .send({ email: email('client'), name: 'Dup', role: 'ADMIN' })
      .expect(409);
    await owner
      .post('/api/v1/admin/members')
      .send({ email: email('x'), name: 'Bad', role: 'CUSTOMER' })
      .expect(400);

    await owner
      .patch(`/api/v1/admin/members/${admin.body.id}/status`)
      .send({ status: 'SUSPENDED' })
      .expect(400);
    await owner
      .post(`/api/v1/admin/members/${admin.body.id}/resend-invite`)
      .expect(201);
    const token = new URL(
      mails[2].text.slice(mails[2].text.indexOf('http')),
    ).searchParams.get('token');
    await request(app.getHttpServer())
      .post('/api/v1/auth/accept-invite')
      .send({ token, password })
      .expect(200);
    const fresh = await login('new-admin');
    await fresh.get('/api/v1/admin/members/permissions').expect(200);
    await owner.delete(`/api/v1/admin/members/${admin.body.id}`).expect(400);

    await owner.delete(`/api/v1/admin/members/${shooter.body.id}`).expect(200);
    await owner.get(`/api/v1/admin/members/${shooter.body.id}`).expect(404);
    expect(
      await prisma.user.count({ where: { email: email('new-shooter') } }),
    ).toBe(0);

    const log = await owner.get('/api/v1/admin/members/audit').expect(200);
    const actions = log.body
      .filter((event: { targetEmail: string }) =>
        [email('new-shooter'), email('new-admin')].includes(event.targetEmail),
      )
      .map((event: { action: string }) => event.action);
    expect(actions).toEqual(
      expect.arrayContaining(['INVITED', 'INVITE_RESENT', 'INVITE_CANCELLED']),
    );
  });

  it('changes roles safely', async () => {
    const owner = await login('owner');
    await owner
      .patch(`/api/v1/admin/members/${ids.owner}/role`)
      .send({ role: 'PHOTOGRAPHER' })
      .expect(403);
    await owner
      .patch(`/api/v1/admin/members/${ids.shooter}/role`)
      .send({ role: 'PHOTOGRAPHER' })
      .expect(400);

    const booking = await prisma.shootBooking.create({
      data: {
        code: `TEAM-${randomUUID().slice(0, 8)}`,
        createdById: ids.owner,
        photographerId: profileId,
        customerName: 'Team booking',
        location: 'Studio',
        startAt: new Date(Date.now() + 86_400_000),
        endAt: new Date(Date.now() + 90_000_000),
        status: 'ASSIGNED',
      },
    });
    const blocked = await owner
      .patch(`/api/v1/admin/members/${ids.shooter}/role`)
      .send({ role: 'ADMIN' })
      .expect(409);
    expect(blocked.body.message).toContain('1 lịch chụp');

    await prisma.shootBooking.update({
      where: { id: booking.id },
      data: { status: 'COMPLETED' },
    });
    const promoted = await owner
      .patch(`/api/v1/admin/members/${ids.shooter}/role`)
      .send({ role: 'ADMIN', reason: 'Quản lý ca tối' })
      .expect(200);
    expect(promoted.body).toMatchObject({
      role: 'ADMIN',
      photographer: { isAvailable: false },
    });
    expect(promoted.body.events[0]).toMatchObject({
      action: 'ROLE_CHANGED',
      detail: 'Nhiếp ảnh gia → Quản trị viên · Quản lý ca tối',
      actor: { id: ids.owner },
    });
    // The guard reads the role from the database on every request.
    const shooter = await login('shooter');
    await shooter.get('/api/v1/admin/members').expect(200);
    await shooter.get('/api/v1/staff/profile').expect(403);

    const demoted = await owner
      .patch(`/api/v1/admin/members/${ids.partner}/role`)
      .send({ role: 'PHOTOGRAPHER' })
      .expect(200);
    expect(demoted.body.photographer.displayName).toBe(
      `Team partner ${suffix}`,
    );
    await owner
      .patch(`/api/v1/admin/members/${ids.shooter}/role`)
      .send({ role: 'PHOTOGRAPHER' })
      .expect(200);
  });

  it('suspends members and revokes their sessions', async () => {
    const owner = await login('owner');
    const partner = await login('partner');
    await partner.get('/api/v1/auth/me').expect(200);

    await owner
      .patch(`/api/v1/admin/members/${ids.owner}/status`)
      .send({ status: 'SUSPENDED' })
      .expect(403);
    const suspended = await owner
      .patch(`/api/v1/admin/members/${ids.partner}/status`)
      .send({ status: 'SUSPENDED', reason: 'Nghỉ phép dài' })
      .expect(200);
    expect(suspended.body).toMatchObject({
      status: 'SUSPENDED',
      activeSessions: 0,
      sessions: [],
    });
    await partner.get('/api/v1/auth/me').expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: email('partner'), password })
      .expect(401);
    await owner
      .patch(`/api/v1/admin/members/${ids.partner}/status`)
      .send({ status: 'ACTIVE' })
      .expect(200);

    const shooter = await login('shooter');
    const second = await login('shooter');
    const detail = await owner
      .get(`/api/v1/admin/members/${ids.shooter}`)
      .expect(200);
    expect(detail.body.sessions.length).toBeGreaterThanOrEqual(2);
    const one = await owner
      .post(`/api/v1/admin/members/${ids.shooter}/sessions/revoke`)
      .send({ sessionId: detail.body.sessions[0].id })
      .expect(201);
    expect(one.body.sessions.length).toBe(detail.body.sessions.length - 1);
    await owner
      .post(`/api/v1/admin/members/${ids.shooter}/sessions/revoke`)
      .send({})
      .expect(201);
    await shooter.get('/api/v1/auth/me').expect(401);
    await second.get('/api/v1/auth/me').expect(401);
    await owner
      .post(`/api/v1/admin/members/${ids.owner}/sessions/revoke`)
      .send({})
      .expect(403);
    await owner.get('/api/v1/auth/me').expect(200);

    const events = await owner
      .get(`/api/v1/admin/members/${ids.partner}`)
      .expect(200);
    expect(
      events.body.events.map((event: { action: string }) => event.action),
    ).toEqual(expect.arrayContaining(['SUSPENDED', 'REACTIVATED']));
  });

  it('builds the permission matrix from the route guards', async () => {
    const owner = await login('owner');
    const { body } = await owner
      .get('/api/v1/admin/members/permissions')
      .expect(200);
    expect(body.audiences).toEqual([
      'GUEST',
      'CUSTOMER',
      'PHOTOGRAPHER',
      'ADMIN',
    ]);
    const find = (key: string) =>
      (body.modules as Module[]).find((module) => module.key === key);
    const members = find('members')!;
    expect(members.routes.length).toBeGreaterThanOrEqual(9);
    expect(
      members.routes.every((route) => route.audiences.join() === 'ADMIN'),
    ).toBe(true);
    const routes = (body.modules as Module[]).flatMap(
      (module) => module.routes,
    );
    expect(
      routes.find((r) => r.path === '/auth/login' && r.method === 'POST')
        ?.audiences,
    ).toContain('GUEST');
    expect(
      routes.find((r) => r.path === '/auth/me' && r.method === 'GET')
        ?.audiences,
    ).toEqual(['CUSTOMER', 'PHOTOGRAPHER', 'ADMIN']);
    expect(
      routes.find((r) => r.path === '/staff/profile' && r.method === 'GET')
        ?.audiences,
    ).toEqual(['PHOTOGRAPHER']);
    expect(body.totals.routes).toBe(routes.length);
    expect(body.totals.ADMIN).toBeGreaterThan(body.totals.GUEST);
  });
});
