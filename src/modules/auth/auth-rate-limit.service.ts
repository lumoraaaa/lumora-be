import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { RedisService } from '../redis/redis.service.js';

@Injectable()
export class AuthRateLimitService {
  constructor(private readonly redis: RedisService) {}

  async check(
    request: Request,
    action: string,
    limit: number,
    windowSeconds: number,
  ): Promise<void> {
    if (
      this.redis.client.status === 'wait' ||
      this.redis.client.status === 'end'
    ) {
      await this.redis.client.connect();
    }
    const key = `auth-rate:${action}:${request.ip ?? 'unknown'}`;
    const count = await this.redis.client.incr(key);
    if (count === 1) await this.redis.client.expire(key, windowSeconds);
    if (count > limit)
      throw new HttpException(
        'Too many attempts. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }
}
