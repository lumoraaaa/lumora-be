import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Server as HttpServer } from 'node:http';
import { Prisma } from '../src/generated/prisma/client.js';

vi.hoisted(() => {
  process.env.AI_CHAT_ENABLED = 'true';
  process.env.AI_CHAT_PROVIDER = 'fake';
});

const { AppModule } = await import('../src/app.module.js');
const { AuthRateLimitService } =
  await import('../src/modules/auth/auth-rate-limit.service.js');
const { hashPassword } = await import('../src/modules/auth/password.js');
const { PrismaService } =
  await import('../src/modules/database/prisma.service.js');
const { AiSettingsService } =
  await import('../src/modules/ai/ai-settings.service.js');
const { AiLimitsService } =
  await import('../src/modules/ai/ai-limits.service.js');
const { FakeProvider } =
  await import('../src/modules/ai/providers/fake.provider.js');
type FakeStep = import('../src/modules/ai/providers/fake.provider.js').FakeStep;
type LlmRequest =
  import('../src/modules/ai/providers/llm-provider.js').LlmRequest;

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

type Event = { type: string; [key: string]: any };
const parseEvents = (body: string): Event[] =>
  body
    .split('\n\n')
    .map((chunk) => chunk.split('\n').find((line) => line.startsWith('data: ')))
    .filter((line): line is string => Boolean(line))
    .map((line) => JSON.parse(line.slice(6)));

/** Collects the raw SSE body (supertest does not buffer text/event-stream). */
const sse = (req: request.Test) =>
  req.buffer(true).parse((res, callback) => {
    let data = '';
    res.setEncoding('utf8');
    res.on('data', (chunk: string) => (data += chunk));
    res.on('end', () => callback(null, data));
  });

/** Last tool results the model received in this request. */
const lastToolResults = (req: LlmRequest) =>
  (req.messages.at(-1)?.content ?? [])
    .filter((part) => part.type === 'tool_result')
    .map((part) => (part as { output: any }).output);

