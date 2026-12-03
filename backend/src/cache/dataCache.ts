import { Redis } from 'ioredis';
import { env } from '../config/env.js';

/**
 * Camada de cache de dados acadêmica (separada das filas BullMQ).
 *
 * - Quando `REDIS_URL` está configurado e acessível, usa Redis real (`GET`, `SET EX`, `DEL`, `SCAN`).
 * - Quando Redis não está configurado ou está indisponível em dev/testes, opera com fallback
 *   controlado em memória (`InMemoryDataCache`) respeitando TTL e invalidação por prefixo.
 */

export type CacheBackendKind = 'redis' | 'memory_fallback';

export interface DataCache {
  readonly backend: CacheBackendKind;
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  invalidatePrefix(prefix: string): Promise<number>;
  clear(): Promise<void>;
  close(): Promise<void>;
}

interface MemoryCacheEntry {
  readonly raw: string;
  readonly expiresAt: number;
}

/**
 * Cache em memória controlado (fallback acadêmico para desenvolvimento/testes sem Redis).
 */
export class InMemoryDataCache implements DataCache {
  public readonly backend: CacheBackendKind = 'memory_fallback';
  private readonly store = new Map<string, MemoryCacheEntry>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.store.delete(key);
      return null;
    }
    try {
      return JSON.parse(entry.raw) as T;
    } catch {
      this.store.delete(key);
      return null;
    }
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) {
      this.store.delete(key);
      return;
    }
    this.store.set(key, {
      raw: JSON.stringify(value),
      expiresAt: this.now() + ttlSeconds * 1000,
    });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async invalidatePrefix(prefix: string): Promise<number> {
    let removed = 0;
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  async clear(): Promise<void> {
    this.store.clear();
  }

  async close(): Promise<void> {
    this.store.clear();
  }
}

/**
 * Cliente de cache apoiado em Redis quando `REDIS_URL` está configurado,
 * com fallback transparente em memória caso o Redis falhe ou fique indisponível.
 */
export class RedisWithMemoryFallbackDataCache implements DataCache {
  private readonly redis: Redis | null;
  private readonly fallback: InMemoryDataCache;
  private readonly keyPrefix: string;
  private redisHealthy: boolean;

  constructor(options?: {
    readonly redisUrl?: string;
    readonly keyPrefix?: string;
    readonly now?: () => number;
  }) {
    const url = options?.redisUrl ?? env.REDIS_URL;
    this.keyPrefix = `${options?.keyPrefix ?? env.REDIS_KEY_PREFIX}:cache:`;
    this.fallback = new InMemoryDataCache(options?.now);

    if (url) {
      this.redis = new Redis(url, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 1500,
        enableReadyCheck: false,
        retryStrategy: () => null,
      });
      this.redis.on('error', () => {
        this.redisHealthy = false;
      });
      this.redisHealthy = true;
    } else {
      this.redis = null;
      this.redisHealthy = false;
    }
  }

  get backend(): CacheBackendKind {
    return this.redis && this.redisHealthy ? 'redis' : 'memory_fallback';
  }

  private fullKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  async get<T>(key: string): Promise<T | null> {
    if (this.redis && this.redisHealthy) {
      try {
        if (this.redis.status === 'wait') {
          await this.redis.connect();
        }
        const raw = await this.redis.get(this.fullKey(key));
        if (raw === null) return null;
        return JSON.parse(raw) as T;
      } catch {
        this.redisHealthy = false;
      }
    }
    return this.fallback.get<T>(key);
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) {
      await this.del(key);
      return;
    }
    if (this.redis && this.redisHealthy) {
      try {
        if (this.redis.status === 'wait') {
          await this.redis.connect();
        }
        await this.redis.set(this.fullKey(key), JSON.stringify(value), 'EX', Math.ceil(ttlSeconds));
        return;
      } catch {
        this.redisHealthy = false;
      }
    }
    await this.fallback.set(key, value, ttlSeconds);
  }

  async del(key: string): Promise<void> {
    if (this.redis && this.redisHealthy) {
      try {
        if (this.redis.status === 'wait') {
          await this.redis.connect();
        }
        await this.redis.del(this.fullKey(key));
      } catch {
        this.redisHealthy = false;
      }
    }
    await this.fallback.del(key);
  }

  async invalidatePrefix(prefix: string): Promise<number> {
    let removed = 0;
    if (this.redis && this.redisHealthy) {
      try {
        if (this.redis.status === 'wait') {
          await this.redis.connect();
        }
        let cursor = '0';
        const pattern = `${this.fullKey(prefix)}*`;
        do {
          const [nextCursor, keys] = await this.redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
          cursor = nextCursor;
          if (keys.length > 0) {
            removed += await this.redis.del(...keys);
          }
        } while (cursor !== '0');
      } catch {
        this.redisHealthy = false;
      }
    }
    removed += await this.fallback.invalidatePrefix(prefix);
    return removed;
  }

  async clear(): Promise<void> {
    await this.invalidatePrefix('');
  }

  async close(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => {
        this.redis?.disconnect();
      });
    }
    await this.fallback.close();
  }
}

export const CACHE_TTL_SEGUNDOS = {
  PRODUTOS_LISTA: 60,
  PRODUTO_DETALHE: 60,
  CATALOGO_FTS: 60,
  RECOMENDACOES: 120,
} as const;

export const CACHE_PREFIXES = {
  PRODUTOS: 'produtos:',
  CATALOGO: 'catalogo:',
  RECOMENDACOES: 'recomendacoes:',
} as const;

export const appDataCache: DataCache = new RedisWithMemoryFallbackDataCache();

/** Invalida consultas cacheadas de catálogo, produtos e recomendações após mutações de peças/estoque. */
export async function invalidarCacheCatalogo(cache: DataCache = appDataCache): Promise<void> {
  await Promise.all([
    cache.invalidatePrefix(CACHE_PREFIXES.PRODUTOS),
    cache.invalidatePrefix(CACHE_PREFIXES.CATALOGO),
    cache.invalidatePrefix(CACHE_PREFIXES.RECOMENDACOES),
  ]);
}
