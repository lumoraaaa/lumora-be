import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service.js';
import { vietnamDate } from './time.js';

export type LimitRule = { key: string; limit: number; windowSeconds: number };

/**
 * Redis counters for the assistant: message rate limits, one running turn per
 * conversation, and the daily cost budget. Follows AuthRateLimitService.
 */
@Injectable()
export class AiLimitsService {
  constructor(private readonly redis: RedisService) {}

  private async client() {
    if (
      this.redis.client.status === 'wait' ||
      this.redis.client.status === 'end'
    )
      await this.redis.client.connect();
    return this.redis.client;
  }

  /** Counts one hit on every rule; returns false if any rule is exceeded. */
  async hit(rules: LimitRule[]): Promise<boolean> {
    const client = await this.client();
    let allowed = true;
    for (const rule of rules) {
      const key = `ai-rate:${rule.key}:${rule.windowSeconds}`;
      const count = await client.incr(key);
      if (count === 1) await client.expire(key, rule.windowSeconds);
      if (count > rule.limit) allowed = false;
    }
    return allowed;
  }

  /** Lock so a conversation runs one turn at a time. */
  async acquireTurn(
    conversationId: string,
    ttlMs = 90_000,
  ): Promise<string | null> {
    const client = await this.client();
    const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const result = await client.set(
      `ai-turn:${conversationId}`,
      token,
      'PX',
      ttlMs,
      'NX',
    );
    return result === 'OK' ? token : null;
  }

  async releaseTurn(conversationId: string, token: string) {
    const client = await this.client();
    const key = `ai-turn:${conversationId}`;
    if ((await client.get(key)) === token) await client.del(key);
  }

  private dayKey(now: Date) {
    return `ai-cost:${vietnamDate(now)}`;
  }

  async spentToday(now = new Date()): Promise<number> {
    const client = await this.client();
    return Number((await client.get(this.dayKey(now))) ?? 0);
  }

  async addCost(microUsd: number, now = new Date()) {
    if (microUsd <= 0) return;
    const client = await this.client();
    const key = this.dayKey(now);
    await client.incrby(key, microUsd);
    await client.expire(key, 3 * 24 * 3600);
  }
}