describe('AI assistant (e2e)', () => {
  let app: INestApplication<HttpServer>;
  let prisma: InstanceType<typeof PrismaService>;
  let settings: InstanceType<typeof AiSettingsService>;
  let steps: ((req: LlmRequest) => FakeStep)[] = [];
  const requests: LlmRequest[] = [];
  const suffix = randomUUID().slice(0, 8);
  const email = (name: string) => `ai-${name}-${suffix}@example.test`;
  const password = 'AiAssistant2026!';
  const day = new Date(Date.now() + 5 * 86_400_000 + 7 * 3_600_000)
    .toISOString()
    .slice(0, 10);
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  let studioBefore: { openingHours: unknown } | null = null;
  let categoryId = '';
  let packageId = '';
  let addOnId = '';

  const script = (...next: ((req: LlmRequest) => FakeStep)[]) => {
    steps = next;
  };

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
    settings = app.get(AiSettingsService);
    vi.spyOn(app.get(AuthRateLimitService), 'check').mockResolvedValue();
    vi.spyOn(app.get(AiLimitsService), 'hit').mockResolvedValue(true);
    settings.setProvider(
      'fake',
      new FakeProvider((req) => {
        requests.push(
          structuredClone({
            ...req,
            signal: undefined,
          }) as unknown as LlmRequest,
        );
        const step = steps.shift();
        return step ? step(req) : { text: 'Mình có thể giúp gì thêm?' };
      }),
    );
    await prisma.aiSettings.deleteMany({});

    studioBefore = await prisma.studioSettings.findUnique({
      where: { id: 'lumora' },
      select: { openingHours: true },
    });
    const previous = studioBefore?.openingHours;
    const hours =
      previous && typeof previous === 'object' && !Array.isArray(previous)
        ? (previous as Prisma.InputJsonObject)
        : {};
    await prisma.studioSettings.upsert({
      where: { id: 'lumora' },
      create: {
        id: 'lumora',
        openingHours: { [WEEKDAYS[weekday]]: '09:00-12:00' },
        contactPhone: '0900000000',
      },
      update: {
        openingHours: { ...hours, [WEEKDAYS[weekday]]: '09:00-12:00' },
      },
    });
    const category = await prisma.serviceCategory.create({
      data: { slug: `ai-test-${suffix}`, name: 'AI test' },
    });
    categoryId = category.id;
    const item = await prisma.servicePackage.create({
      data: {
        categoryId,
        slug: `ai-test-${suffix}`,
        name: 'Gói thử trợ lý',
        priceVnd: 1_234_000,
        durationMinutes: 60,
        deliveredPhotoCount: 12,
        editedPhotoCount: 3,
        status: 'PUBLISHED',
      },
    });
    packageId = item.id;
    addOnId = (
      await prisma.serviceAddOn.create({
        data: { packageId, name: 'Album thử', priceVnd: 266_000 },
      })
    ).id;
    for (const name of ['customer', 'photographer', 'admin'] as const)
      await prisma.user.create({
        data: {
          name: `AI ${name}`,
          email: email(name),
          role:
            name === 'photographer'
              ? 'PHOTOGRAPHER'
              : name === 'admin'
                ? 'ADMIN'
                : 'CUSTOMER',
          status: 'ACTIVE',
          passwordHash: await hashPassword(password),
          ...(name === 'photographer'
            ? {
                photographer: {
                  create: {
                    displayName: 'AI photographer',
                    weeklyHours: {
                      create: [
                        { weekday, startMinute: 9 * 60, endMinute: 12 * 60 },
                      ],
                    },
                  },
                },
              }
            : {}),
        },
      });
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { contains: suffix } },
      select: { id: true },
    });
    await prisma.aiConversation.deleteMany({
      where: {
        OR: [{ userId: { in: users.map((u) => u.id) } }, { model: 'fake' }],
      },
    });
    await prisma.aiSettings.deleteMany({});
    await prisma.photographerProfile.deleteMany({
      where: { user: { email: email('photographer') } },
    });
    await prisma.user.deleteMany({ where: { email: { contains: suffix } } });
    await prisma.serviceAddOn.deleteMany({ where: { packageId } });
    await prisma.servicePackage.deleteMany({ where: { id: packageId } });
    await prisma.serviceCategory.deleteMany({ where: { id: categoryId } });
    if (studioBefore)
      await prisma.studioSettings.update({
        where: { id: 'lumora' },
        data: {
          openingHours:
            studioBefore.openingHours === null
              ? Prisma.DbNull
              : (studioBefore.openingHours as Prisma.InputJsonValue),
        },
      });
    else await prisma.studioSettings.delete({ where: { id: 'lumora' } });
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

  it('reports status and serves a guest with real catalog and availability data', async () => {
    const status = await request(app.getHttpServer())
      .get('/api/v1/ai/status')
      .expect(200);
    expect(status.body).toMatchObject({ enabled: true, guestEnabled: true });

    const guest = request.agent(app.getHttpServer());
    const created = await guest.post('/api/v1/ai/conversations').expect(201);
    expect(String(created.headers['set-cookie'])).toContain('lumora_ai_guest=');
    const id = created.body.conversation.id as string;

    script(
      () => ({
        toolCalls: [
          {
            name: 'search_packages',
            input: { categorySlug: `ai-test-${suffix}`, budgetVnd: 1_500_000 },
          },
        ],
      }),
      (req) => {
        const [result] = lastToolResults(req);
        expect(result.ok).toBe(true);
        expect(result.data.packages[0]).toMatchObject({
          id: packageId,
          priceVnd: 1_234_000,
        });
        expect(result.data.packages[0]).not.toHaveProperty('depositPercent');
        expect(result.data.packages[0].addOnsWithinBudget).toEqual([
          'Album thử',
        ]);
        return {
          toolCalls: [
            { name: 'check_availability', input: { packageId, dateFrom: day } },
            {
              name: 'quote_booking',
              input: { packageId, addOnIds: [addOnId] },
            },
          ],
        };
      },
      (req) => {
        const [availability, quote] = lastToolResults(req);
        expect(availability.data.days[0].status).toBe('AVAILABLE');
        expect(availability.data.days[0].slots[0].label).toBe('09:00–10:00');
        expect(quote.data.totalVnd).toBe(1_500_000);
        return {
          text: 'Gói thử trợ lý giá 1.234.000 ₫, thêm album là 1.500.000 ₫. Còn khung 09:00–10:00.\nGỢI Ý: Xem ngày khác | Đặt lịch',
        };
      },
    );
    const turn = await sse(
      guest
        .post(`/api/v1/ai/conversations/${id}/messages`)
        .send({ text: 'Ngân sách 1,5 triệu thì có gói nào?' }),
    ).expect(200);
    expect(turn.headers['content-type']).toContain('text/event-stream');
    const events = parseEvents(turn.body as string);
    const types = events.map((event) => event.type);
    expect(types[0]).toBe('message.start');
    expect(types.at(-1)).toBe('message.end');
    expect(
      events
        .filter((e) => e.type === 'tool.status' && e.state === 'done')
        .map((e) => e.name)
        .sort(),
    ).toEqual(['check_availability', 'quote_booking', 'search_packages']);
    const blocks = events
      .filter((e) => e.type === 'ui.block')
      .map((e) => e.block);
    expect(blocks.map((block) => block.type)).toEqual([
      'service_cards',
      'time_slots',
      'price_breakdown',
    ]);
    expect(blocks[0].items[0]).toMatchObject({
      priceLabel: '1.234.000 ₫',
      url: `/services/ai-test-${suffix}`,
    });
    expect(blocks[1].bookingUrl).toBe(
      `/booking?package=ai-test-${suffix}&date=${day}`,
    );
    expect(blocks[2]).toMatchObject({
      totalLabel: '1.500.000 ₫',
      addOns: [{ name: 'Album thử', priceLabel: '266.000 ₫' }],
    });
    const text = events
      .filter((e) => e.type === 'text.delta')
      .map((e) => e.text)
      .join('');
    expect(text).not.toContain('GỢI Ý');
    expect(text).not.toContain('Lưu ý');
    expect(events.find((e) => e.type === 'quick_replies')?.items).toEqual([
      'Xem ngày khác',
      'Đặt lịch',
    ]);

    // Guests never get customer-only tools; the date calendar is in the prompt.
    expect(requests.at(-1)!.system.dynamic).toContain('Khách chưa đăng nhập');
    expect(requests.at(-1)!.system.dynamic).toContain('Lịch 14 ngày tới');

    const stored = await prisma.aiConversation.findUniqueOrThrow({
      where: { id },
      include: { messages: true, toolCalls: true },
    });
    expect(stored.userId).toBeNull();
    expect(stored.state).toMatchObject({
      packageId,
      date: day,
      addOnIds: [addOnId],
    });
    expect(stored.toolCalls.map((call) => call.status)).toEqual([
      'SUCCESS',
      'SUCCESS',
      'SUCCESS',
    ]);
    expect(stored.messages.find((m) => m.role === 'USER')?.content).toBe(
      'Ngân sách 1,5 triệu thì có gói nào?',
    );
    expect(
      stored.messages.find((m) => m.role === 'ASSISTANT')?.groundingFlags,
    ).toEqual([]);

    // History is resumable by its owner and hidden from everyone else.
    const current = await guest
      .get('/api/v1/ai/conversations/current')
      .expect(200);
    expect(current.body.conversation.id).toBe(id);
    expect(current.body.messages.map((m: { role: string }) => m.role)).toEqual([
      'USER',
      'ASSISTANT',
    ]);
    expect(current.body.messages[1].uiBlocks).toHaveLength(3);
    await request(app.getHttpServer())
      .get(`/api/v1/ai/conversations/${id}/messages`)
      .expect(404);
    const stranger = request.agent(app.getHttpServer());
    await stranger.post('/api/v1/ai/conversations').expect(201);
    await stranger.get(`/api/v1/ai/conversations/${id}/messages`).expect(404);
    await stranger
      .post(`/api/v1/ai/conversations/${id}/messages`)
      .send({ text: 'Xin chào' })
      .expect(404);

    // The next turn sees the previous transcript.
    script((req) => {
      expect(req.messages[0].content[0]).toMatchObject({
        type: 'text',
        text: 'Ngân sách 1,5 triệu thì có gói nào?',
      });
      expect(
        req.messages.some((m) =>
          m.content.some((p) => p.type === 'tool_result'),
        ),
      ).toBe(true);
      return { text: 'Bạn muốn chụp lúc mấy giờ?' };
    });
    await sse(
      guest
        .post(`/api/v1/ai/conversations/${id}/messages`)
        .send({ text: 'Còn giờ nào khác không?' }),
    ).expect(200);
  });

  it('does not turn an unspecified budget into a zero-price filter', async () => {
    const guest = request.agent(app.getHttpServer());
    const id = (await guest.post('/api/v1/ai/conversations').expect(201)).body
      .conversation.id as string;

    script(
      () => ({
        toolCalls: [
          {
            name: 'search_packages',
            input: { categorySlug: `ai-test-${suffix}`, budgetVnd: 0 },
          },
        ],
      }),
      (req) => {
        const [result] = lastToolResults(req);
        expect(result.ok).toBe(true);
        expect(result.data.budgetAppliedVnd).toBeNull();
        expect(result.data.overBudget).toEqual([]);
        expect(result.data.packages[0].id).toBe(packageId);
        return {
          toolCalls: [
            { name: 'check_availability', input: { packageId, dateFrom: day } },
          ],
        };
      },
      (req) => {
        const [result] = lastToolResults(req);
        expect(result.ok).toBe(true);
        expect(result.data.days[0].status).toBe('AVAILABLE');
        return { text: 'Gói đã chọn còn lịch trống trong ngày này.' };
      },
    );

    const turn = await sse(
      guest
        .post(`/api/v1/ai/conversations/${id}/messages`)
        .send({ text: `Tôi muốn đặt gói này vào ngày ${day}.` }),
    ).expect(200);
    const blocks = parseEvents(turn.body as string)
      .filter((event) => event.type === 'ui.block')
      .map((event) => event.block);
    expect(blocks.map((block) => block.type)).toEqual([
      'service_cards',
      'time_slots',
    ]);
    const stored = await prisma.aiConversation.findUniqueOrThrow({
      where: { id },
      select: { state: true },
    });
    expect(stored.state).toMatchObject({ packageId, date: day });
  });

  it('returns tool errors to the model and flags invented prices and booking claims', async () => {
    const guest = request.agent(app.getHttpServer());
    const id = (await guest.post('/api/v1/ai/conversations').expect(201)).body
      .conversation.id;
    script(
      () => ({
        toolCalls: [
          {
            name: 'check_availability',
            input: { packageId, dateFrom: '2020-01-01' },
          },
          { name: 'drop_database', input: {} },
        ],
      }),
      (req) => {
        const [past, unknown] = lastToolResults(req);
        expect(past).toMatchObject({
          ok: false,
          error: { code: 'OUT_OF_RANGE' },
        });
        expect(unknown).toMatchObject({
          ok: false,
          error: { code: 'VALIDATION' },
        });
        return { text: 'Mình đã đặt lịch cho bạn với giá ưu đãi 999.000 ₫.' };
      },
    );
    const events = parseEvents(
      (
        await sse(
          guest
            .post(`/api/v1/ai/conversations/${id}/messages`)
            .send({ text: 'Đặt giúp mình hôm qua' }),
        ).expect(200)
      ).body,
    );
    const text = events
      .filter((e) => e.type === 'text.delta')
      .map((e) => e.text)
      .join('');
    expect(text).toContain('trợ lý không tạo hay thay đổi lịch hẹn');
    const message = await prisma.aiMessage.findFirstOrThrow({
      where: { conversationId: id, role: 'ASSISTANT' },
    });
    expect(message.groundingFlags).toEqual([
      'UNGROUNDED_AMOUNT:999000',
      'UNEXECUTED_ACTION_CLAIM',
    ]);
    const calls = await prisma.aiToolCall.findMany({
      where: { conversationId: id },
      orderBy: { name: 'asc' },
    });
    expect(calls.map((call) => [call.name, call.status]).sort()).toEqual([
      ['check_availability', 'ERROR'],
      ['drop_database', 'DENIED'],
    ]);
  });

  it('stops tool loops at the configured limit and answers', async () => {
    await prisma.aiSettings.create({
      data: {
        id: 'lumora',
        provider: 'fake',
        model: 'fake',
        maxModelCallsPerTurn: 2,
      },
    });
    const guest = request.agent(app.getHttpServer());
    const id = (await guest.post('/api/v1/ai/conversations').expect(201)).body
      .conversation.id;
    const loop = () => ({
      toolCalls: [{ name: 'get_studio_info', input: {} }],
    });
    script(loop, loop, loop);
    const events = parseEvents(
      (
        await sse(
          guest
            .post(`/api/v1/ai/conversations/${id}/messages`)
            .send({ text: 'Studio ở đâu?' }),
        ).expect(200)
      ).body,
    );
    expect(
      events.filter((e) => e.type === 'tool.status' && e.state === 'done'),
    ).toHaveLength(1);
    expect(requests.at(-1)!.system.dynamic).toContain('KHÔNG gọi thêm công cụ');
    expect(events.at(-1)).toMatchObject({ type: 'message.end' });
    await prisma.aiSettings.deleteMany({});
  });

  it('falls back when disabled, the provider fails, or a turn is already running', async () => {
    const admin = await login('admin');
    const view = await admin.get('/api/v1/admin/ai/settings').expect(200);
    expect(JSON.stringify(view.body)).not.toMatch(/sk-|apiKey/i);
    expect(view.body.providers.map((p: { id: string }) => p.id)).toContain(
      'anthropic',
    );
    expect(
      view.body.providers.find((p: { id: string }) => p.id === 'openai'),
    ).toMatchObject({
      configured: false,
      defaultModel: 'gpt-6-luna',
      models: expect.arrayContaining(['gpt-6-luna']),
    });
    // Switching provider without a model picks that provider's default.
    const switched = await admin
      .patch('/api/v1/admin/ai/settings')
      .send({ provider: 'openai' })
      .expect(200);
    expect(switched.body).toMatchObject({
      provider: 'openai',
      model: 'gpt-6-luna',
    });
    expect(
      (await request(app.getHttpServer()).get('/api/v1/ai/status')).body
        .enabled,
    ).toBe(false);
    await admin
      .patch('/api/v1/admin/ai/settings')
      .send({ enabled: false, provider: 'fake', model: 'fake' })
      .expect(200);
    expect(
      (await request(app.getHttpServer()).get('/api/v1/ai/status')).body
        .enabled,
    ).toBe(false);

    const guest = request.agent(app.getHttpServer());
    const id = (await guest.post('/api/v1/ai/conversations').expect(201)).body
      .conversation.id;
    const disabled = parseEvents(
      (
        await sse(
          guest
            .post(`/api/v1/ai/conversations/${id}/messages`)
            .send({ text: 'Xin chào' }),
        ).expect(200)
      ).body,
    );
    expect(disabled[0]).toMatchObject({
      type: 'error',
      code: 'AI_UNAVAILABLE',
    });
    expect(
      disabled[0].fallback.map((block: { type: string }) => block.type),
    ).toEqual(['actions', 'human_support']);

    await admin
      .patch('/api/v1/admin/ai/settings')
      .send({ enabled: true })
      .expect(200);
    script(() => ({ error: new Error('network down') }));
    const failed = parseEvents(
      (
        await sse(
          guest
            .post(`/api/v1/ai/conversations/${id}/messages`)
            .send({ text: 'Xin chào' }),
        ).expect(200)
      ).body,
    );
    expect(failed.map((e) => e.type)).toEqual([
      'message.start',
      'error',
      'message.end',
    ]);
    expect(failed[1]).toMatchObject({ code: 'AI_UNAVAILABLE' });

    const limits = app.get(AiLimitsService);
    const lock = await limits.acquireTurn(id);
    await guest
      .post(`/api/v1/ai/conversations/${id}/messages`)
      .send({ text: 'Xin chào' })
      .expect(409);
    await limits.releaseTurn(id, lock!);

    await guest
      .post(`/api/v1/ai/conversations/${id}/messages`)
      .send({ text: 'x'.repeat(1001) })
      .expect(400);
    await (
      await login('customer')
    )
      .get('/api/v1/admin/ai/settings')
      .expect(403);
    await prisma.aiSettings.deleteMany({});
  });

  it('attaches a guest conversation to the customer who signs in and refuses photographers', async () => {
    const agent = request.agent(app.getHttpServer());
    const id = (await agent.post('/api/v1/ai/conversations').expect(201)).body
      .conversation.id;
    await agent
      .post('/api/v1/auth/login')
      .send({ email: email('customer'), password })
      .expect(200);
    script(
      (req) => {
        expect(req.system.dynamic).toContain(
          'Khách đã đăng nhập (tên hiển thị: AI customer)',
        );
        return {
          toolCalls: [
            {
              name: 'request_human_support',
              input: { reason: 'Khách muốn gặp nhân viên' },
            },
          ],
        };
      },
      (req) => {
        expect(lastToolResults(req)[0].data.canOpenTicket).toBe(true);
        return { text: 'Bạn có thể gửi yêu cầu hỗ trợ để nhân viên phản hồi.' };
      },
    );
    const events = parseEvents(
      (
        await sse(
          agent
            .post(`/api/v1/ai/conversations/${id}/messages`)
            .send({ text: 'Cho mình gặp nhân viên' }),
        ).expect(200)
      ).body,
    );
    expect(events.find((e) => e.type === 'ui.block')?.block).toMatchObject({
      type: 'human_support',
      supportUrl: '/account/support/new',
    });
    const customer = await prisma.user.findUniqueOrThrow({
      where: { email: email('customer') },
    });
    expect(
      (await prisma.aiConversation.findUniqueOrThrow({ where: { id } })).userId,
    ).toBe(customer.id);

    // After sign-out the conversation belongs to the account, not the browser.
    await agent.post('/api/v1/auth/logout').expect(200);
    await agent.get(`/api/v1/ai/conversations/${id}/messages`).expect(404);

    const photographer = await login('photographer');
    await photographer.post('/api/v1/ai/conversations').expect(403);
  });
});
