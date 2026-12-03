import dotenv from 'dotenv';
import { z } from 'zod';
import { DEFAULT_LOCAL_SANDBOX_WEBHOOK_SECRET } from '../integrations/localSandbox.gateway.js';

dotenv.config({ path: ['.env.local', '.env'] });

export const DEV_DEFAULT_JWT_SECRET = 'chave_secreta_para_desenvolvimento_origem_jwt_2026';

/**
 * Valida material de chave AES-256 (exatamente 32 bytes em hex de 64 chars ou base64 canônico).
 * Rejeita strings com espaços internos ou chaves degeneradas com byte único repetido.
 */
export function isValidAes256KeyMaterial(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return false;
  }

  let bytes: Buffer | null = null;

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    bytes = Buffer.from(trimmed, 'hex');
  } else if (/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) && trimmed.length % 4 === 0) {
    const decoded = Buffer.from(trimmed, 'base64');
    if (decoded.length === 32 && decoded.toString('base64') === trimmed) {
      bytes = decoded;
    }
  }

  if (!bytes || bytes.length !== 32) {
    return false;
  }

  // Impede chaves triviais como 32 bytes idênticos (ex.: todos zeros)
  return new Set(bytes).size >= 2;
}

function optionalTrimmedString() {
  return z.preprocess(
    (v) => (typeof v === 'string' ? (v.trim() === '' ? undefined : v.trim()) : v),
    z.string().optional(),
  );
}

function optionalUrl(message: string) {
  return z.preprocess(
    (v) => (typeof v === 'string' ? (v.trim() === '' ? undefined : v.trim()) : v),
    z.string().url(message).optional(),
  );
}

function coerceBooleanWithDefault(defaultValue: boolean) {
  return z.preprocess((v) => {
    if (v === undefined || v === null) return defaultValue;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const normalized = v.trim().toLowerCase();
      if (normalized === '') return defaultValue;
      if (normalized === 'true' || normalized === '1') return true;
      if (normalized === 'false' || normalized === '0') return false;
    }
    return v;
  }, z.boolean());
}

