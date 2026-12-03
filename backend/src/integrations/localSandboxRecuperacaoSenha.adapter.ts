import crypto from 'node:crypto';
import type {
  EmailRecuperacaoInput,
  EnvioEmailRecuperacao,
  RecuperacaoSenhaRepository,
  UsuarioRecuperacao,
} from '../repositories/contracts/hu02.contracts.js';
import { renderizarRecuperacaoSenha } from '../templates/notificacoes/recuperacaoSenha.template.js';

/**
 * Adaptadores STUB / SANDBOX acadêmicos para Recuperação Segura de Senha (HU-02).
 *
 * ATENÇÃO: Uso estritamente acadêmico/local (proibido em produção).
 * Simula fila/envio de e-mail e armazenamento temporário de tokens em memória,
 * sem Redis real, sem SMTP real e sem envio externo de mensagens.
 */

export interface EnvioRecuperacaoSandbox {
  readonly simulado: true;
  readonly modo: 'local_sandbox';
  readonly recuperacaoId: string;
  readonly emailDestinatario: string;
  readonly assunto: string;
  readonly urlRedefinicao: string;
  readonly caminhoRelativo: string;
  readonly token: string;
  readonly validadeMinutos: number;
  readonly geradoEm: string;
  readonly expiraEm: string;
}

const MAX_ENVIOS_MEMORIA = 100;

export class LocalSandboxEmailRecuperacaoQueue implements EnvioEmailRecuperacao {
  public readonly nome = 'local_sandbox_email_queue';
  public readonly simulado = true as const;
  private readonly envios: EnvioRecuperacaoSandbox[] = [];

  constructor(private readonly now: () => Date = () => new Date()) {}

  async enfileirar(input: EmailRecuperacaoInput): Promise<void> {
    const geradoEmDate = this.now();
    const expiraEmDate = new Date(geradoEmDate.getTime() + input.validadeMinutos * 60_000);
    const parsedUrl = new URL(input.urlRedefinicao);
    const token = parsedUrl.searchParams.get('token') ?? '';
    const caminhoRelativo = `${parsedUrl.pathname}${parsedUrl.search}`;

    // Renderiza o template real da HU-02 para validar assunto e corpo no modo acadêmico.
    const mensagem = renderizarRecuperacaoSenha({
      nome: input.usuario.nome,
      urlRedefinicao: input.urlRedefinicao,
      validadeMinutos: input.validadeMinutos,
    });

    const registro: EnvioRecuperacaoSandbox = {
      simulado: true,
      modo: 'local_sandbox',
      recuperacaoId: input.recuperacaoId,
      emailDestinatario: input.usuario.email.trim().toLowerCase(),
      assunto: mensagem.assunto,
      urlRedefinicao: input.urlRedefinicao,
      caminhoRelativo,
      token,
      validadeMinutos: input.validadeMinutos,
      geradoEm: geradoEmDate.toISOString(),
      expiraEm: expiraEmDate.toISOString(),
    };

    this.envios.push(registro);
    if (this.envios.length > MAX_ENVIOS_MEMORIA) {
      this.envios.shift();
    }
  }

  obterUltimoPorEmail(email: string): EnvioRecuperacaoSandbox | null {
    const alvo = email.trim().toLowerCase();
    for (let i = this.envios.length - 1; i >= 0; i -= 1) {
      if (this.envios[i]?.emailDestinatario === alvo) {
        return this.envios[i] ?? null;
      }
    }
    return null;
  }

  listarEnvios(): readonly EnvioRecuperacaoSandbox[] {
    return [...this.envios];
  }

  limpar(): void {
    this.envios.length = 0;
  }
}

export const localSandboxEmailRecuperacaoQueue = new LocalSandboxEmailRecuperacaoQueue();

export interface TokenRecuperacaoStubRegistro {
  readonly id: string;
  readonly usuarioId: string;
  readonly tokenHash: string;
  readonly expiraEm: Date;
  usadoEm: Date | null;
}

export interface UsuarioStubRecuperacao extends UsuarioRecuperacao {
  status: 'ATIVO' | 'BLOQUEADO' | 'INATIVO';
  senhaHash: string;
  sessoesValidasDesde: Date | null;
}

/**
 * Armazenamento temporário STUB em memória (escopo acadêmico) para tokens de recuperação
 * de senha (HU-02). Simula expiração TTL, uso único e invalidação de tokens anteriores sem banco/Redis reais.
 */
export function createInMemoryStubRecuperacaoSenhaRepository(
  usuarios: Map<string, UsuarioStubRecuperacao>,
) {
  const tokens: TokenRecuperacaoStubRegistro[] = [];

  const repository: RecuperacaoSenhaRepository = {
    async buscarUsuarioAtivoPorEmail(email) {
      const normalizado = email.trim().toLowerCase();
      for (const usuario of usuarios.values()) {
        if (usuario.email.toLowerCase() === normalizado && usuario.status === 'ATIVO') {
          return { id: usuario.id, nome: usuario.nome, email: usuario.email };
        }
      }
      return null;
    },

    async registrarSolicitacao({ usuarioId, tokenHash, expiraEm, agora }) {
      for (const token of tokens) {
        if (token.usuarioId === usuarioId && token.usadoEm === null) {
          token.usadoEm = agora;
        }
      }
      const id = crypto.randomUUID();
      tokens.push({ id, usuarioId, tokenHash, expiraEm, usadoEm: null });
      return { id };
    },

    async redefinirSenha({ tokenHash, senhaHash, agora }) {
      const encontrado = tokens.find((t) => t.tokenHash === tokenHash);
      if (!encontrado || encontrado.usadoEm !== null || encontrado.expiraEm <= agora) {
        return 'TOKEN_INVALIDO';
      }

      const usuario = usuarios.get(encontrado.usuarioId);
      if (!usuario || usuario.status !== 'ATIVO') {
        return 'TOKEN_INVALIDO';
      }

      encontrado.usadoEm = agora;
      for (const outro of tokens) {
        if (outro.usuarioId === encontrado.usuarioId && outro.usadoEm === null) {
          outro.usadoEm = agora;
        }
      }
      usuario.senhaHash = senhaHash;
      usuario.sessoesValidasDesde = agora;
      return 'REDEFINIDA';
    },
  };

  return {
    repository,
    listarTokens: (): readonly TokenRecuperacaoStubRegistro[] => tokens.map((t) => ({ ...t })),
  };
}
