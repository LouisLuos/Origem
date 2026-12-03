import { Redis } from 'ioredis';
import { env } from '../config/env.js';

export type CacheStatusHeader = 'HIT' | 'MISS';
export type CacheStoreBackend = 'redis' | 'memory';

export interface CacheRedisAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  incr(key: string): Promise<number>;
  quit?(): Promise<void>;
}

export interface CatalogCacheOptions {
  /** URL de conexão Redis. Quando definida (e sem `redisAdapter` customizado), ativa o store Redis. */
  readonly redisUrl?: string;
  /** Prefixo de namespace no Redis. */
  readonly keyPrefix?: string;
  /** TTL padrão em segundos (fallback para `env.CATALOG_CACHE_TTL_SECONDS`). */
  readonly ttlSeconds?: number;
  /** Relógio injetável para testes determinísticos de expiração TTL. */
  readonly now?: () => number;
  /** Adaptador Redis injetável (para testes unitários sem servidor Redis real). */
  readonly redisAdapter?: CacheRedisAdapter | null;
}

export interface CacheGetOrSetResult<T> {
  readonly data: T;
  readonly status: CacheStatusHeader;
  readonly store: CacheStoreBackend;
  readonly ttlSeconds: number;
}

export interface CatalogCache {
  readonly ttlSeconds: number;
  getOrSet<T>(
    key: string,
    loader: () => Promise<T>,
    ttlOverrideSeconds?: number,
  ): Promise<CacheGetOrSetResult<T>>;
  invalidate(): Promise<void>;
  close(): Promise<void>;
}

interface MemoryCacheEntry {
  readonly value: string;
  readonly expiresAt: number;
}

function createIoredisCacheAdapter(redisUrl: string): CacheRedisAdapter {
  const parsed = new URL(redisUrl);
  const dbSegment = parsed.pathname.replace(/^\//, '').trim();
  const dbParsed = dbSegment ? Number.parseInt(dbSegment, 10) : 0;

  const client = new Redis({
    host: parsed.hostname,
    port: parsed.port ? Number.parseInt(parsed.port, 10) : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db: Number.isInteger(dbParsed) && dbParsed >= 0 ? dbParsed : 0,
    tls: parsed.protocol === 'rediss:' ? {} : undefined,
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 1500,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });

  client.on('error', () => {
    // Fail-open: erros transitórios de Redis acionam fallback automático em memória.
  });

  async function ensureConnected(): Promise<void> {
    if (client.status === 'wait') {
      await client.connect();
    }
  }

  return {
    async get(key) {
      await ensureConnected();
      return client.get(key);
    },
    async set(key, value, ttlSeconds) {
      await ensureConnected();
      await client.set(key, value, 'EX', Math.max(1, Math.floor(ttlSeconds)));
    },
    async incr(key) {
      await ensureConnected();
      return client.incr(key);
    },
    async quit() {
      await client.quit().catch(() => {
        client.disconnect();
      });
    },
  };
}

/**
 * Serializa parâmetros de consulta em uma chave de cache determinística (independente da ordem
 * das propriedades na query string).
 */
export function buildCatalogCacheKey(
  namespace: string,
  params: Readonly<Record<string, unknown>>,
): string {
  const normalizedEntries = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => {
      if (Array.isArray(value)) {
        const sorted = [...value].map((item) => String(item).trim().toLowerCase()).sort();
        return [key, sorted] as const;
      }
      return [key, typeof value === 'string' ? value.trim().toLowerCase() : value] as const;
    })
    .filter(([, value]) => !(Array.isArray(value) && value.length === 0))
    .sort(([a], [b]) => a.localeCompare(b));

  return `${namespace}:${JSON.stringify(normalizedEntries)}`;
}

/**
 * Cache de dados do catálogo (`GET /produtos`, `GET /catalogo` e recomendações):
 * - Usa Redis quando `REDIS_URL` estiver configurada (fail-open para memória se o Redis falhar).
 * - Usa fallback em memória local com TTL quando `REDIS_URL` não existir.
 * - Invalidação O(1) via versionamento de namespace (evita `KEYS *` no Redis).
 */
