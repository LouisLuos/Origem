import express, { type Request } from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { requestLogger } from './middlewares/requestLogger.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { artesaoController } from './controllers/artesao.controller.js';
import { catalogoController } from './controllers/catalogo.controller.js';
import { routes } from './routes/index.js';
import { PECAS_ROUTE_PATH, pecaJsonBodyParser } from './routes/peca.routes.js';
import { DISPUTAS_ROUTE_PATH } from './routes/disputa.routes.js';
import { ARTESAO_IMAGENS_ROUTE_PATH } from './routes/artesao.routes.js';
import { DIRETORIO_FOTOS_LOCAIS, resolverDriverFotos } from './config/fotosStorage.js';
import { ROTA_PUBLICA_FOTOS_LOCAIS } from './repositories/localDiskFotosPeca.storage.js';
import { AppError } from './utils/AppError.js';
import { parseCorsOrigins } from './utils/corsOrigins.util.js';

export const app = express();

// Configuração flexível de CORS para desenvolvimento e produção
const allowedOrigins = [
  'http://localhost:5173', // Script npm run dev do Next.js
  'http://localhost:3000', // Execução nativa do Next.js
  ...parseCorsOrigins(env.CORS_ORIGIN), // Lista separada por vírgula (ex.: produção e previews)
];

app.use(
  cors({
    origin: (origin, callback) => {
      // Permite requisições sem origin (como mobile apps, Postman ou curl)
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new AppError(`Origem não permitida por CORS: ${origin}`, 403));
      }
    },
    credentials: true,
  }),
);

// Corpo maior (fotos em base64) é aceito apenas na criação de peças, registro de avarias e imagens do perfil do artesão; demais rotas mantêm o limite padrão.
app.use(`/api/v1${PECAS_ROUTE_PATH}`, pecaJsonBodyParser);
app.use(`/api/v1${DISPUTAS_ROUTE_PATH}`, pecaJsonBodyParser);
app.use(`/api/v1${ARTESAO_IMAGENS_ROUTE_PATH}`, pecaJsonBodyParser);
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as Request).rawBody = Buffer.from(buf);
    },
  }),
);
app.use(requestLogger);

// Fotos de peças no armazenamento local são somente leitura e não permitem listagem.
if (resolverDriverFotos() === 'local') {
  app.use(
    ROTA_PUBLICA_FOTOS_LOCAIS,
    express.static(DIRETORIO_FOTOS_LOCAIS, {
      index: false,
      dotfiles: 'deny',
      immutable: true,
      maxAge: '365d',
      setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
    }),
  );
}

// Montagem das rotas da API sob o prefixo /api/v1 (compatível com frontend/src/services/api.ts)
app.use('/api/v1', routes);

// Aliases públicos compatíveis com o plano de testes (sem quebrar o versionamento /api/v1)
app.get('/api/artesaos/:id/portfolio', artesaoController.portfolio);
app.get('/api/catalogo', catalogoController.listar);

// Middleware para rotas não encontradas (404)
app.use((req, res, next) => {
  next(new AppError(`Rota não encontrada: ${req.method} ${req.originalUrl}`, 404));
});

// Middleware global de tratamento de erros
app.use(errorHandler);
