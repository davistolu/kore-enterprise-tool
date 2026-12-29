import type { OnApplicationShutdown } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { Redis } from 'ioredis';

/** Counts a request and reports the time left, in one step. */
const SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return { hits, redis.call('PTTL', KEYS[1]) }`;

/** Shares rate limits between API servers. */
export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly redis: Redis;
  constructor(url: string) {
    this.redis = new Redis(url);
  }

  async increment(key: string, ttl: number, limit: number, _block: number, name: string) {
    const [totalHits, left] = (await this.redis.eval(SCRIPT, 1, `throttle:${name}:${key}`, ttl)) as [number, number];
    const seconds = Math.ceil(left / 1000);
    const isBlocked = totalHits > limit;
    return { totalHits, timeToExpire: seconds, isBlocked, timeToBlockExpire: isBlocked ? seconds : 0 };
  }

  onApplicationShutdown() {
    this.redis.disconnect();
  }
}
