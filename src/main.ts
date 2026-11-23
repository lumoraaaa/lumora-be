import { randomUUID } from 'node:crypto';
import { ForbiddenException, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { env } from './config/env.js';
import { ApiExceptionFilter } from './config/api-exception.filter.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableCors({ origin: env.FRONTEND_ORIGIN, credentials: true });
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.use((request: Request, _response: Response, next: NextFunction) => {
    const origin = request.get('origin');
    if (
      origin &&
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      origin !== env.FRONTEND_ORIGIN
    ) {
      return next(new ForbiddenException('Origin not allowed'));
    }
    next();
  });
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('x-request-id', randomUUID());
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Lumora API')
    .setDescription('API for the Lumora photography studio')
    .setVersion('0.1.0')
    .build();
  SwaggerModule.setup(
    'api/docs',
    app,
    SwaggerModule.createDocument(app, swaggerConfig),
  );

  await app.listen(env.PORT);
}
await bootstrap();
