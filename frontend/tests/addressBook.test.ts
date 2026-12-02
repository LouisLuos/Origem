import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatAddressLine,
  formatCep,
  type SavedAddress,
} from '../src/services/addressBookService.ts';
import {
  applyDefaultAddressInList,
  buildCheckoutQuoteKey,
  isValidBrazilUf,
  pickInitialCheckoutAddress,
  validateAddressBookForm,
} from '../src/utils/addressBook.util.ts';

const addrRecife: SavedAddress = {
  id: '11111111-1111-4111-8111-111111111111',
  cep: '50030230',
  logradouro: 'Rua da Aurora',
  numero: '100',
  complemento: 'Apto 202',
  bairro: 'Boa Vista',
  cidade: 'Recife',
  uf: 'PE',
  principal: false,
  criadoEm: '2026-12-01T10:00:00.000Z',
};

const addrSaoPaulo: SavedAddress = {
  id: '22222222-2222-4222-8222-222222222222',
  cep: '01310100',
  logradouro: 'Avenida Paulista',
  numero: '1500',
  bairro: 'Bela Vista',
  cidade: 'São Paulo',
  uf: 'SP',
  principal: true,
  criadoEm: '2026-12-01T11:00:00.000Z',
};

describe('HU-11 (Escopo Acadêmico) · Utilitários do Livro de Endereços e Checkout no Frontend', () => {
  it('valida CEP, UF brasileira e campos obrigatórios no formulário', () => {
    assert.equal(isValidBrazilUf('pe'), true);
    assert.equal(isValidBrazilUf('SP'), true);
    assert.equal(isValidBrazilUf('XX'), false);

    assert.equal(
      validateAddressBookForm({
        cep: '50030-230',
        logradouro: 'Rua da Aurora',
        numero: '100',
        complemento: '',
        bairro: 'Boa Vista',
        cidade: 'Recife',
        uf: 'PE',
      }),
      null,
    );

    assert.match(
      validateAddressBookForm({
        cep: '5003',
        logradouro: 'Rua da Aurora',
        numero: '100',
        complemento: '',
        bairro: 'Boa Vista',
        cidade: 'Recife',
        uf: 'PE',
      }) ?? '',
      /CEP/i,
    );

    assert.match(
      validateAddressBookForm({
        cep: '50030-230',
        logradouro: 'Rua da Aurora',
        numero: '100',
        complemento: '',
        bairro: 'Boa Vista',
        cidade: 'Recife',
        uf: 'ZZ',
      }) ?? '',
      /UF/i,
    );

    assert.match(
      validateAddressBookForm({
        cep: '50030-230',
        logradouro: '',
        numero: '100',
        complemento: '',
        bairro: 'Boa Vista',
        cidade: 'Recife',
        uf: 'PE',
      }) ?? '',
      /logradouro/i,
    );
  });

  it('seleciona automaticamente o endereço principal no checkout e faz fallback para o primeiro', () => {
    const escolhido = pickInitialCheckoutAddress([addrRecife, addrSaoPaulo]);
    assert.equal(escolhido?.id, addrSaoPaulo.id);

    const semPrincipal = pickInitialCheckoutAddress([
      { ...addrRecife, principal: false },
      { ...addrSaoPaulo, principal: false },
    ]);
    assert.equal(semPrincipal?.id, addrRecife.id);

    assert.equal(pickInitialCheckoutAddress([]), null);
  });

  it('reordena a lista e atualiza a marcação principal ao trocar endereço padrão', () => {
    const atualizado = applyDefaultAddressInList([addrSaoPaulo, addrRecife], addrRecife.id);
    assert.equal(atualizado[0]?.id, addrRecife.id);
    assert.equal(atualizado[0]?.principal, true);
    assert.equal(atualizado[1]?.id, addrSaoPaulo.id);
    assert.equal(atualizado[1]?.principal, false);
  });

  it('altera a chave de cotação ao trocar endereço no checkout para disparar recálculo de frete', () => {
    const k1 = buildCheckoutQuoteKey('grupo-1', addrRecife.id, addrRecife.cep);
    const k2 = buildCheckoutQuoteKey('grupo-1', addrSaoPaulo.id, addrSaoPaulo.cep);
    assert.notEqual(k1, k2);
  });

  it('formata CEP e linha de endereço corretamente', () => {
    assert.equal(formatCep('50030230'), '50030-230');
    assert.equal(
      formatAddressLine(addrRecife),
      'Rua da Aurora, 100, Apto 202 · Boa Vista',
    );
    assert.equal(formatAddressLine(addrSaoPaulo), 'Avenida Paulista, 1500 · Bela Vista');
  });
});
