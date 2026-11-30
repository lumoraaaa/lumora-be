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
import { PortfolioStorageService } from '../src/modules/portfolio/portfolio-storage.service.js';
import { WorkspaceService } from '../src/modules/workspace/workspace.service.js';

const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
type Agent = ReturnType<typeof request.agent>;

describe('Shoot project workspace (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const email = (name: string) => `ws-${name}-${suffix}@example.test`;
  const password = 'WorkspaceTest2026!';
  const names = ['admin', 'a', 'b', 'customer', 'other'] as const;
  const ids: Record<string, string> = {};
  let profileId = '';
  const bookingIds: string[] = [];
  let portfolioId = '';
  const sent: string[] = [];
  const agents = {} as Record<(typeof names)[number], Agent>;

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
    for (const name of names) {
      const role =
        name === 'admin'
          ? 'ADMIN'
          : name === 'a' || name === 'b'
            ? 'PHOTOGRAPHER'
            : 'CUSTOMER';
      const user = await prisma.user.create({
        data: {
          name: `ws ${name}`,
          email: email(name),
          role,
          status: 'ACTIVE',
          passwordHash: await hashPassword(password),
          ...(role === 'PHOTOGRAPHER'
            ? { photographer: { create: { displayName: `NAG ${name}` } } }
            : {}),
        },
        include: { photographer: true },
      });
      ids[name] = user.id;
      if (name === 'a') profileId = user.photographer!.id;
      agents[name] = request.agent(app.getHttpServer());
      await agents[name]
        .post('/api/v1/auth/login')
        .send({ email: email(name), password })
        .expect(200);
    }
  });

  afterAll(async () => {
    const storage = app.get(PortfolioStorageService);
    const photos = await prisma.shootPhoto.findMany({
      where: { bookingId: { in: bookingIds } },
      select: { objectKey: true },
    });
    const portfolioPhotos = portfolioId
      ? await prisma.portfolioPhoto.findMany({
          where: { portfolioId },
          select: { objectKey: true },
        })
      : [];
    await Promise.allSettled(
      [...photos, ...portfolioPhotos].map((photo) =>
        storage.remove(photo.objectKey),
      ),
    );
    await prisma.shootBooking.deleteMany({
      where: {
        OR: [
          { id: { in: bookingIds } },
          { photographer: { user: { email: { in: names.map(email) } } } },
        ],
      },
    });
    if (portfolioId)
      await prisma.portfolio.deleteMany({ where: { id: portfolioId } });
    await prisma.photographerProfile.deleteMany({
      where: { user: { email: { in: names.map(email) } } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: names.map(email) } },
    });
    await app.close();
  });

  async function upload(
    agent: Agent,
    path: string,
    body: Record<string, unknown> = {},
  ) {
    const started = await agent
      .post(`${path}/upload-url`)
      .send({
        fileName: `${randomUUID().slice(0, 6)}.png`,
        contentType: 'image/png',
        sizeBytes: png.length,
        ...body,
      })
      .expect(201);
    const put = await fetch(started.body.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: png,
    });
    expect(put.ok).toBe(true);
    await agent.post(`${path}/${started.body.photoId}/complete`).expect(201);
    return started.body.photoId as string;
  }

  async function notifications(agent: Agent) {
    const response = await agent.get('/api/v1/me/notifications').expect(200);
    return response.body as {
      rows: { type: string; link: string | null; bookingId: string | null }[];
      unread: number;
    };
  }

  it('runs a customer shoot from brief to approved delivery with scoped access', async () => {
    const { admin, a, b, customer, other } = agents;
    const startAt = new Date(Date.now() + 30 * 60000);
    const booking = await prisma.shootBooking.create({
      data: {
        code: `WS-${suffix}`.toUpperCase(),
        customerId: ids.customer,
        createdById: ids.customer,
        photographerId: profileId,
        customerName: 'ws customer',
        customerEmail: email('customer'),
        location: 'Studio',
        startAt,
        endAt: new Date(startAt.getTime() + 2 * 3600000),
        status: 'CONFIRMED',
        editedPhotoSnapshotCount: 2,
        deliveryDaysSnapshot: 5,
        deliveryDueAt: new Date(startAt.getTime() + 5 * 86400000),
      },
    });
    const id = booking.id;
    bookingIds.push(id);
    const ws = `/api/v1/shoots/${id}`;
    const staff = `/api/v1/staff/bookings/${id}`;

    // Only the people on the booking can open its workspace.
    await other.get(ws).expect(404);
    await b.get(ws).expect(404);
    const asCustomer = await customer.get(ws).expect(200);
    expect(asCustomer.body.viewerRole).toBe('CUSTOMER');
    expect(asCustomer.body.customerEmail).toBeUndefined();
    expect(asCustomer.body.permissions.manageChecklist).toBe(false);
    expect((await a.get(ws).expect(200)).body.viewerRole).toBe('PHOTOGRAPHER');
    expect((await admin.get(ws).expect(200)).body.viewerRole).toBe('ADMIN');
    expect(
      (await customer.get('/api/v1/me/albums').expect(200)).body.total,
    ).toBe(0);
    expect((await other.get('/api/v1/me/albums').expect(200)).body.total).toBe(
      0,
    );

    // Brief and checklist are staff-only tools.
    await customer.patch(`${ws}/brief`).send({ brief: 'x' }).expect(403);
    await a
      .patch(`${ws}/brief`)
      .send({ brief: 'Tông ấm, chụp tự nhiên' })
      .expect(200);
    await customer.get(`${ws}/checklist`).expect(403);
    const template = await a.post(`${ws}/checklist/template`).expect(201);
    expect(template.body.length).toBeGreaterThan(3);
    await a.post(`${ws}/checklist/template`).expect(400);
    const done = await a
      .patch(`${ws}/checklist/${template.body[0].id}`)
      .send({ isDone: true })
      .expect(200);
    expect(done.body[0].isDone).toBe(true);
    await customer.get(`${ws}/activity`).expect(403);

    // Internal notes never reach the customer.
    await a
      .post(`${ws}/messages`)
      .send({
        body: 'Ghi chú nội bộ: khách thích ánh sáng ngược',
        internal: true,
      })
      .expect(201);
    await customer
      .post(`${ws}/messages`)
      .send({ body: 'Lén ghi chú', internal: true })
      .expect(403);
    await customer
      .post(`${ws}/messages`)
      .send({ body: 'Mình sẽ đến sớm 10 phút' })
      .expect(201);
    const customerView = await customer.get(`${ws}/messages`).expect(200);
    expect(customerView.body).toHaveLength(1);
    expect(customerView.body[0].mine).toBe(true);
    expect((await a.get(`${ws}/messages`).expect(200)).body).toHaveLength(2);
    expect(
      (await notifications(customer)).rows.some(
        (row) => row.type === 'NEW_MESSAGE',
      ),
    ).toBe(false);
    const photographerInbox = await notifications(a);
    const message = photographerInbox.rows.find(
      (row) => row.type === 'NEW_MESSAGE',
    );
    expect(message?.link).toBe(`/staff/bookings/${id}`);

    // Shoot, then previews for the customer to choose from.
    await a
      .patch(`${staff}/status`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);
    await a.patch(`${staff}/status`).send({ status: 'SHOT' }).expect(200);
    const albumBefore = await customer.get('/api/v1/me/albums').expect(200);
    expect(albumBefore.body.rows[0]).toMatchObject({
      id,
      previewCount: 0,
      finalCount: 0,
      coverUrl: null,
    });
    await a
      .patch(`${staff}/status`)
      .send({ status: 'PHOTO_SELECTION' })
      .expect(400);
    await a
      .post(`${staff}/photos/upload-url`)
      .send({
        fileName: 'f.png',
        contentType: 'image/png',
        sizeBytes: png.length,
        kind: 'FINAL',
      })
      .expect(400);
    const previews = [];
    for (let i = 0; i < 3; i++)
      previews.push(await upload(a, `${staff}/photos`, { kind: 'PREVIEW' }));
    expect((await customer.get(`${ws}/photos`).expect(200)).body).toHaveLength(
      0,
    );
    await a
      .patch(`${staff}/status`)
      .send({ status: 'PHOTO_SELECTION' })
      .expect(200);
    expect(
      (await notifications(customer)).rows.some(
        (row) => row.type === 'SELECTION_READY',
      ),
    ).toBe(true);
    expect(sent).toContain(email('customer'));
    const gallery = await customer.get(`${ws}/photos`).expect(200);
    expect(gallery.body).toHaveLength(3);
    expect(gallery.body[0].url).toMatch(/^http/);
    const albumReady = await customer.get('/api/v1/me/albums').expect(200);
    expect(albumReady.body.rows[0].previewCount).toBe(3);
    expect(albumReady.body.rows[0].coverUrl).toMatch(/^http/);
    expect(
      (
        await customer
          .get('/api/v1/me/albums')
          .query({ q: booking.code })
          .expect(200)
      ).body.total,
    ).toBe(1);
    expect((await other.get('/api/v1/me/albums').expect(200)).body.total).toBe(
      0,
    );

    // Selection is the customer's (or admin's) call and respects the package.
    await a.patch(`${staff}/status`).send({ status: 'EDITING' }).expect(400);
    await a
      .put(`${ws}/selection`)
      .send({ photoIds: previews.slice(0, 1) })
      .expect(403);
    await customer
      .put(`${ws}/selection`)
      .send({ photoIds: previews })
      .expect(400);
    await customer
      .put(`${ws}/selection`)
      .send({ photoIds: [randomUUID()] })
      .expect(400);
    const selected = await customer
      .put(`${ws}/selection`)
      .send({ photoIds: previews.slice(0, 2), note: 'Làm sáng da' })
      .expect(200);
    expect(selected.body.counts.selected).toBe(2);
    await a
      .post(`${staff}/photos/upload-url`)
      .send({
        fileName: 'late.png',
        contentType: 'image/png',
        sizeBytes: png.length,
        kind: 'PREVIEW',
      })
      .expect(400);
    await a.patch(`${staff}/status`).send({ status: 'EDITING' }).expect(200);
    await a.delete(`${staff}/photos/${previews[0]}`).expect(400);

    // Finals stay hidden from the customer until delivery.
    const final = await upload(a, `${staff}/photos`, { kind: 'FINAL' });
    const beforeDelivery = await customer.get(`${ws}/photos`).expect(200);
    expect(
      beforeDelivery.body.some(
        (photo: { kind: string }) => photo.kind === 'FINAL',
      ),
    ).toBe(false);
    await customer.get(`${ws}/photos/${final}/download`).expect(404);
    await other.get(`${ws}/photos/${final}/download`).expect(404);
    await a.get(`${ws}/photos/${final}/download`).expect(403);
    await customer.post(`${ws}/approve`).expect(400);
    await a.patch(`${staff}/status`).send({ status: 'DELIVERED' }).expect(200);
    const delivered = await customer.get(ws).expect(200);
    expect(delivered.body.deliveredAt).toBeTruthy();
    expect(delivered.body.permissions.approveDelivery).toBe(true);
    const download = await customer
      .get(`${ws}/photos/${final}/download`)
      .expect(200);
    expect(download.body.expiresInSeconds).toBe(900);
    const file = await fetch(download.body.url);
    expect(file.ok).toBe(true);
    expect(file.headers.get('content-disposition')).toContain('attachment');
    expect(
      (await customer.get('/api/v1/me/albums').expect(200)).body.rows[0]
        .finalCount,
    ).toBe(1);

    // A revision sends the shoot back to editing until a new final exists.
    await a
      .post(`${ws}/photos/${final}/revision`)
      .send({ note: 'Không được' })
      .expect(403);
    await customer
      .post(`${ws}/photos/${final}/revision`)
      .send({ note: 'Giảm độ bão hòa' })
      .expect(201);
    expect((await customer.get(ws).expect(200)).body.status).toBe('EDITING');
    expect(
      (await notifications(a)).rows.some(
        (row) => row.type === 'REVISION_REQUESTED',
      ),
    ).toBe(true);
    await customer.post(`${ws}/approve`).expect(400);
    const replacement = await upload(a, `${staff}/photos`, { kind: 'FINAL' });
    const duringRevision = await customer.get(`${ws}/photos`).expect(200);
    expect(
      duringRevision.body.some(
        (photo: { id: string }) => photo.id === replacement,
      ),
    ).toBe(false);
    const albumDuringRevision = await customer
      .get('/api/v1/me/albums')
      .expect(200);
    expect(albumDuringRevision.body.rows[0].finalCount).toBe(1);
    expect(albumDuringRevision.body.rows[0].coverUrl).toMatch(/^http/);
    await customer.get(`${ws}/photos/${final}/download`).expect(200);
    await customer.get(`${ws}/photos/${replacement}/download`).expect(404);
    await a.patch(`${staff}/photos/${final}/resolve`).expect(200);
    await a.patch(`${staff}/status`).send({ status: 'DELIVERED' }).expect(200);
    const approved = await customer.post(`${ws}/approve`).expect(201);
    expect(approved.body.status).toBe('COMPLETED');
    expect(approved.body.customerApprovedAt).toBeTruthy();
    await customer.post(`${ws}/approve`).expect(400);

    const timeline = await admin.get(`${ws}/activity`).expect(200);
    const types = timeline.body.map((entry: { type: string }) => entry.type);
    for (const type of [
      'BRIEF_UPDATED',
      'CHECKLIST_DONE',
      'PHOTOS_UPLOADED',
      'SELECTION_SUBMITTED',
      'REVISION_REQUESTED',
      'REVISION_RESOLVED',
      'DELIVERY_APPROVED',
      'COMPLETED',
    ])
      expect(types).toContain(type);
    expect(
      timeline.body.filter(
        (entry: { type: string; message: string }) =>
          entry.type === 'PHOTOS_UPLOADED' && entry.message.includes('preview'),
      ),
    ).toHaveLength(1);

    // Notification inbox operations stay per user.
    const inbox = await notifications(a);
    expect(inbox.unread).toBeGreaterThan(0);
    const first = inbox.rows[0] as unknown as { id: string };
    await customer
      .patch(`/api/v1/me/notifications/${first.id}/read`)
      .expect(404);
    await a.patch(`/api/v1/me/notifications/${first.id}/read`).expect(200);
    await a.post('/api/v1/me/notifications/read-all').expect(201);
    expect(
      (await a.get('/api/v1/me/notifications/unread-count').expect(200)).body
        .unread,
    ).toBe(0);

    const stats = await a.get('/api/v1/staff/profile/stats').expect(200);
    expect(stats.body.completedTotal).toBe(1);
    expect(stats.body.onTimeRate).toBe(100);
    expect(stats.body.revisionRate).toBe(100);
  });

  it('enforces days off, daily capacity and deadline reminders', async () => {
    const { admin, a } = agents;
    const day = new Date(Date.now() + 10 * 86400000 + 7 * 3600000)
      .toISOString()
      .slice(0, 10);
    const at = (hour: number) =>
      new Date(`${day}T${String(hour).padStart(2, '0')}:00:00+07:00`);
    const weekday = new Date(`${day}T12:00:00+07:00`).getUTCDay();
    await a
      .patch('/api/v1/staff/schedule/weekly')
      .send({ slots: [{ weekday, startMinute: 8 * 60, endMinute: 20 * 60 }] })
      .expect(200);
    await a
      .patch('/api/v1/staff/profile')
      .send({
        maxShootsPerDay: 1,
        headline: 'Chân dung ánh sáng tự nhiên',
        specialties: ['Chân dung', ' Gia đình ', 'Chân dung'],
        serviceAreas: ['TP. Hồ Chí Minh'],
      })
      .expect(200)
      .then((response) =>
        expect(response.body.specialties).toEqual(['Chân dung', 'Gia đình']),
      );
    const equipment = await a
      .post('/api/v1/staff/profile/equipment')
      .send({ category: 'CAMERA', name: 'Sony A7 IV' })
      .expect(201);
    expect(equipment.body.equipment).toHaveLength(1);
    await agents.b
      .delete(
        `/api/v1/staff/profile/equipment/${equipment.body.equipment[0].id}`,
      )
      .expect(404);

    const first = await admin
      .post('/api/v1/admin/bookings')
      .send({
        photographerId: profileId,
        customerName: 'Khách 1',
        location: 'Studio',
        startAt: at(9).toISOString(),
        endAt: at(11).toISOString(),
      })
      .expect(201);
    bookingIds.push(first.body.id);
    expect(first.body.deliveryDueAt).toBeTruthy();
    expect(
      (await notifications(a)).rows.some(
        (row) =>
          row.type === 'SHOOT_ASSIGNED' && row.bookingId === first.body.id,
      ),
    ).toBe(true);
    // The daily cap of one shoot blocks a second booking that day.
    await admin
      .post('/api/v1/admin/bookings')
      .send({
        photographerId: profileId,
        customerName: 'Khách 2',
        location: 'Studio',
        startAt: at(14).toISOString(),
        endAt: at(16).toISOString(),
      })
      .expect(400);

    // A day off cannot hide an existing shoot, and covers whole days.
    await a
      .post('/api/v1/staff/schedule/blocks')
      .send({ kind: 'DAY_OFF', startAt: day, endAt: day })
      .expect(409);
    const nextDay = new Date(at(12).getTime() + 86400000 + 7 * 3600000)
      .toISOString()
      .slice(0, 10);
    const off = await a
      .post('/api/v1/staff/schedule/blocks')
      .send({
        kind: 'DAY_OFF',
        startAt: nextDay,
        endAt: nextDay,
        reason: 'Nghỉ phép',
      })
      .expect(201);
    const block = off.body.blocks.find(
      (item: { kind: string }) => item.kind === 'DAY_OFF',
    );
    expect(
      new Date(block.endAt).getTime() - new Date(block.startAt).getTime(),
    ).toBe(86400000);
    await a
      .post('/api/v1/staff/schedule/blocks')
      .send({
        startAt: new Date(`${nextDay}T10:00:00+07:00`).toISOString(),
        endAt: new Date(`${nextDay}T11:00:00+07:00`).toISOString(),
      })
      .expect(409);
    const calendar = await a
      .get(
        `/api/v1/staff/schedule?from=${at(0).toISOString()}&to=${new Date(at(0).getTime() + 3 * 86400000).toISOString()}`,
      )
      .expect(200);
    expect(
      calendar.body.bookings.map((item: { id: string }) => item.id),
    ).toContain(first.body.id);

    // Calendar/kanban list filters.
    const filtered = await a
      .get(
        `/api/v1/staff/bookings?statuses=ASSIGNED,CONFIRMED&from=${at(0).toISOString()}&to=${at(23).toISOString()}&perPage=200`,
      )
      .expect(200);
    expect(filtered.body.rows.map((row: { id: string }) => row.id)).toEqual([
      first.body.id,
    ]);
    await a.get('/api/v1/staff/bookings?statuses=NOPE').expect(400);

    // Overdue post-production triggers one reminder only.
    await prisma.shootBooking.update({
      where: { id: first.body.id },
      data: {
        status: 'EDITING',
        deliveryDueAt: new Date(Date.now() - 3600000),
      },
    });
    const workspace = app.get(WorkspaceService);
    await workspace.sendDeadlineReminders();
    await workspace.sendDeadlineReminders();
    const overdue = (await notifications(a)).rows.filter(
      (row) =>
        row.type === 'DEADLINE_OVERDUE' && row.bookingId === first.body.id,
    );
    expect(overdue).toHaveLength(1);
    const dashboard = await a.get('/api/v1/staff/dashboard').expect(200);
    expect(
      dashboard.body.deadlines.overdue.map((item: { id: string }) => item.id),
    ).toContain(first.body.id);
    expect(
      dashboard.body.actions.some(
        (item: { id: string; action: string }) =>
          item.id === first.body.id && item.action === 'UPLOAD_FINALS',
      ),
    ).toBe(true);
  });

  it('runs portfolio submission and review with cover and ordering', async () => {
    const { admin, a, b } = agents;
    const slug = `ws-portfolio-${suffix}`;
    const created = await a
      .post('/api/v1/staff/portfolios')
      .send({ slug, title: 'Bộ ảnh duyệt thử' })
      .expect(201);
    portfolioId = created.body.id;
    const base = `/api/v1/staff/portfolios/${portfolioId}`;
    await a.post(`${base}/submit`).expect(400);
    const first = await upload(a, `${base}/photos`);
    const second = await upload(a, `${base}/photos`);
    await b.post(`/api/v1/staff/portfolios/${portfolioId}/submit`).expect(404);
    await a.patch(`${base}/cover`).send({ photoId: randomUUID() }).expect(400);
    await a.patch(`${base}/cover`).send({ photoId: second }).expect(200);
    await a
      .put(`${base}/photos/order`)
      .send({ photoIds: [first] })
      .expect(400);
    const ordered = await a
      .put(`${base}/photos/order`)
      .send({ photoIds: [second, first] })
      .expect(200);
    expect(
      ordered.body.photos.map((photo: { id: string }) => photo.id),
    ).toEqual([second, first]);
    const submitted = await a.post(`${base}/submit`).expect(201);
    expect(submitted.body.status).toBe('PENDING_REVIEW');
    expect(
      (await notifications(admin)).rows.some(
        (row) => row.type === 'PORTFOLIO_SUBMITTED',
      ),
    ).toBe(true);
    const adminPath = `/api/v1/admin/portfolios/${portfolioId}/status`;
    await admin.patch(adminPath).send({ status: 'REJECTED' }).expect(400);
    await admin
      .patch(adminPath)
      .send({ status: 'REJECTED', note: 'Cần thêm ảnh toàn cảnh' })
      .expect(200);
    const rejected = await a.get(base).expect(200);
    expect(rejected.body.status).toBe('REJECTED');
    expect(rejected.body.reviewNote).toBe('Cần thêm ảnh toàn cảnh');
    expect(
      (await notifications(a)).rows.some(
        (row) => row.type === 'PORTFOLIO_REVIEWED',
      ),
    ).toBe(true);
    await a.post(`${base}/submit`).expect(201);
    await admin.patch(adminPath).send({ status: 'APPROVED' }).expect(200);
    const listed = await request(app.getHttpServer())
      .get(`/api/v1/portfolios?q=${slug}`)
      .expect(200);
    expect(listed.body.rows[0].coverPhotoId).toBe(second);
    expect(listed.body.rows[0].reviewNote).toBeUndefined();
    // Editing content sends an approved set back to draft.
    await a.patch(base).send({ title: 'Đã đổi tên' }).expect(200);
    expect((await a.get(base).expect(200)).body.status).toBe('DRAFT');
  });
});
