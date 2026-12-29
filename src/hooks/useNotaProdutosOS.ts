import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  type CadastroFiscalItem,
  chaveCadastro,
  type ClienteNotaProdutos,
  idsCadastroNotaProdutos,
  type PagamentoOrdem,
  perfisLinhaNotaProdutos,
  type PerfilTributarioNota,
} from "@/lib/fiscal/notaProdutosOS";

/**
 * Dados da aba "Venda de produtos" da OS (fases 5A a 5C): SÓ LEITURA. Quem emite é
 * useNotaProdutosEmissao; o servidor relê tudo e decide. 5B: lê também as peças de origem dos itens avulsos
 * (peca_origem_id) e confere os perfis informados na linha do avulso. Só roda com `habilitado` (fiscal visível + emissor
 * conectado + OS com peça separada ou produto/peça de estoque).
 */
export interface DadosNotaProdutosOS {
  cliente: ClienteNotaProdutos | null;
  cadastros: Record<string, CadastroFiscalItem>;
  perfisValidados: Set<string>;
  /** Conteúdo dos perfis validados (5C). */
  perfis: Record<string, PerfilTributarioNota>;
  /** Formas de pagamento gravadas na OS (5C). */
  pagamento: PagamentoOrdem | null;
  comXmlEntrada: Set<string>;
  loja: { inscricao_estadual: string | null; estado: string | null } | null;
  /** null = não deu para conferir (RPC ainda não criada ou falhou). */
  cscConfigurado: boolean | null;
}

interface LinhaCadastro {
  id: string;
  ncm: string | null;
  cest: string | null;
  unidade: string | null;
  perfil_tributario_id: string | null;
  tem_nota_entrada?: boolean | null;
}

const COLUNAS = "id, ncm, cest, unidade, perfil_tributario_id";

/** Coluna inexistente (migration da 5A ainda não aplicada): lê sem ela em vez de quebrar a caixa. */
const colunaNaoExiste = (e: { code?: string } | null): boolean => e?.code === "42703";

async function lerCadastros(tabela: "produtos" | "pecas", ids: string[]): Promise<LinhaCadastro[]> {
  if (ids.length === 0) return [];
  const comNota = await supabase.from(tabela).select(`${COLUNAS}, tem_nota_entrada` as never).in("id", ids);
  if (!comNota.error) return (comNota.data ?? []) as unknown as LinhaCadastro[];
  if (!colunaNaoExiste(comNota.error)) throw comNota.error;
  const semNota = await supabase.from(tabela).select(COLUNAS).in("id", ids);
  if (semNota.error) throw semNota.error;
  return (semNota.data ?? []) as unknown as LinhaCadastro[];
}

type LinhaXml = { produto_id?: string | null; peca_id?: string | null; importacao: { status: string } | null };

/** Itens de XML de compra importado (tabela fora dos tipos gerados). Falha não derruba a aba: só deixa de contar. */
async function lerXmlEntrada(coluna: "produto_id" | "peca_id", ids: string[]): Promise<LinhaXml[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from("compras_xml_itens" as never)
    .select(`${coluna}, importacao:compras_xml_importadas(status)` as never)
    .in(coluna as never, ids as never);
  if (error) return [];
  return (data ?? []) as unknown as LinhaXml[];
}

export function useNotaProdutosOS(ordemId: string, avarias: unknown, habilitado: boolean) {
  const { produtos: idsProduto, pecas: idsPeca } = idsCadastroNotaProdutos(avarias);
  const idsPerfilLinha = perfisLinhaNotaProdutos(avarias);

  return useQuery({
    queryKey: ["nota-produtos-os", ordemId, idsProduto, idsPeca, idsPerfilLinha],
    enabled: habilitado,
    queryFn: async (): Promise<DadosNotaProdutosOS> => {
      const { data: { user } } = await supabase.auth.getUser();

      const [produtos, pecas, cliente, loja, csc, xmlProdutos, xmlPecas] = await Promise.all([
        lerCadastros("produtos", idsProduto),
        lerCadastros("pecas", idsPeca),
        supabase
          .from("ordens_servico")
          .select("forma_pagamento, segunda_forma_pagamento, valor_segunda_forma, cliente:clientes!ordens_servico_cliente_fkey(cpf, cnpj, endereco, numero, bairro, cidade, estado, cep)")
          .eq("id", ordemId)
          .maybeSingle(),
        user
          ? supabase.from("configuracoes_loja").select("inscricao_estadual, estado").eq("user_id", user.id).is("empresa_id", null).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase.rpc("fiscal_csc_configurado" as never),
        lerXmlEntrada("produto_id", idsProduto),
        lerXmlEntrada("peca_id", idsPeca),
      ]);
      if (cliente.error) throw cliente.error;
      if (loja.error) throw loja.error;

      const cadastros: Record<string, CadastroFiscalItem> = {};
      const guardar = (tipo: "produto" | "peca", linhas: LinhaCadastro[]) => {
        for (const l of linhas) {
          cadastros[chaveCadastro(tipo, l.id)] = {
            ncm: l.ncm,
            cest: l.cest,
            unidade: l.unidade,
            perfil_tributario_id: l.perfil_tributario_id,
            tem_nota_entrada: typeof l.tem_nota_entrada === "boolean" ? l.tem_nota_entrada : null,
          };
        }
      };
      guardar("produto", produtos);
      guardar("peca", pecas);

      // Perfis ativos e validados pelo contador (perfil sem validado_em não vale).
      const idsPerfil = [...new Set([
        ...Object.values(cadastros).map((c) => c.perfil_tributario_id).filter((v): v is string => !!v),
        ...idsPerfilLinha,
      ])];
      const perfisValidados = new Set<string>();
      const conteudoPerfis: Record<string, PerfilTributarioNota> = {};
      if (idsPerfil.length) {
        const perfis = await supabase.from("fiscal_perfis_tributarios")
          .select("id, ativo, validado_em, regime_tributario, cfop, csosn_cst, origem, pis_cofins, uf, tipo_item").in("id", idsPerfil);
        if (perfis.error) throw perfis.error;
        for (const p of perfis.data ?? []) {
          if (!p.ativo || !p.validado_em) continue;
          perfisValidados.add(p.id);
          conteudoPerfis[p.id] = p;
        }
      }

      // XML de compra importado e não cancelado = tem nota de entrada.
      const comXmlEntrada = new Set<string>();
      const valida = (l: LinhaXml) => l.importacao?.status !== "cancelada";
      for (const l of xmlProdutos) if (l.produto_id && valida(l)) comXmlEntrada.add(chaveCadastro("produto", l.produto_id));
      for (const l of xmlPecas) if (l.peca_id && valida(l)) comXmlEntrada.add(chaveCadastro("peca", l.peca_id));

      const ordem = cliente.data as unknown as (PagamentoOrdem & { cliente: ClienteNotaProdutos | null }) | null;
      return {
        cliente: ordem?.cliente ?? null,
        cadastros,
        perfisValidados,
        perfis: conteudoPerfis,
        pagamento: ordem,
        comXmlEntrada,
        loja: (loja.data as { inscricao_estadual: string | null; estado: string | null } | null) ?? null,
        cscConfigurado: csc.error ? null : (csc.data as unknown) === true,
      };
    },
  });
}
