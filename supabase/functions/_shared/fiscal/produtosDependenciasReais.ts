// Dependências reais de fiscal-produtos-emitir e fiscal-produtos-consultar (fase 5C).
// Os mesmos secrets da NFS-e em HOMOLOGAÇÃO; nenhum secret de produção é lido aqui.
import { dependenciasNfseReais } from "./nfseDependenciasReais.ts";
import type { DependenciasProdutos } from "./produtosAcesso.ts";
import { criarSpedyProdutos } from "./spedyProdutos.ts";

export const dependenciasProdutosReais = (nome: string): DependenciasProdutos => ({
  ...dependenciasNfseReais(nome),
  produtos: criarSpedyProdutos({ fetch: (...a) => fetch(...a) }),
});