export function createCatalogCache(options: CatalogCacheOptions = {}): CatalogCache {
  const keyPrefix = options.keyPrefix ?? env.REDIS_KEY_PREFIX ?? 'origem';
  const defaultTtlSeconds = Math.max(1, options.ttlSeconds ?? env.CATALOG_CACHE_TTL_SECONDS ?? 60);
  const now = options.now ?? (() => Date.now());
  const versionKey = `${keyPrefix}:cache:catalogo:version`;

  let redisAdapter: CacheRedisAdapter | null =
    options.redisAdapter !== undefined
      ? options.redisAdapter
      : options.redisUrl
        ? createIoredisCacheAdapter(options.redisUrl)
        : null;

  const memoryStore = new Map<string, MemoryCacheEntry>();
  let memoryVersion = 1;

  function readFromMemory(fullKey: string): string | null {
    const entry = memoryStore.get(fullKey);
    if (!entry) return null;
    if (now() >= entry.expiresAt) {
      memoryStore.delete(fullKey);
      return null;
    }
    return entry.value;
  }

  function writeToMemory(fullKey: string, value: string, ttlSeconds: number): void {
    memoryStore.set(fullKey, {
      value,
      expiresAt: now() + ttlSeconds * 1000,
    });
  }

  async function resolveRedisVersion(): Promise<number | null> {
    if (!redisAdapter) return null;
    try {
      const raw = await redisAdapter.get(versionKey);
      const parsed = raw ? Number.parseInt(raw, 10) : 1;
      return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
    } catch {
      return null;
    }
  }

  return {
    ttlSeconds: defaultTtlSeconds,

    async getOrSet<T>(
      key: string,
      loader: () => Promise<T>,
      ttlOverrideSeconds?: number,
    ): Promise<CacheGetOrSetResult<T>> {
      const ttlSeconds = Math.max(1, ttlOverrideSeconds ?? defaultTtlSeconds);

      if (redisAdapter) {
        const redisVersion = await resolveRedisVersion();
        if (redisVersion !== null) {
          const redisKey = `${keyPrefix}:cache:catalogo:v${redisVersion}:${key}`;
          try {
            const cachedRaw = await redisAdapter.get(redisKey);
            if (cachedRaw !== null) {
              return {
                data: JSON.parse(cachedRaw) as T,
                status: 'HIT',
                store: 'redis',
                ttlSeconds,
              };
            }

            const fresh = await loader();
            try {
              await redisAdapter.set(redisKey, JSON.stringify(fresh), ttlSeconds);
            } catch {
              // Se a escrita no Redis falhar após carregar, mantém resposta válida e grava em memória.
              writeToMemory(`v${memoryVersion}:${key}`, JSON.stringify(fresh), ttlSeconds);
            }
            return {
              data: fresh,
              status: 'MISS',
              store: 'redis',
              ttlSeconds,
            };
          } catch {
            // Fallback transparente para memória local em caso de falha transitória do Redis.
          }
        }
      }

      const memoryKey = `v${memoryVersion}:${key}`;
      const cachedMemory = readFromMemory(memoryKey);
      if (cachedMemory !== null) {
        return {
          data: JSON.parse(cachedMemory) as T,
          status: 'HIT',
          store: 'memory',
          ttlSeconds,
        };
      }

      const fresh = await loader();
      writeToMemory(memoryKey, JSON.stringify(fresh), ttlSeconds);
      return {
        data: fresh,
        status: 'MISS',
        store: 'memory',
        ttlSeconds,
      };
    },

    async invalidate(): Promise<void> {
      memoryVersion += 1;
      memoryStore.clear();

      if (redisAdapter) {
        try {
          await redisAdapter.incr(versionKey);
        } catch {
          // Não derruba mutações de produto/estoque se o Redis oscilar.
        }
      }
    },

    async close(): Promise<void> {
      memoryStore.clear();
      if (redisAdapter?.quit) {
        await redisAdapter.quit();
        redisAdapter = null;
      }
    },
  };
}

export const catalogCache: CatalogCache = createCatalogCache({
  redisUrl: env.REDIS_URL,
  keyPrefix: env.REDIS_KEY_PREFIX,
  ttlSeconds: env.CATALOG_CACHE_TTL_SECONDS,
});

export async function invalidarCacheCatalogoSilenciosamente(
  cache: Pick<CatalogCache, 'invalidate'> = catalogCache,
): Promise<void> {
  try {
    await cache.invalidate();
  } catch {
    // Nunca propaga erro de cache para transações de negócio.
  }
}
