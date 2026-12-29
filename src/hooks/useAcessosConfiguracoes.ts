import { useFiscalVisivelStatus } from "@/hooks/useFiscalVisivel";
import { useImportacaoXmlCompraVisivelStatus } from "@/hooks/useImportacaoXmlCompraVisivel";
import { useAssinatura } from "@/hooks/useAssinatura";
import { useConfiguracaoEstoque } from "@/hooks/useConfiguracaoEstoque";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useNotaVendaDisponivel } from "@/hooks/useNotaVendaDisponivel";
import type { AcessosConfiguracoes } from "@/lib/configuracoes/abasConfiguracoes";

/** { visivel, carregando } → true/false, ou null enquanto carrega. */
const acesso = ({ visivel, carregando }: { visivel: boolean; carregando: boolean }) => (carregando ? null : visivel);

/**
 * O que a pessoa pode ver em Configurações, juntando as regras das telas de
 * origem (a lista de seções fica em src/lib/configuracoes/abasConfiguracoes.ts).
 * Seção trazida do PDV, de Vendas, da OS ou de Produtos: só para quem abre
 * aquela tela (funcionário pela permissão, dono pelo plano, como em
 * ComVerificacaoFuncionario + ComVerificacaoPlano).
 */
export function useAcessosConfiguracoes(): AcessosConfiguracoes {
  const fiscal = acesso(useFiscalVisivelStatus());
  const importacaoXml = acesso(useImportacaoXmlCompraVisivelStatus());
  const { isFuncionario, temAcessoModulo: permitido } = useFuncionarioPermissoes();
  const { temAcessoModulo: noPlano } = useAssinatura();
  const { disponivel: notaVenda } = useNotaVendaDisponivel();
  const estoque = useConfiguracaoEstoque();
  const abre = (modulo: "pdv" | "vendas" | "ordem_servico" | "produtos_pecas") => (isFuncionario ? permitido(modulo) : noPlano(modulo));

  return {
    fiscal,
    importacaoXml,
    pdv: abre("pdv"),
    vendas: abre("vendas"),
    os: abre("ordem_servico"),
    produtos: abre("produtos_pecas"),
    notaVenda,
    estoqueBaixo: estoque.carregando ? null : estoque.ehDono && estoque.tabelaDisponivel,
  };
}
