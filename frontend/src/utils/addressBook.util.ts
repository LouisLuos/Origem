/**
 * Utilitários puros do Livro de Endereços do Comprador (HU-11).
 * Centraliza validação de CEP/UF, seleção do endereço principal e chave de recálculo de frete no checkout.
 */

export const BRAZIL_UFS = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA',
  'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
] as const

export interface AddressLike {
  readonly id: string
  readonly cep: string
  readonly logradouro: string
  readonly numero: string
  readonly complemento?: string
  readonly bairro: string
  readonly cidade: string
  readonly uf: string
  readonly principal: boolean
  readonly criadoEm: string
}

export interface AddressBookFormFields {
  readonly cep: string
  readonly logradouro: string
  readonly numero: string
  readonly complemento: string
  readonly bairro: string
  readonly cidade: string
  readonly uf: string
}

export function isValidBrazilUf(uf: string): boolean {
  return (BRAZIL_UFS as readonly string[]).includes(uf.trim().toUpperCase())
}

export function validateAddressBookForm(form: AddressBookFormFields): string | null {
  if (form.cep.replace(/\D/g, '').length !== 8) {
    return 'Informe um CEP válido com 8 dígitos.'
  }
  const required: ReadonlyArray<[keyof AddressBookFormFields, string]> = [
    ['logradouro', 'o logradouro'],
    ['numero', 'o número'],
    ['bairro', 'o bairro'],
    ['cidade', 'a cidade'],
  ]
  const missing = required.find(([field]) => !form[field].trim())
  if (missing) return `Informe ${missing[1]}.`

  if (!isValidBrazilUf(form.uf)) {
    return 'Informe uma UF brasileira válida (ex.: PE, SP, RJ).'
  }

  return null
}

/** Seleciona o endereço principal do comprador no checkout, com fallback para o primeiro endereço salvo. */
export function pickInitialCheckoutAddress<T extends { readonly principal: boolean }>(
  addresses: readonly T[],
): T | null {
  if (addresses.length === 0) return null
  return addresses.find((item) => item.principal) ?? addresses[0] ?? null
}

/** Atualiza localmente a lista de endereços colocando o novo endereço principal no topo. */
export function applyDefaultAddressInList<T extends { readonly id: string; readonly principal: boolean }>(
  addresses: readonly T[],
  defaultId: string,
): T[] {
  const updated = addresses.map((item) => ({
    ...item,
    principal: item.id === defaultId,
  }))
  return [...updated].sort((a, b) => Number(b.principal) - Number(a.principal))
}

/**
 * Gera chave canônica para disparar recálculo de frete no checkout sempre que mudar
 * a reserva, o endereço salvo selecionado ou o CEP digitado.
 */
export function buildCheckoutQuoteKey(
  reservaGrupoId: string,
  selectedAddressId: string,
  zipDigits: string,
): string {
  return `${reservaGrupoId}:${selectedAddressId}:${zipDigits}`
}
