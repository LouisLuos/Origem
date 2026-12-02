import crypto from 'node:crypto';
import {
  DISPUTA_ERROR_CODES,
  MENSAGEM_PRAZO_48H_EXPIRADO,
  PRAZO_SINISTRO_TRANSPORTE_MS,
  type DisputaPersistida,
  type DisputaRepository,
  type StatusDisputaDominio,
  type SubpedidoParaDisputa,
} from '../repositories/contracts/disputas.contracts.js';
import { prismaDisputaRepository } from '../repositories/prismaDisputa.repository.js';
import { AppError } from '../utils/AppError.js';
import {
  validarAberturaDisputa,
  validarArbitragemDisputa,
} from '../validators/disputa.validator.js';

export interface DisputaServiceDeps {
  readonly repository?: DisputaRepository;
  readonly now?: () => Date;
}

export interface SubpedidoElegibilidadeDisputa extends SubpedidoParaDisputa {
  readonly elegivelAvaria48h: boolean;
  readonly prazoExpiraEm: string | null;
  readonly motivoInelegibilidade: string | null;
}

export interface DisputaService {
  listarSubpedidosElegiveis(compradorId: string): Promise<SubpedidoElegibilidadeDisputa[]>;
  abrirDisputaAvaria(compradorId: string, payload: unknown): Promise<DisputaPersistida>;
  listarMinhasDisputas(compradorId: string): Promise<DisputaPersistida[]>;
  buscarDisputaPorId(usuarioId: string, disputaId: string): Promise<DisputaPersistida>;
  listarTodasDisputasAdmin(
    administradorId: string,
    status?: StatusDisputaDominio,
  ): Promise<DisputaPersistida[]>;
  arbitrarDisputa(
    administradorId: string,
    disputaId: string,
    payload: unknown,
  ): Promise<DisputaPersistida>;
}

/**
 * Avalia se um subpedido entregue ainda está dentro da janela legal de 48 horas corridas (HU-15).
 */
export function avaliarJanela48h(
  dataEntrega: Date | null,
  agora: Date,
): { dentroDoPrazo: boolean; prazoExpiraEm: Date | null } {
  if (!dataEntrega) {
    return { dentroDoPrazo: false, prazoExpiraEm: null };
  }
  const prazoExpiraEm = new Date(dataEntrega.getTime() + PRAZO_SINISTRO_TRANSPORTE_MS);
  const decorridoMs = agora.getTime() - dataEntrega.getTime();
  return {
    dentroDoPrazo: decorridoMs >= 0 && decorridoMs <= PRAZO_SINISTRO_TRANSPORTE_MS,
    prazoExpiraEm,
  };
}

