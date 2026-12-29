import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  type CadastroFiscalItem,
  chaveCadastro,
  type ClienteNotaProdutos,
  type FaltaPerfil,
  idsCadastroNotaProdutos,
  type PagamentoOrdem,
  perfisLinhaNotaProdutos,
  type PerfilTributarioLinha,
  type PerfilTributarioNota,
  separarPerfis,
} from "@/lib/fiscal/notaProdutosOS";

/**
 * Dados da aba "Venda de produtos" da OS (fases 5A a 5C): SÓ LEITURA. Quem emite é
 * useNotaProdutosEmissao; o servidor relê tudo e decide. 5B: lê também as peças de origem dos itens avulsos
 * (peca_origem_id) e confere os perfis informados na linha do avulso. Só roda com `habilitado` (fiscal visível + emissor
 * conectado + OS com peça separada ou produto/peça de estoque).
 */
export interface DadosNotaProdutosOS extends DadosNotaItens {
  cliente: ClienteNotaProdutos | null;
  /** Formas de pagamento gravadas na OS (5C). */
  pagamento: PagamentoOrdem | null;
}

/** O que a nota lê dos itens e da loja: igual para a OS e para a venda do PDV (Fiscal 9). */
export interface DadosNotaItens {
  cadastros: Record<string, CadastroFiscalItem>;
  perfisValidados: Set<string>;
  /** Perfis ativos da loja que ainda não valem, com o que falta (fase 6). */
  perfisPendentes: Record<string, FaltaPerfil[]>;
  /** Conteúdo dos perfis que valem (5C). */
  perfis: Record<string, PerfilTributarioNota>;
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

/** Lê cadastros, perfis, notas de entrada, loja e CSC. Erro de leitura lança (menos o do XML e o do CSC). */
export async function lerDadosNotaItens(idsProduto: string[], idsPeca: string[], idsPerfilLinha: string[]): Promise<DadosNotaItens> {
  const { data: { user } } = await supabase.auth.getUser();

  const [produtos, pecas, loja, csc, xmlProdutos, xmlPecas] = await Promise.all([
    lerCadastros("produtos", idsProduto),
    lerCadastros("pecas", idsPeca),
    user
      ? supabase.from("configuracoes_loja").select("inscricao_estadual, estado").eq("user_id", user.id).is("empresa_id", null).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.rpc("fiscal_csc_configurado" as never),
    lerXmlEntrada("produto_id", idsProduto),
    lerXmlEntrada("peca_id", idsPeca),
  ]);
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

  // Modelo global validado ou perfil da própria loja, confirmado e completo (a mesma regra do servidor).
  const idsPerfil = [...new Set([
    ...Object.values(cadastros).map((c) => c.perfil_tributario_id).filter((v): v is string => !!v),
    ...idsPerfilLinha,
  ])];
  let linhasPerfil: PerfilTributarioLinha[] = [];
  if (idsPerfil.length) {
    const r = await supabase.from("fiscal_perfis_tributarios")
      .select("id, user_id, ativo, validado_em, confirmado_em, regime_tributario, cfop, csosn_cst, origem, pis_cofins, aliquota_credito_sn, uf, tipo_item")
      .in("id", idsPerfil);
    if (r.error) throw r.error;
    linhasPerfil = r.data ?? [];
  }
  const { perfis, pendentes } = separarPerfis(linhasPerfil, user?.id ?? "");

  // XML de compra importado e não cancelado = tem nota de entrada.
  const comXmlEntrada = new Set<string>();
  const valida = (l: LinhaXml) => l.importacao?.status !== "cancelada";
  for (const l of xmlProdutos) if (l.produto_id && valida(l)) comXmlEntrada.add(chaveCadastro("produto", l.produto_id));
  for (const l of xmlPecas) if (l.peca_id && valida(l)) comXmlEntrada.add(chaveCadastro("peca", l.peca_id));

  return {
    cadastros,
    perfisValidados: new Set(Object.keys(perfis)),
    perfisPendentes: pendentes,
    perfis,
    comXmlEntrada,
    loja: (loja.data as { inscricao_estadual: string | null; estado: string | null } | null) ?? null,
    cscConfigurado: csc.error ? null : (csc.data as unknown) === true,
  };
}

export function useNotaProdutosOS(ordemId: string, avarias: unknown, habilitado: boolean) {
  const { produtos: idsProduto, pecas: idsPeca } = idsCadastroNotaProdutos(avarias);
  const idsPerfilLinha = perfisLinhaNotaProdutos(avarias);

  return useQuery({
    queryKey: ["nota-produtos-os", ordemId, idsProduto, idsPeca, idsPerfilLinha],
    enabled: habilitado,
    queryFn: async (): Promise<DadosNotaProdutosOS> => {
      const [dados, cliente] = await Promise.all([
        lerDadosNotaItens(idsProduto, idsPeca, idsPerfilLinha),
        supabase
          .from("ordens_servico")
          .select("forma_pagamento, segunda_forma_pagamento, valor_segunda_forma, cliente:clientes!ordens_servico_cliente_fkey(cpf, cnpj, endereco, numero, bairro, cidade, estado, cep, inscricao_estadual)")
          .eq("id", ordemId)
          .maybeSingle(),
      ]);
      if (cliente.error) throw cliente.error;
      const ordem = cliente.data as unknown as (PagamentoOrdem & { cliente: ClienteNotaProdutos | null }) | null;
      return { ...dados, cliente: ordem?.cliente ?? null, pagamento: ordem };
    },
  });
}
