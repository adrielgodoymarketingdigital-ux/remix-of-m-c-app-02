import { useFiscalVisivelStatus } from "@/hooks/useFiscalVisivel";
import { useImportacaoXmlCompraVisivelStatus } from "@/hooks/useImportacaoXmlCompraVisivel";
import type { AcessosConfiguracoes } from "@/lib/configuracoes/abasConfiguracoes";

/** { visivel, carregando } → true/false, ou null enquanto carrega. */
const acesso = ({ visivel, carregando }: { visivel: boolean; carregando: boolean }) => (carregando ? null : visivel);

/**
 * O que a pessoa pode ver em Configurações, juntando as regras das telas de
 * origem (a lista de seções fica em src/lib/configuracoes/abasConfiguracoes.ts).
 * As seções do PDV, de Vendas e de Produtos entram no próximo passo.
 */
export function useAcessosConfiguracoes(): AcessosConfiguracoes {
  const fiscal = acesso(useFiscalVisivelStatus());
  const importacaoXml = acesso(useImportacaoXmlCompraVisivelStatus());
  return { fiscal, importacaoXml, pdv: false, vendas: false, os: false, produtos: false, notaVenda: false, estoqueBaixo: false };
}
