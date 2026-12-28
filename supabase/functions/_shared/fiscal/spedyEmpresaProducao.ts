// Adaptador da Spedy para a empresa REAL de uma loja (D3): criar a empresa, enviar
// e ler o certificado, na URL de PRODUÇÃO. Separado de criarSpedy (sandbox) de
// propósito: nenhum parâmetro transforma um no outro.
//
// ENTREGA A: existe e é testado, mas NENHUMA Edge Function o importa ainda. Quem
// vai usar é a ativação de produção (Entrega B), depois de reservar a vaga.
//
// chaveTitular = secret SPEDY_PROD_API_KEY. Só leitura/criação de /companies.
import { type ClienteEmpresa, criarClienteEmpresa, type OpcoesSpedy, urlSpedy } from "./spedy.ts";

/** Sem atualizarConfiguracoes: configurar a empresa em produção é assunto da Entrega B. */
export type ProvedorEmpresaProducao = Omit<ClienteEmpresa, "atualizarConfiguracoes">;

export function criarSpedyEmpresaProducao(op: OpcoesSpedy): ProvedorEmpresaProducao {
  const { atualizarConfiguracoes: _fora, ...cliente } = criarClienteEmpresa(urlSpedy("producao"), op);
  return cliente;
}
