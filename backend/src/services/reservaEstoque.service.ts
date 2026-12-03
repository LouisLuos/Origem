import { invalidarCacheCatalogoSilenciosamente, type CatalogCache } from '../cache/catalogCache.js';
import type {
  CancelamentoReservaResultado,
  ConfirmacaoReservaResultado,
  ExpiracaoReservasResultado,
  GrupoReservaResultado,
  ReservaEstoqueRepository,
} from '../repositories/contracts/reservas.contracts.js';
import { prismaReservaEstoqueRepository } from '../repositories/prismaReserva.repository.js';
import { unconfiguredReservaEstoqueRepository } from '../repositories/unconfiguredReservas.repository.js';
import type { CriacaoReservaValidada } from '../validators/reserva.validator.js';

export interface ReservaEstoqueService {
  reservar(usuarioId: string, entrada: CriacaoReservaValidada): Promise<GrupoReservaResultado>;
  listarMinhas(usuarioId: string, agora?: Date): Promise<GrupoReservaResultado[]>;
  cancelarGrupo(grupoId: string, usuarioId: string): Promise<CancelamentoReservaResultado>;
  cancelarItem(reservaId: string, usuarioId: string): Promise<CancelamentoReservaResultado>;
  confirmarGrupo(grupoId: string, usuarioId: string): Promise<ConfirmacaoReservaResultado>;
  expirarVencidas(agora?: Date): Promise<ExpiracaoReservasResultado>;
}

export interface ReservaEstoqueServiceDeps {
  readonly repository?: ReservaEstoqueRepository;
  readonly cache?: Pick<CatalogCache, 'invalidate'>;
}

export function createReservaEstoqueService(
  deps?: ReservaEstoqueServiceDeps,
): ReservaEstoqueService {
  const repository = deps?.repository ?? unconfiguredReservaEstoqueRepository;

  return {
    async reservar(usuarioId, entrada) {
      const resultado = await repository.criarGrupoReserva({
        usuarioId,
        idempotencyKey: entrada.idempotencyKey,
        payloadHash: entrada.payloadHash,
        itens: entrada.itens,
      });
      await invalidarCacheCatalogoSilenciosamente(deps?.cache);
      return resultado;
    },

    async listarMinhas(usuarioId, agora) {
      return repository.listarReservasUsuario(usuarioId, agora);
    },

    async cancelarGrupo(grupoId, usuarioId) {
      const resultado = await repository.cancelarPorGrupo(grupoId, usuarioId);
      await invalidarCacheCatalogoSilenciosamente(deps?.cache);
      return resultado;
    },

    async cancelarItem(reservaId, usuarioId) {
      const resultado = await repository.cancelarReservaItem(reservaId, usuarioId);
      await invalidarCacheCatalogoSilenciosamente(deps?.cache);
      return resultado;
    },

    async confirmarGrupo(grupoId, usuarioId) {
      const resultado = await repository.confirmarPorGrupo(grupoId, usuarioId);
      await invalidarCacheCatalogoSilenciosamente(deps?.cache);
      return resultado;
    },

    async expirarVencidas(agora) {
      const resultado = await repository.expirarReservasVencidas(agora);
      if (resultado.reservasExpiradas > 0) {
        await invalidarCacheCatalogoSilenciosamente(deps?.cache);
      }
      return resultado;
    },
  };
}

export const reservaEstoqueService: ReservaEstoqueService = createReservaEstoqueService({
  repository: prismaReservaEstoqueRepository,
});
