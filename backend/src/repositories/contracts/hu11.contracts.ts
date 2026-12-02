export interface DadosEnderecoComprador {
  readonly cep: string;
  readonly logradouro: string;
  readonly numero: string;
  readonly complemento?: string;
  readonly bairro: string;
  readonly cidade: string;
  readonly uf: string;
  /** Quando `true`, define este endereço como principal do comprador. */
  readonly principal?: boolean;
}

export interface EnderecoComprador extends Omit<DadosEnderecoComprador, 'principal'> {
  readonly id: string;
  readonly principal: boolean;
  readonly criadoEm: string;
}

export type ResultadoCriacaoEndereco =
  | { readonly status: 'CRIADO'; readonly endereco: EnderecoComprador }
  | { readonly status: 'LIMITE_ATINGIDO' };

export interface EnderecoCompradorRepository {
  listarPorUsuario(usuarioId: string): Promise<EnderecoComprador[]>;
  buscarPorId(usuarioId: string, enderecoId: string): Promise<EnderecoComprador | null>;
  /** Conta e cria na mesma transação, com o usuário travado, para que cadastros simultâneos não ultrapassem o limite. */
  criarRespeitandoLimite(
    usuarioId: string,
    dados: DadosEnderecoComprador,
    limite: number,
  ): Promise<ResultadoCriacaoEndereco>;
  atualizar(
    usuarioId: string,
    enderecoId: string,
    dados: DadosEnderecoComprador,
  ): Promise<EnderecoComprador | null>;
  definirPrincipal(usuarioId: string, enderecoId: string): Promise<EnderecoComprador | null>;
  remover(usuarioId: string, enderecoId: string): Promise<boolean>;
}