export function createDisputaService(deps?: DisputaServiceDeps): DisputaService {
  const repository = deps?.repository ?? prismaDisputaRepository;
  const now = deps?.now ?? (() => new Date());

  return {
    async listarSubpedidosElegiveis(compradorId: string): Promise<SubpedidoElegibilidadeDisputa[]> {
      const subpedidos = await repository.listarSubpedidosDoComprador(compradorId);
      const agora = now();

      return subpedidos.map((sub) => {
        const { dentroDoPrazo, prazoExpiraEm } = avaliarJanela48h(sub.dataEntrega, agora);

        let motivoInelegibilidade: string | null = null;
        if (sub.possuiDisputa) {
          motivoInelegibilidade = 'Já existe um sinistro registrado para este subpedido.';
        } else if (sub.statusLogistico !== 'ENTREGUE' || !sub.dataEntrega) {
          motivoInelegibilidade = 'A abertura de avaria só fica disponível após a entrega do subpedido.';
        } else if (!dentroDoPrazo) {
          motivoInelegibilidade = MENSAGEM_PRAZO_48H_EXPIRADO;
        }

        return {
          ...sub,
          elegivelAvaria48h: motivoInelegibilidade === null,
          prazoExpiraEm: prazoExpiraEm ? prazoExpiraEm.toISOString() : null,
          motivoInelegibilidade,
        };
      });
    },

    async abrirDisputaAvaria(compradorId: string, payload: unknown): Promise<DisputaPersistida> {
      const dados = validarAberturaDisputa(payload);
      const subpedido = await repository.buscarSubpedidoPorId(dados.subpedidoId);

      if (!subpedido) {
        throw new AppError(
          'Subpedido não encontrado para registro de avaria.',
          404,
          DISPUTA_ERROR_CODES.SUBPEDIDO_NAO_ENCONTRADO,
        );
      }

      if (subpedido.compradorId !== compradorId) {
        throw new AppError(
          'Você não tem permissão para registrar sinistro neste subpedido.',
          403,
          DISPUTA_ERROR_CODES.ACESSO_NEGADO_SUBPEDIDO,
        );
      }

      if (subpedido.possuiDisputa || subpedido.statusLogistico === 'EM_DISPUTA') {
        throw new AppError(
          'Já existe uma disputa de sinistro registrada para este subpedido.',
          409,
          DISPUTA_ERROR_CODES.DISPUTA_JA_EXISTENTE,
        );
      }

      if (subpedido.statusLogistico !== 'ENTREGUE' || !subpedido.dataEntrega) {
        throw new AppError(
          'Somente subpedidos com status ENTREGUE podem registrar avaria de transporte.',
          422,
          DISPUTA_ERROR_CODES.SUBPEDIDO_NAO_ENTREGUE,
        );
      }

      const agora = now();
      const { dentroDoPrazo } = avaliarJanela48h(subpedido.dataEntrega, agora);

      // Cenário 2 (BDD): bloqueio estrito após 48 horas corridas da entrega
      if (!dentroDoPrazo) {
        throw new AppError(
          MENSAGEM_PRAZO_48H_EXPIRADO,
          422,
          DISPUTA_ERROR_CODES.PRAZO_48H_EXPIRADO,
        );
      }

      // Cenário 1 (BDD): muda subpedido para EM_DISPUTA e congela repasse Pix atomicamente
      return repository.criarDisputaECongelarRepasse({
        subpedidoId: subpedido.id,
        compradorId,
        motivo: dados.motivo,
        descricao: dados.descricao,
        fotosEvidencia: dados.fotosEvidencia,
        abertaEm: agora,
      });
    },

    async listarMinhasDisputas(compradorId: string): Promise<DisputaPersistida[]> {
      return repository.listarDisputasDoComprador(compradorId);
    },

    async buscarDisputaPorId(usuarioId: string, disputaId: string): Promise<DisputaPersistida> {
      const disputa = await repository.buscarDisputaPorId(disputaId);
      if (!disputa) {
        throw new AppError(
          'Disputa de sinistro não encontrada.',
          404,
          DISPUTA_ERROR_CODES.DISPUTA_NAO_ENCONTRADA,
        );
      }

      if (disputa.compradorId !== usuarioId) {
        const ehAdmin = await repository.usuarioEhAdministrador(usuarioId);
        if (!ehAdmin) {
          throw new AppError(
            'Você não tem permissão para visualizar este sinistro.',
            403,
            DISPUTA_ERROR_CODES.ACESSO_NEGADO_SUBPEDIDO,
          );
        }
      }

      return disputa;
    },

    async listarTodasDisputasAdmin(
      administradorId: string,
      status?: StatusDisputaDominio,
    ): Promise<DisputaPersistida[]> {
      const ehAdmin = await repository.usuarioEhAdministrador(administradorId);
      if (!ehAdmin) {
        throw new AppError(
          'Acesso restrito a administradores da plataforma.',
          403,
          DISPUTA_ERROR_CODES.ACESSO_NEGADO_ADMIN,
        );
      }

      return repository.listarTodasDisputas(status);
    },

    async arbitrarDisputa(
      administradorId: string,
      disputaId: string,
      payload: unknown,
    ): Promise<DisputaPersistida> {
      const ehAdmin = await repository.usuarioEhAdministrador(administradorId);
      if (!ehAdmin) {
        throw new AppError(
          'Somente administradores podem emitir laudo arbitral de sinistro.',
          403,
          DISPUTA_ERROR_CODES.ACESSO_NEGADO_ADMIN,
        );
      }

      const dados = validarArbitragemDisputa(payload);
      const disputa = await repository.buscarDisputaPorId(disputaId);

      if (!disputa) {
        throw new AppError(
          'Disputa de sinistro não encontrada.',
          404,
          DISPUTA_ERROR_CODES.DISPUTA_NAO_ENCONTRADA,
        );
      }

      if (
        disputa.status === 'RESOLVIDA_SEGURO_FAVORAVEL' ||
        disputa.status === 'RESOLVIDA_REJEITADA'
      ) {
        throw new AppError(
          'Esta disputa de sinistro já foi arbitrada e encerrada.',
          409,
          DISPUTA_ERROR_CODES.DISPUTA_JA_ARBITRADA,
        );
      }

      const agora = now();

      // Cenário 3 (BDD): dano comprovado pela transportadora com embalagem adequada ->
      // 100% reembolso ao comprador + descongelamento do repasse ao artesão coberto pelo seguro.
      if (dados.decisao === 'FAVORAVEL_SEGURO') {
        const referenciaEstorno = `EST-SEG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        return repository.concluirArbitragem({
          disputaId: disputa.id,
          subpedidoId: disputa.subpedidoId,
          administradorId,
          statusDisputa: 'RESOLVIDA_SEGURO_FAVORAVEL',
          statusRepasseSubpedido: 'LIBERADO_POS_SEGURO',
          statusLogisticoSubpedido: 'EM_DISPUTA',
          laudoAdministrativo: dados.laudoAdministrativo,
          embalagemAdequada: dados.embalagemAdequada,
          danoTransportadora: dados.danoTransportadora,
          valorReembolsoComprador: disputa.valorTotalSubpedido,
          statusReembolsoGateway: 'ESTORNO_INTEGRAL_CONCLUIDO',
          referenciaEstornoGateway: referenciaEstorno,
          cobertoPorSeguroCarga: true,
          arbitradaEm: agora,
        });
      }

      // Resolução improcedente: sem estorno ao comprador, repasse retorna à custódia normal.
      return repository.concluirArbitragem({
        disputaId: disputa.id,
        subpedidoId: disputa.subpedidoId,
        administradorId,
        statusDisputa: 'RESOLVIDA_REJEITADA',
        statusRepasseSubpedido: 'RETIDO_EM_CUSTODIA',
        statusLogisticoSubpedido: 'ENTREGUE',
        laudoAdministrativo: dados.laudoAdministrativo,
        embalagemAdequada: dados.embalagemAdequada,
        danoTransportadora: dados.danoTransportadora,
        valorReembolsoComprador: 0,
        statusReembolsoGateway: 'NAO_APLICAVEL',
        referenciaEstornoGateway: null,
        cobertoPorSeguroCarga: false,
        arbitradaEm: agora,
      });
    },
  };
}

export const disputaService = createDisputaService();
