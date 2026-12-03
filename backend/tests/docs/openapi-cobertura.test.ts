/**
 * Garante que a documentação OpenAPI permanece completa e coerente com o backend entregue:
 * - toda rota registrada nos arquivos de `src/routes` (montada em /api/v1) está documentada;
 * - a especificação não documenta rotas ou métodos inexistentes.
 *
 * As rotas são lidas do código-fonte (prefixos de `routes/index.ts` + `router.<método>('caminho')`
 * de cada arquivo), porque o Express 5 não expõe o caminho de montagem dos sub-roteadores.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { buildOpenApiSpec } from '../../src/docs/openapi.spec.js';

const METODOS = ['get', 'post', 'put', 'patch', 'delete'] as const;
const DIR_ROTAS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/routes');

function lerRota(arquivo: string): string {
  return readFileSync(path.join(DIR_ROTAS, arquivo), 'utf8');
}

/** `:param` → `{param}` e junção de prefixo + caminho sem barra final. */
function paraCaminhoOpenApi(prefixo: string, caminho: string): string {
  const completo = `${prefixo}/${caminho}`.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
  return completo.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function coletarRotasDoCodigo(): Set<string> {
  const indice = lerRota('index.ts');

  // Variável importada → arquivo de rota, e constantes `*_ROUTE_PATH` exportadas pelos arquivos.
  const arquivoPorVariavel = new Map<string, string>();
  const constantes = new Map<string, string>();
  for (const [, nomes, arquivo] of indice.matchAll(/import\s*\{([^}]+)\}\s*from\s*'\.\/([\w.]+)\.js'/g)) {
    for (const nome of (nomes as string).split(',').map((n) => n.trim()).filter(Boolean)) {
      arquivoPorVariavel.set(nome, `${arquivo}.ts`);
      const fonte = lerRota(`${arquivo}.ts`);
      const valor = fonte.match(new RegExp(`export const ${nome}\\s*=\\s*'([^']+)'`));
      if (valor) constantes.set(nome, valor[1] as string);
    }
  }

  const rotas = new Set<string>();
  for (const [, prefixoBruto, variavel] of indice.matchAll(/routes\.use\(\s*([^,]+?)\s*,\s*(\w+)\s*\)/g)) {
    const prefixoLimpo = (prefixoBruto as string).trim();
    const prefixo = prefixoLimpo.startsWith("'")
      ? prefixoLimpo.slice(1, -1)
      : constantes.get(prefixoLimpo);
    const arquivo = arquivoPorVariavel.get(variavel as string);
    assert.ok(prefixo !== undefined, `Prefixo não resolvido em routes/index.ts: ${prefixoLimpo}`);
    assert.ok(arquivo, `Arquivo de rota não encontrado para ${variavel}`);

    const fonte = lerRota(arquivo as string);
    const registro = /\b\w+\.(get|post|put|patch|delete)\(\s*['`]([^'`]+)['`]/g;
    for (const [, metodo, caminho] of fonte.matchAll(registro)) {
      rotas.add(`${(metodo as string).toUpperCase()} ${paraCaminhoOpenApi(prefixo as string, caminho as string)}`);
    }
  }
  return rotas;
}

function coletarRotasDocumentadas(): Set<string> {
  const spec = buildOpenApiSpec();
  const rotas = new Set<string>();
  for (const [caminho, item] of Object.entries(spec.paths)) {
    for (const metodo of METODOS) {
      if ((item as Record<string, unknown>)[metodo]) rotas.add(`${metodo.toUpperCase()} ${caminho}`);
    }
  }
  return rotas;
}

describe('OpenAPI — cobertura completa das rotas do backend', () => {
  const doCodigo = coletarRotasDoCodigo();
  const documentadas = coletarRotasDocumentadas();

  it('encontra as rotas registradas no código (sanidade do leitor)', () => {
    assert.ok(doCodigo.size >= 70, `Poucas rotas lidas do código: ${doCodigo.size}`);
    assert.ok(doCodigo.has('GET /catalogo'));
    assert.ok(doCodigo.has('POST /atelies/{atelieId}/pecas'));
  });

  it('documenta todas as rotas registradas no backend', () => {
    const faltando = [...doCodigo].filter((rota) => !documentadas.has(rota)).sort();
    assert.deepEqual(faltando, [], `Rotas sem documentação OpenAPI:\n${faltando.join('\n')}`);
  });

  it('não documenta rotas ou métodos inexistentes', () => {
    const inexistentes = [...documentadas].filter((rota) => !doCodigo.has(rota)).sort();
    assert.deepEqual(inexistentes, [], `Rotas documentadas que não existem no backend:\n${inexistentes.join('\n')}`);
  });

  it('resolve todos os $ref e usa apenas tags declaradas', () => {
    const spec = buildOpenApiSpec();
    const schemas = (spec.components as { schemas: Record<string, unknown> }).schemas;
    const texto = JSON.stringify(spec);
    const refsQuebradas = [...texto.matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)]
      .map(([, nome]) => nome as string)
      .filter((nome) => !(nome in schemas));
    assert.deepEqual([...new Set(refsQuebradas)], [], 'Schemas referenciados e não definidos');

    const declaradas = new Set(spec.tags.map((tag) => tag.name));
    const usadas = new Set<string>();
    for (const item of Object.values(spec.paths)) {
      for (const metodo of METODOS) {
        const operacao = (item as Record<string, { tags?: string[] } | undefined>)[metodo];
        for (const tag of operacao?.tags ?? []) usadas.add(tag);
      }
    }
    assert.deepEqual([...usadas].filter((tag) => !declaradas.has(tag)), [], 'Tags usadas e não declaradas');
  });
});
