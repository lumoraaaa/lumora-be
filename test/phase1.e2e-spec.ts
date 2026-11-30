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

describe('Phase 1 workflow (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: PrismaService;
  const suffix = randomUUID().slice(0, 8);
  const customerEmail = `customer-${suffix}@example.test`;
  const adminEmail = `admin-${suffix}@example.test`;
  const staffEmail = `staff-${suffix}@example.test`;
  const categorySlug = `test-${suffix}`;
  const packageSlug = `test-package-${suffix}`;

  async function latestMailToken(email: string): Promise<string> {
    const mailbox = (await fetch(
      'http://localhost:8025/api/v1/messages?limit=50',
    ).then((response) => response.json())) as {
      messages: { ID: string; To: { Address: string }[] }[];
    };
    const message = mailbox.messages.find((value) =>
      value.To.some((to) => to.Address === email),
    );
    expect(message).toBeDefined();
    const mail = (await fetch(
      `http://localhost:8025/api/v1/message/${message!.ID}`,
    ).then((response) => response.json())) as { Text: string };
    const token = new URL(
      mail.Text.match(/https?:\/\/\S+/)![0],
    ).searchParams.get('token');
    expect(token).toBeTruthy();
    return token!;
  }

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
    await prisma.user.create({
      data: {
        email: adminEmail,
        name: 'Test Admin',
        role: 'ADMIN',
        passwordHash: await hashPassword('TestAdminPassword2026!'),
      },
    });
  });

  afterAll(async () => {
    await prisma.servicePackage.deleteMany({ where: { slug: packageSlug } });
    await prisma.serviceCategory.deleteMany({ where: { slug: categorySlug } });
    const staff = await prisma.user.findUnique({
      where: { email: staffEmail },
    });
    if (staff)
      await prisma.photographerProfile.deleteMany({
        where: { userId: staff.id },
      });
    await prisma.user.deleteMany({
      where: { email: { in: [customerEmail, adminEmail, staffEmail] } },
    });
    await app.close();
  });

  it('enforces roles, rotates sessions, publishes services, and accepts staff invitation', async () => {
    const server = app.getHttpServer();
    const customer = request.agent(server);
    await customer
      .post('/api/v1/auth/register')
      .send({
        name: 'Test Customer',
        email: customerEmail,
        password: 'CustomerPassword2026!',
      })
      .expect(201);
    await customer.get('/api/v1/auth/me').expect(200);
    await customer.get('/api/v1/admin/packages').expect(403);
    await customer.get('/api/v1/admin/packages/table').expect(403);
    await customer.post('/api/v1/auth/refresh').expect(200);
    await customer.get('/api/v1/auth/me').expect(200);
    await customer.post('/api/v1/auth/logout').expect(200);
    await customer.get('/api/v1/auth/me').expect(401);
    await customer.post('/api/v1/auth/refresh').expect(401);
    await request(server)
      .post('/api/v1/auth/forgot-password')
      .send({ email: customerEmail })
      .expect(200);
    const resetToken = await latestMailToken(customerEmail);
    await request(server)
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, password: 'NewCustomerPassword2026!' })
      .expect(200);
    await request(server)
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, password: 'AnotherPassword2026!' })
      .expect(400);
    await customer
      .post('/api/v1/auth/login')
      .send({ email: customerEmail, password: 'CustomerPassword2026!' })
      .expect(401);
    await customer
      .post('/api/v1/auth/login')
      .send({ email: customerEmail, password: 'NewCustomerPassword2026!' })
      .expect(200);

    const admin = request.agent(server);
    await admin
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password: 'TestAdminPassword2026!' })
      .expect(200);
    const categoryResponse = await admin
      .post('/api/v1/admin/categories')
      .send({ slug: categorySlug, name: 'Test Category' })
      .expect(201);
    const categoryTable = await admin
      .get('/api/v1/admin/categories/table')
      .query({ q: categorySlug, status: 'active', page: 1, perPage: 1 })
      .expect(200);
    expect(categoryTable.body.total).toBe(1);
    expect(categoryTable.body.rows[0].id).toBe(categoryResponse.body.id);
    await admin
      .get('/api/v1/admin/categories/table')
      .query({ perPage: 101 })
      .expect(400);
    const draft = await admin
      .post('/api/v1/admin/packages')
      .send({
        categoryId: categoryResponse.body.id,
        slug: packageSlug,
        name: 'Test Package',
        priceVnd: 1000000,
        durationMinutes: 60,
        deliveredPhotoCount: 10,
        editedPhotoCount: 5,
        depositPercent: 30,
      })
      .expect(201);
    await request(server).get(`/api/v1/packages/${packageSlug}`).expect(404);
    await admin
      .patch(`/api/v1/admin/packages/${draft.body.id}`)
      .send({ status: 'PUBLISHED' })
      .expect(200);
    await request(server).get(`/api/v1/packages/${packageSlug}`).expect(200);
    const packageTable = await admin
      .get('/api/v1/admin/packages/table')
      .query({
        q: packageSlug,
        status: 'PUBLISHED',
        sort: 'priceVnd',
        order: 'desc',
      })
      .expect(200);
    expect(packageTable.body.total).toBe(1);
    expect(packageTable.body.rows[0].id).toBe(draft.body.id);

    const invite = await admin
      .post('/api/v1/admin/photographers')
      .send({
        email: staffEmail,
        name: 'Test Staff',
        displayName: 'Staff Studio',
        styles: ['portrait'],
      })
      .expect(201);
    const staffTable = await admin
      .get('/api/v1/admin/photographers/table')
      .query({ q: staffEmail, status: 'INVITED', page: 1, perPage: 10 })
      .expect(200);
    expect(staffTable.body.total).toBe(1);
    expect(staffTable.body.rows[0].id).toBe(invite.body.id);
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email: staffEmail, password: 'UnacceptedPassword2026!' })
      .expect(401);
    const token = await latestMailToken(staffEmail);
    await request(server)
      .post('/api/v1/auth/accept-invite')
      .send({ token, password: 'StaffPassword2026!' })
      .expect(200);
    const staff = request.agent(server);
    await staff
      .post('/api/v1/auth/login')
      .send({ email: staffEmail, password: 'StaffPassword2026!' })
      .expect(200);
    await staff.get('/api/v1/staff/profile').expect(200);
    await staff
      .patch('/api/v1/staff/profile')
      .send({ bio: 'Portrait specialist' })
      .expect(200);
    await staff.get('/api/v1/admin/photographers').expect(403);
    await admin
      .patch(`/api/v1/admin/photographers/${invite.body.id}/status`)
      .send({ status: 'SUSPENDED' })
      .expect(200);
    await staff.get('/api/v1/staff/profile').expect(401);
    expect(invite.body.user.status).toBe('INVITED');
  }, 30000);
});
