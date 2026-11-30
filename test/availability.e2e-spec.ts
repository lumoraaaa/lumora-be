import cookieParser from 'cookie-parser';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Server as HttpServer } from 'node:http';
import { AppModule } from '../src/app.module.js';
import { AvailabilityService } from '../src/modules/availability/availability.service.js';

describe('Public availability API (e2e)', () => {
  let app: INestApplication<HttpServer>;
  const get = vi.fn().mockResolvedValue({
    packageId: '00000000-0000-4000-8000-000000000001',
    date: '2026-11-24',
    durationMinutes: 60,
    bookingBufferMinutes: 15,
    slots: [],
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AvailabilityService)
      .useValue({ get })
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
  });

  afterAll(async () => app.close());

  it('allows unauthenticated access and validates the query', async () => {
    const endpoint = '/api/v1/availability';
    const packageId = '00000000-0000-4000-8000-000000000001';
    const response = await request(app.getHttpServer())
      .get(endpoint)
      .query({ packageId, date: '2026-11-24' })
      .expect(200);
    expect(response.body.slots).toEqual([]);
    expect(get).toHaveBeenCalledWith({ packageId, date: '2026-11-24' });
    await request(app.getHttpServer())
      .get(endpoint)
      .query({ packageId, date: '24-11-2026' })
      .expect(400);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