const envSchema = z
  .object({
    PORT: z.coerce.number().default(3001),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    // Demonstração acadêmica: permite frete stub_local e pagamento local_sandbox com NODE_ENV=production.
    // Desligado por padrão; nenhum valor é cobrado nem consultado em transportadora real.
    SIMULACOES_ACADEMICAS_EM_PRODUCAO: coerceBooleanWithDefault(false),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL é obrigatória'),
    CORS_ORIGIN: z.string().optional(),
    JWT_SECRET: z
      .string()
      .min(8, 'JWT_SECRET deve ter no mínimo 8 caracteres')
      .default(DEV_DEFAULT_JWT_SECRET),
    JWT_EXPIRES_IN: z.string().default('7d'),
    IA_RECOMENDADOR_URL: z.string().url().optional().default('http://localhost:3002'),
    IA_RECOMENDADOR_TIMEOUT_MS: z.coerce.number().int().min(200).max(30_000).default(2500),
    CATALOG_CACHE_TTL_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
    APP_PUBLIC_URL: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().url('APP_PUBLIC_URL deve ser uma URL válida.').default('http://localhost:5173'),
    ),
    // Supabase Storage: credencial administrativa usada somente no backend.
    SUPABASE_URL: optionalUrl('SUPABASE_URL deve ser uma URL válida.'),
    SUPABASE_SERVICE_ROLE_KEY: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().min(20, 'SUPABASE_SERVICE_ROLE_KEY inválida.').optional(),
    ),
    SUPABASE_STORAGE_BUCKET_FOTOS: z.string().min(3).default('fotos-pecas'),
    // Driver de armazenamento das fotos: `local` grava em backend/uploads (desenvolvimento)
    FOTOS_STORAGE_DRIVER: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['supabase', 'local']).optional(),
    ),
    FOTOS_STORAGE_LOCAL_DIR: optionalTrimmedString(),
    FOTOS_PUBLIC_BASE_URL: optionalUrl('FOTOS_PUBLIC_BASE_URL deve ser uma URL válida.'),
    PIX_ENCRYPTION_KEY: optionalTrimmedString(),
    // Redis e fila BullMQ (HU-17)
    REDIS_URL: optionalUrl('REDIS_URL deve ser uma URL válida.'),
    REDIS_HOST: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().min(1).default('127.0.0.1'),
    ),
    REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
    REDIS_PASSWORD: optionalTrimmedString(),
    REDIS_DB: z.coerce.number().int().min(0).max(15).default(0),
    REDIS_KEY_PREFIX: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().min(1).default('origem'),
    ),
    NOTIFICATION_QUEUE_NAME: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().min(1).default('origem-notificacoes'),
    ),
    // Alinhado a RNF-05/RNF-12 (3 tentativas) com backoff exponencial iniciando em 1s
    NOTIFICATION_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
    NOTIFICATION_BACKOFF_INITIAL_MS: z.coerce.number().int().min(50).max(300_000).default(1000),
    NOTIFICATION_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
    NOTIFICATION_PROVIDER_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(8000),
    NOTIFICATION_SLA_CHECK_INTERVAL_MS: z.coerce.number().int().min(1000).max(86_400_000).default(3_600_000),
    NOTIFICATION_HOLIDAYS_ISO: optionalTrimmedString(),
    // Alíquota padrão da comissão da plataforma congelada em itens_subpedido (HU-12)
    PLATFORM_COMMISSION_RATE: z.coerce.number().min(0).max(0.5).default(0.1),
    // Provedor de e-mail transacional (HU-17 / HU-02)
    EMAIL_PROVIDER: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['disabled', 'smtp', 'http_webhook', 'local_sandbox']).optional(),
    ),
    EMAIL_FROM: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().min(3).default('Origem Marketplace <nao-responda@origem.local>'),
    ),
    SMTP_HOST: optionalTrimmedString(),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: coerceBooleanWithDefault(false),
    SMTP_USER: optionalTrimmedString(),
    SMTP_PASS: optionalTrimmedString(),
    EMAIL_HTTP_ENDPOINT: optionalUrl('EMAIL_HTTP_ENDPOINT deve ser uma URL válida.'),
    EMAIL_HTTP_API_KEY: optionalTrimmedString(),
    // Provedor oficial de WhatsApp Business (Meta Cloud API ou gateway HTTP oficial)
    WHATSAPP_PROVIDER: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['disabled', 'meta_cloud', 'http_webhook']).optional(),
    ),
    WHATSAPP_API_BASE_URL: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().url('WHATSAPP_API_BASE_URL deve ser uma URL válida.').default('https://graph.facebook.com/v21.0'),
    ),
    WHATSAPP_PHONE_NUMBER_ID: optionalTrimmedString(),
    WHATSAPP_ACCESS_TOKEN: optionalTrimmedString(),
    WHATSAPP_DEFAULT_LANGUAGE: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().min(2).default('pt_BR'),
    ),
    WHATSAPP_HTTP_ENDPOINT: optionalUrl('WHATSAPP_HTTP_ENDPOINT deve ser uma URL válida.'),
    WHATSAPP_HTTP_API_KEY: optionalTrimmedString(),
    // Pagamentos e Webhooks (HU-10)
    PAYMENT_GATEWAY: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['disabled', 'pagarme_v5', 'mercado_pago', 'http_sandbox', 'local_sandbox']).optional(),
    ),
    PAYMENT_ENVIRONMENT: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['sandbox', 'production']).default('sandbox'),
    ),
    PAYMENT_GATEWAY_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(10_000),
    PAGARME_API_BASE_URL: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().url('PAGARME_API_BASE_URL deve ser uma URL válida.').default('https://sdx-api.pagar.me/core/v5'),
    ),
    PAGARME_SECRET_KEY: optionalTrimmedString(),
    PAGARME_PUBLIC_KEY: optionalTrimmedString(),
    PAGARME_WEBHOOK_SECRET: optionalTrimmedString(),
    PAGARME_WEBHOOK_BASIC_USER: optionalTrimmedString(),
    PAGARME_WEBHOOK_BASIC_PASS: optionalTrimmedString(),
    MP_API_BASE_URL: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().url('MP_API_BASE_URL deve ser uma URL válida.').default('https://api.mercadopago.com'),
    ),
    MP_ACCESS_TOKEN: optionalTrimmedString(),
    MP_PUBLIC_KEY: optionalTrimmedString(),
    MP_WEBHOOK_SECRET: optionalTrimmedString(),
    PAYMENT_HTTP_ENDPOINT: optionalUrl('PAYMENT_HTTP_ENDPOINT deve ser uma URL válida.'),
    PAYMENT_HTTP_API_KEY: optionalTrimmedString(),
    PAYMENT_HTTP_WEBHOOK_SECRET: optionalTrimmedString(),
    // Segredo HMAC opcional para simulação acadêmica local (local_sandbox)
    PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET: optionalTrimmedString(),
    // Cotação de frete multi-origem (ADR-001 / HU-10)
    FRETE_PROVIDER: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['disabled', 'http_webhook', 'stub_local']).optional(),
    ),
    FRETE_HTTP_ENDPOINT: optionalUrl('FRETE_HTTP_ENDPOINT deve ser uma URL válida.'),
    FRETE_HTTP_API_KEY: optionalTrimmedString(),
    FRETE_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(5000),
    // Devolução por arrependimento — logística reversa e estorno (HU-16)
    DEVOLUCAO_LOGISTICA_PROVIDER: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['disabled', 'http_webhook', 'local_sandbox']).optional(),
    ),
    DEVOLUCAO_LOGISTICA_HTTP_ENDPOINT: optionalUrl('DEVOLUCAO_LOGISTICA_HTTP_ENDPOINT deve ser uma URL válida.'),
    DEVOLUCAO_LOGISTICA_HTTP_API_KEY: optionalTrimmedString(),
    DEVOLUCAO_LOGISTICA_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(10_000),
    DEVOLUCAO_ESTORNO_PROVIDER: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['disabled', 'http_webhook', 'local_sandbox']).optional(),
    ),
    DEVOLUCAO_ESTORNO_HTTP_ENDPOINT: optionalUrl('DEVOLUCAO_ESTORNO_HTTP_ENDPOINT deve ser uma URL válida.'),
    DEVOLUCAO_ESTORNO_HTTP_API_KEY: optionalTrimmedString(),
    DEVOLUCAO_ESTORNO_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(10_000),
    // Intervalo de varredura do Relay de Outbox no Worker (HU-10 + HU-17)
    OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(200).max(300_000).default(5000),
  })
  .superRefine((data, ctx) => {
    if (data.PIX_ENCRYPTION_KEY !== undefined && !isValidAes256KeyMaterial(data.PIX_ENCRYPTION_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: ['PIX_ENCRYPTION_KEY'],
        message:
          'PIX_ENCRYPTION_KEY deve representar exatamente 32 bytes válidos em hexadecimal (64 caracteres) ou base64.',
      });
    }

    if (data.NODE_ENV === 'production') {
      const simulacoesPermitidas = data.SIMULACOES_ACADEMICAS_EM_PRODUCAO;

      if (
        data.PAYMENT_GATEWAY === 'http_sandbox' ||
        (data.PAYMENT_GATEWAY === 'local_sandbox' && !simulacoesPermitidas)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['PAYMENT_GATEWAY'],
          message: `PAYMENT_GATEWAY=${data.PAYMENT_GATEWAY} não é permitido em produção.`,
        });
      }

      if (
        data.PAYMENT_GATEWAY === 'local_sandbox' &&
        simulacoesPermitidas &&
        (!data.PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET ||
          data.PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET === DEFAULT_LOCAL_SANDBOX_WEBHOOK_SECRET)
      ) {
        // O segredo padrão é público no repositório: em produção, qualquer um poderia assinar webhooks.
        ctx.addIssue({
          code: 'custom',
          path: ['PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET'],
          message:
            'PAYMENT_LOCAL_SANDBOX_WEBHOOK_SECRET próprio é obrigatório para usar local_sandbox em produção.',
        });
      }

      if (data.FRETE_PROVIDER === 'stub_local' && !simulacoesPermitidas) {
        ctx.addIssue({
          code: 'custom',
          path: ['FRETE_PROVIDER'],
          message:
            'FRETE_PROVIDER=stub_local não é permitido em produção (exceto com SIMULACOES_ACADEMICAS_EM_PRODUCAO=true).',
        });
      }

      if (data.DEVOLUCAO_LOGISTICA_PROVIDER === 'local_sandbox') {
        ctx.addIssue({
          code: 'custom',
          path: ['DEVOLUCAO_LOGISTICA_PROVIDER'],
          message: 'DEVOLUCAO_LOGISTICA_PROVIDER=local_sandbox não é permitido em produção.',
        });
      }

      if (data.DEVOLUCAO_ESTORNO_PROVIDER === 'local_sandbox') {
        ctx.addIssue({
          code: 'custom',
          path: ['DEVOLUCAO_ESTORNO_PROVIDER'],
          message: 'DEVOLUCAO_ESTORNO_PROVIDER=local_sandbox não é permitido em produção.',
        });
      }

      if (
        data.DEVOLUCAO_LOGISTICA_PROVIDER === 'http_webhook' &&
        !data.DEVOLUCAO_LOGISTICA_HTTP_ENDPOINT
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['DEVOLUCAO_LOGISTICA_HTTP_ENDPOINT'],
          message: 'DEVOLUCAO_LOGISTICA_HTTP_ENDPOINT é obrigatório para logística reversa HTTP.',
        });
      }

      if (
        data.DEVOLUCAO_ESTORNO_PROVIDER === 'http_webhook' &&
        !data.DEVOLUCAO_ESTORNO_HTTP_ENDPOINT
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['DEVOLUCAO_ESTORNO_HTTP_ENDPOINT'],
          message: 'DEVOLUCAO_ESTORNO_HTTP_ENDPOINT é obrigatório para estorno HTTP.',
        });
      }

      if (data.EMAIL_PROVIDER === 'local_sandbox') {
        ctx.addIssue({
          code: 'custom',
          path: ['EMAIL_PROVIDER'],
          message: 'EMAIL_PROVIDER=local_sandbox não é permitido em produção.',
        });
      }

      if (data.JWT_SECRET === DEV_DEFAULT_JWT_SECRET || data.JWT_SECRET.trim().length < 32) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_SECRET'],
          message:
            'JWT_SECRET de desenvolvimento não é permitido em produção; configure um segredo forte com ao menos 32 caracteres.',
        });
      }

      if (!data.PIX_ENCRYPTION_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['PIX_ENCRYPTION_KEY'],
          message: 'PIX_ENCRYPTION_KEY é obrigatória em ambiente de produção.',
        });
      }
    }
  });

/**
 * Valida explicitamente um dicionário de variáveis de ambiente sem efeitos colaterais.
 */
export function parseEnv(rawEnv: Record<string, string | undefined>) {
  return envSchema.safeParse(rawEnv);
}

const _env = parseEnv(process.env);

if (!_env.success) {
  console.error('❌ Erro na validação das variáveis de ambiente:');
  console.error(_env.error.issues);
  process.exit(1);
}

export const env = _env.data;
