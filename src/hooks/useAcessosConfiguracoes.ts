import type { AcessosConfiguracoes } from "@/lib/configuracoes/abasConfiguracoes";

/**
 * O que a pessoa pode ver em Configurações, juntando as regras das telas de
 * origem (a lista de seções fica em src/lib/configuracoes/abasConfiguracoes.ts).
 * As seções do Fiscal, do PDV e de Produtos entram nos próximos passos.
 */
export function useAcessosConfiguracoes(): AcessosConfiguracoes {
  return { fiscal: false, importacaoXml: false, pdv: false, vendas: false, os: false, produtos: false, notaVenda: false, estoqueBaixo: false };
}
