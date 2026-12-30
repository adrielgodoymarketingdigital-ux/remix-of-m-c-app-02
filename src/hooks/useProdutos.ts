import { useState, useCallback, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { ItemEstoque, Produto, Peca, FormularioProduto, VariacaoInput } from '@/types/produto';
import { useFuncionarioPermissoes } from './useFuncionarioPermissoes';
import { useAssinatura } from './useAssinatura';
import { useIdentidade } from './useResolvedUserId';
import { montarEntradaEstoque, mensagemSucessoEntrada, traduzirErroEntradaEstoque, type CamposEntradaEstoque } from '@/lib/estoque/montarEntradaEstoque';
import { withRetry } from '@/lib/supabase-retry';
import { buscarCandidatosDuplicados as buscarCandidatosNoBanco, buscarItemDaLoja as buscarItemNoBanco } from '@/lib/produtos/candidatosDuplicados';
import { criarControleRequisicao, type ResultadoCarregarTodos } from '@/lib/produtos/carregamentoItens';
import { executarConversaoTipo, renomearVariacao as renomearVariacaoCore, adicionarVariacaoAoGrupo as adicionarVariacaoAoGrupoCore, removerDoGrupo as removerDoGrupoCore } from '@/lib/produtos/conversaoTipo';

/** Dados opcionais da compra numa reposição (tela Repor Estoque). */
export type DadosCompraEntrada = Omit<CamposEntradaEstoque, 'tipo' | 'itemId' | 'quantidade'>;

export const useProdutos = () => {
  const [items, setItems] = useState<ItemEstoque[]>([]);
  const [loading, setLoading] = useState(false);
  // Erro da última carga da lista (null = ok). Só o SelecionadorProduto da OS usa;
  // as outras telas ignoram e seguem com o toast de sempre.
  const [erroCarregamento, setErroCarregamento] = useState<string | null>(null);
  // Só a chamada mais recente de carregarTodos grava items/loading/erro: uma
  // resposta antiga que chega por último não sobrescreve a nova.
  const [controleRequisicao] = useState(criarControleRequisicao);
  const { lojaUserId, podeSincronizarProdutos, isFuncionario } = useFuncionarioPermissoes();
  const { podeCadastrarProduto, limites } = useAssinatura();
  const { userId: resolvedUserId, empresaId: empresaFiltro, carregando: identidadeCarregando, isFilial } = useIdentidade();

  const carregarTodos = useCallback(async (): Promise<ResultadoCarregarTodos> => {
    if (identidadeCarregando) return { status: 'ignorado' };
    const ehAtual = controleRequisicao.iniciar();
    setLoading(true);
    setErroCarregamento(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) {
        if (!ehAtual()) return { status: 'ignorado' };
        setErroCarregamento('Sessão não encontrada');
        return { status: 'sem_sessao' };
      }

      const userId = resolvedUserId ?? user.id;

      console.log('[useProdutos] userId:', userId, '| empresaFiltro:', empresaFiltro, '| resolvedUserId:', resolvedUserId);

      const carregarPaginado = async (tabela: 'produtos' | 'pecas') => {
        const linhas: any[] = [];
        const tamanhoPagina = 1000;
        let pagina = 0;
        while (true) {
          let q = supabase
            .from(tabela)
            .select('*')
            .eq('user_id', userId)
            .is('deleted_at', null)
            .order('nome')
            .order('id')
            .range(pagina * tamanhoPagina, pagina * tamanhoPagina + tamanhoPagina - 1);
          if (empresaFiltro) {
            q = isFilial
              ? q.eq('empresa_id', empresaFiltro)
              : q.or(`empresa_id.eq.${empresaFiltro},empresa_id.is.null`);
          }
          const { data, error } = await q;
          if (error) throw error;
          linhas.push(...(data || []));
          if (!data || data.length < tamanhoPagina) break;
          pagina++;
        }
        return linhas;
      };

      // Chamada já substituída por outra mais nova: não consulta nem repete mais (null).
      const resultado = await withRetry(async () => {
        if (!ehAtual()) return null;
        return Promise.all([
          carregarPaginado('produtos'),
          carregarPaginado('pecas'),
          supabase.from('fornecedores').select('id, nome').eq('user_id', userId),
          supabase.from('categorias_produtos').select('id, nome, cor').eq('user_id', userId)
        ]);
      }, 'useProdutos.carregarTodos', 3); // 1 + até 2 novas tentativas (1s, 2s); erro de sessão não repete

      if (!resultado || !ehAtual()) return { status: 'ignorado' };
      const [
        produtos,
        pecas,
        { data: fornecedoresData },
        { data: categoriasData }
      ] = resultado;

      console.log('[useProdutos] produtos retornados:', produtos?.length, '| pecas retornadas:', pecas?.length);

      const fornecedoresMap = new Map((fornecedoresData || []).map(f => [f.id, f.nome]));
      const categoriasMap = new Map((categoriasData as any[] || []).map((c: any) => [c.id, { nome: c.nome, cor: c.cor }]));

      const produtosComTipo: Produto[] = (produtos || []).map(p => ({
        ...p,
        tipo: 'produto' as const,
        custo: Number(p.custo || 0),
        preco: Number(p.preco || 0),
        preco_atacado: (p as any).preco_atacado != null ? Number((p as any).preco_atacado) : null,
        lucro: Number(p.lucro || 0),
        quantidade: p.quantidade || 0,
        codigo_barras: (p as any).codigo_barras || undefined,
        fotos: Array.isArray((p as any).fotos) ? (p as any).fotos : [],
        fornecedor_id: (p as any).fornecedor_id || null,
        fornecedor_nome: (p as any).fornecedor_id ? fornecedoresMap.get((p as any).fornecedor_id) || null : null,
        categoria_id: (p as any).categoria_id || null,
        categoria_nome: (p as any).categoria_id ? categoriasMap.get((p as any).categoria_id)?.nome || null : null,
        categoria_cor: (p as any).categoria_id ? categoriasMap.get((p as any).categoria_id)?.cor || null : null,
      }));

      const pecasComTipo: Peca[] = (pecas || []).map(p => ({
        ...p,
        tipo: 'peca' as const,
        custo: Number(p.custo || 0),
        preco: Number(p.preco || 0),
        preco_atacado: (p as any).preco_atacado != null ? Number((p as any).preco_atacado) : null,
        quantidade: p.quantidade || 0,
        codigo_barras: (p as any).codigo_barras || undefined,
        fotos: Array.isArray((p as any).fotos) ? (p as any).fotos : [],
        fornecedor_id: (p as any).fornecedor_id || null,
        fornecedor_nome: (p as any).fornecedor_id ? fornecedoresMap.get((p as any).fornecedor_id) || null : null,
        categoria_id: (p as any).categoria_id || null,
        categoria_nome: (p as any).categoria_id ? categoriasMap.get((p as any).categoria_id)?.nome || null : null,
        categoria_cor: (p as any).categoria_id ? categoriasMap.get((p as any).categoria_id)?.cor || null : null,
        peca_pai_id: (p as any).peca_pai_id || null,
        variacao_label: (p as any).variacao_label || null,
      }));

      const todosItems = [...produtosComTipo, ...pecasComTipo].sort((a, b) =>
        a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' })
      );

      setItems(todosItems);
      return { status: 'ok', total: todosItems.length };
    } catch (error: any) {
      console.error('Erro ao carregar itens:', error);
      if (!ehAtual()) return { status: 'ignorado' };
      const erroSessao = !!(error?.message?.includes("Auth") || error?.message?.includes("JWT") || error?.message?.includes("refresh_token"));
      if (!erroSessao) {
        toast.error('Erro ao carregar itens', {
          description: error.message
        });
      }
      const mensagem = String(error?.message || 'Erro ao carregar itens');
      setErroCarregamento(mensagem);
      return { status: 'erro', erroSessao, mensagem };
    } finally {
      if (ehAtual()) setLoading(false);
    }
  }, [resolvedUserId, empresaFiltro, identidadeCarregando, lojaUserId, podeSincronizarProdutos, isFuncionario, controleRequisicao]);

  /** Possíveis duplicados lidos na hora de salvar (vazio se a leitura falhar). */
  const buscarCandidatosDuplicados = useCallback(async (nome: string, codigos: string[]) => {
    if (!resolvedUserId) return [];
    return buscarCandidatosNoBanco(supabase, { userId: resolvedUserId, empresaId: empresaFiltro, isFilial }, nome, codigos);
  }, [resolvedUserId, empresaFiltro, isFilial]);

  /** Item da loja atual com preço, custo e estoque de agora; null = não é desta loja ou foi excluído. */
  const buscarItemDaLoja = useCallback(async (id: string, tipo: 'produto' | 'peca') => {
    if (!resolvedUserId) return null;
    return buscarItemNoBanco(supabase, { userId: resolvedUserId, empresaId: empresaFiltro, isFilial }, id, tipo);
  }, [resolvedUserId, empresaFiltro, isFilial]);

  /** Devolve o id do item criado (verdadeiro) ou false. */
  const criar = useCallback(async (dados: FormularioProduto): Promise<string | false> => {
    try {
      // Verificar limite do plano antes de criar
      const verificacao = await podeCadastrarProduto();
      if (!verificacao.permitido) {
        toast.error('Limite de produtos atingido', {
          description: limites.produtos_mes === -1 
            ? 'Não foi possível verificar o limite.'
            : `Seu plano permite até ${limites.produtos_mes} produtos/peças por mês. Você já cadastrou ${verificacao.usados}. Faça upgrade para adicionar mais!`
        });
        return false;
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = resolvedUserId ?? user.id;
      const id = crypto.randomUUID();

      if (dados.tipo === 'produto') {
        const { error } = await supabase.from('produtos').insert({
          id,
          nome: dados.nome,
          sku: dados.codigo || null,
          codigo_barras: dados.codigo_barras || null,
          quantidade: dados.quantidade,
          custo: dados.custo,
          preco: dados.preco,
          preco_atacado: dados.preco_atacado ?? null,
          user_id: userId,
          empresa_id: empresaFiltro ?? null,
          fotos: dados.fotos || [],
          fornecedor_id: dados.fornecedor_id || null,
          categoria_id: dados.categoria_id || null,
          // Colunas fiscais só quando o formulário mostrou o bloco (useFiscalVisivel).
          ...(dados.fiscal ?? {}),
          // Estoque mínimo só quando a coluna existe e o valor mudou (o formulário decide).
          ...(dados.estoque_minimo !== undefined ? { estoque_minimo: dados.estoque_minimo } : {}),
          ...(dados.qualidade !== undefined ? { qualidade: dados.qualidade } : {}),
        } as any);

        if (error) throw error;
        toast.success('Produto cadastrado com sucesso!');
      } else {
        const { error } = await supabase.from('pecas').insert({
          id,
          nome: dados.nome,
          quantidade: dados.quantidade,
          custo: dados.custo,
          preco: dados.preco,
          preco_atacado: dados.preco_atacado ?? null,
          user_id: userId,
          empresa_id: empresaFiltro ?? null,
          codigo_barras: dados.codigo_barras || null,
          fotos: dados.fotos || [],
          fornecedor_id: dados.fornecedor_id || null,
          categoria_id: dados.categoria_id || null,
          // Colunas fiscais só quando o formulário mostrou o bloco (useFiscalVisivel).
          ...(dados.fiscal ?? {}),
          // Estoque mínimo só quando a coluna existe e o valor mudou (o formulário decide).
          ...(dados.estoque_minimo !== undefined ? { estoque_minimo: dados.estoque_minimo } : {}),
          ...(dados.qualidade !== undefined ? { qualidade: dados.qualidade } : {}),
        } as any);

        if (error) throw error;

        // Marcar passo do onboarding (assistência) como concluído
        const { error: onboardingError } = await supabase.rpc('update_onboarding_step', {
          _user_id: user.id,
          _step: 'peca_cadastrada',
        });

        // Fallback: se o RPC falhar por alguma razão, atualiza diretamente o registro
        if (onboardingError) {
          console.error('[Onboarding] Falha ao marcar peca_cadastrada via RPC:', onboardingError);
          const now = new Date().toISOString();
          const { error: fallbackError } = await supabase
            .from('user_onboarding')
            .update({
              step_peca_cadastrada: true,
              step_peca_cadastrada_at: now,
              updated_at: now,
            } as any)
            .eq('user_id', user.id);

          if (fallbackError) {
            console.error('[Onboarding] Falha no fallback de peca_cadastrada:', fallbackError);
          }
        }

        toast.success('Peça cadastrada com sucesso!');
      }

      await carregarTodos();
      return id;
    } catch (error: any) {
      toast.error('Erro ao cadastrar', {
        description: error.message,
      });
      return false;
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro, lojaUserId, podeSincronizarProdutos, isFuncionario, podeCadastrarProduto, limites.produtos_mes]);

  const atualizar = useCallback(async (id: string, dados: FormularioProduto) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = resolvedUserId ?? user.id;

      if (dados.tipo === 'produto') {
        const { error } = await supabase.from('produtos').update({
          nome: dados.nome,
          sku: dados.codigo || null,
          codigo_barras: dados.codigo_barras || null,
          quantidade: dados.quantidade,
          custo: dados.custo,
          preco: dados.preco,
          preco_atacado: dados.preco_atacado ?? null,
          fotos: dados.fotos || [],
          fornecedor_id: dados.fornecedor_id || null,
          categoria_id: dados.categoria_id || null,
          // Colunas fiscais só quando o formulário mostrou o bloco (useFiscalVisivel).
          ...(dados.fiscal ?? {}),
          // Estoque mínimo só quando a coluna existe e o valor mudou (o formulário decide).
          ...(dados.estoque_minimo !== undefined ? { estoque_minimo: dados.estoque_minimo } : {}),
          ...(dados.qualidade !== undefined ? { qualidade: dados.qualidade } : {}),
        } as any).eq('id', id).eq('user_id', userId);

        if (error) throw error;
        toast.success('Produto atualizado com sucesso!');
      } else {
        const { error } = await supabase.from('pecas').update({
          nome: dados.nome,
          quantidade: dados.quantidade,
          custo: dados.custo,
          preco: dados.preco,
          preco_atacado: dados.preco_atacado ?? null,
          codigo_barras: dados.codigo_barras || null,
          fotos: dados.fotos || [],
          fornecedor_id: dados.fornecedor_id || null,
          categoria_id: dados.categoria_id || null,
          // Colunas fiscais só quando o formulário mostrou o bloco (useFiscalVisivel).
          ...(dados.fiscal ?? {}),
          // Estoque mínimo só quando a coluna existe e o valor mudou (o formulário decide).
          ...(dados.estoque_minimo !== undefined ? { estoque_minimo: dados.estoque_minimo } : {}),
          ...(dados.qualidade !== undefined ? { qualidade: dados.qualidade } : {}),
        } as any).eq('id', id).eq('user_id', userId);

        if (error) throw error;
        toast.success('Peça atualizada com sucesso!');
      }

      await carregarTodos();
      return true;
    } catch (error: any) {
      toast.error('Erro ao atualizar', {
        description: error.message
      });
      return false;
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro, lojaUserId, podeSincronizarProdutos, isFuncionario]);

  const excluir = useCallback(async (id: string, tipo: 'produto' | 'peca') => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = resolvedUserId ?? user.id;

      // Verificar se o item tem vendas ou serviços associados antes de excluir.
      // Venda excluída (deleted_at) não conta: some de todas as telas e não
      // volta. Venda cancelada (cancelada = true) continua contando.
      if (tipo === 'produto') {
        const { data: vendasAssociadas, error: erroVendas } = await supabase
          .from('vendas')
          .select('id')
          .eq('produto_id', id)
          .is('deleted_at', null)
          .limit(1);

        if (erroVendas) throw erroVendas;

        if (vendasAssociadas && vendasAssociadas.length > 0) {
          toast.error('Não é possível excluir este produto', {
            description: 'Este produto possui vendas registradas. Remova as vendas primeiro ou mantenha o produto no sistema.'
          });
          return false;
        }

        const { data: servicosProduto } = await supabase.from('servicos').select('id').eq('produto_estoque_id', id).limit(1);
        if (servicosProduto && servicosProduto.length > 0) {
          toast.error('Não é possível excluir este produto', {
            description: 'Este produto está vinculado a um serviço cadastrado. Remova o vínculo em Serviços primeiro.'
          });
          return false;
        }
      }

      if (tipo === 'peca') {
        const [{ data: vendasPeca }, { data: servicosPeca }, { data: servicosEstoque }] = await Promise.all([
          supabase.from('vendas').select('id').eq('peca_id', id).is('deleted_at', null).limit(1),
          supabase.from('servicos').select('id').eq('peca_id', id).limit(1),
          supabase.from('servicos').select('id').eq('peca_estoque_id', id).limit(1),
        ]);

        if ([vendasPeca, servicosPeca, servicosEstoque].some((v) => v && v.length > 0)) {
          toast.error('Não é possível excluir esta peça', {
            description: 'Esta peça possui vendas ou serviços vinculados. Remova os vínculos primeiro ou mantenha a peça no sistema.'
          });
          return false;
        }
      }

      const tabela = tipo === 'produto' ? 'produtos' : 'pecas';
      const { error } = await supabase
        .from(tabela)
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', id)
        .eq('user_id', userId);

      if (error) {
        // Tratar erro de FK de forma amigável caso a verificação acima não pegue
        if (error.message.includes('foreign key constraint')) {
          toast.error('Não é possível excluir', {
            description: 'Este item está vinculado a outros registros no sistema.'
          });
          return false;
        }
        throw error;
      }
      
      toast.success(`${tipo === 'produto' ? 'Produto' : 'Peça'} excluído com sucesso!`);
      await carregarTodos();
      return true;
    } catch (error: any) {
      toast.error('Erro ao excluir', {
        description: error.message
      });
      return false;
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro, lojaUserId, podeSincronizarProdutos, isFuncionario]);

  const excluirEmMassa = useCallback(async (itens: { id: string; tipo: 'produto' | 'peca' }[]) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = resolvedUserId ?? user.id;
      const CHUNK_SIZE = 80;

      const chunkArray = <T,>(arr: T[], size: number) => {
        const chunks: T[][] = [];
        for (let i = 0; i < arr.length; i += size) {
          chunks.push(arr.slice(i, i + size));
        }
        return chunks;
      };

      const itensValidos = itens.filter(
        (item): item is { id: string; tipo: 'produto' | 'peca' } =>
          Boolean(item?.id) && (item.tipo === 'produto' || item.tipo === 'peca')
      );

      if (itensValidos.length === 0) {
        return { excluidos: 0, erros: 0 };
      }

      const produtoIds = [...new Set(itensValidos.filter(i => i.tipo === 'produto').map(i => i.id))];
      const pecaIds = [...new Set(itensValidos.filter(i => i.tipo === 'peca').map(i => i.id))];

      let erros = 0;
      let excluidos = 0;

      // Verificar vendas associadas aos produtos em lotes (evita Bad Request por query muito longa)
      if (produtoIds.length > 0) {
        const idsComVendas = new Set<string>();

        for (const idsChunk of chunkArray(produtoIds, CHUNK_SIZE)) {
          const { data: vendasAssociadas, error } = await supabase
            .from('vendas')
            .select('produto_id')
            .eq('user_id', userId)
            .in('produto_id', idsChunk)
            .is('deleted_at', null);

          if (error) throw error;
          (vendasAssociadas || []).forEach(v => {
            if (v.produto_id) idsComVendas.add(v.produto_id);
          });

          // Produto usado por um serviço do cadastro também fica.
          const { data: servicosProdutos } = await supabase
            .from('servicos')
            .select('produto_estoque_id')
            .eq('user_id', userId)
            .in('produto_estoque_id', idsChunk);
          (servicosProdutos || []).forEach((s) => {
            if (s.produto_estoque_id) idsComVendas.add(s.produto_estoque_id);
          });
        }

        const produtosSemVendas = produtoIds.filter(id => !idsComVendas.has(id));
        erros += produtoIds.length - produtosSemVendas.length;

        for (const idsChunk of chunkArray(produtosSemVendas, CHUNK_SIZE)) {
          const { error } = await supabase
            .from('produtos')
            .update({ deleted_at: new Date().toISOString() })
            .in('id', idsChunk)
            .eq('user_id', userId);

          if (error) throw error;
          excluidos += idsChunk.length;
        }
      }

      // Verificar vínculos das peças em lotes (vendas + serviços)
      if (pecaIds.length > 0) {
        const pecaIdsComVinculos = new Set<string>();

        for (const idsChunk of chunkArray(pecaIds, CHUNK_SIZE)) {
          const [{ data: vendasPecas, error: vendasError }, { data: servicosPecas, error: servicosError }, { data: servicosEstoque }] = await Promise.all([
            supabase
              .from('vendas')
              .select('peca_id')
              .eq('user_id', userId)
              .in('peca_id', idsChunk)
              .is('deleted_at', null),
            supabase
              .from('servicos')
              .select('peca_id')
              .eq('user_id', userId)
              .in('peca_id', idsChunk),
            supabase
              .from('servicos')
              .select('peca_estoque_id')
              .eq('user_id', userId)
              .in('peca_estoque_id', idsChunk),
          ]);

          if (vendasError) throw vendasError;
          if (servicosError) throw servicosError;

          (vendasPecas || []).forEach(v => {
            if (v.peca_id) pecaIdsComVinculos.add(v.peca_id);
          });
          (servicosPecas || []).forEach((s: any) => {
            if (s.peca_id) pecaIdsComVinculos.add(s.peca_id);
          });
          (servicosEstoque || []).forEach((s) => {
            if (s.peca_estoque_id) pecaIdsComVinculos.add(s.peca_estoque_id);
          });
        }

        const pecasSemVinculos = pecaIds.filter(id => !pecaIdsComVinculos.has(id));
        erros += pecaIds.length - pecasSemVinculos.length;

        for (const idsChunk of chunkArray(pecasSemVinculos, CHUNK_SIZE)) {
          const { error } = await supabase
            .from('pecas')
            .update({ deleted_at: new Date().toISOString() })
            .in('id', idsChunk)
            .eq('user_id', userId);

          if (error) {
            if (error.message.includes('foreign key') || error.message.includes('violates')) {
              erros += idsChunk.length;
              continue;
            }
            throw error;
          }

          excluidos += idsChunk.length;
        }
      }

      if (excluidos > 0) {
        toast.success(`${excluidos} ${excluidos === 1 ? 'item excluído' : 'itens excluídos'} com sucesso!`);
      }
      if (erros > 0) {
        toast.error(`${erros} ${erros === 1 ? 'item não pôde' : 'itens não puderam'} ser excluído(s)`, {
          description: 'Alguns itens possuem vendas ou registros vinculados.'
        });
      }

      await carregarTodos();
      return { excluidos, erros };
    } catch (error: any) {
      const description = error?.message === 'Bad Request'
        ? 'Falha de requisição na exclusão em massa. O sistema agora processa em lotes menores; tente novamente.'
        : error?.message;

      toast.error('Erro ao excluir em massa', { description });
      return { excluidos: 0, erros: itens.length };
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro, lojaUserId, podeSincronizarProdutos, isFuncionario]);

  const categorizarEmMassa = useCallback(async (itensParaCategorizar: { id: string; tipo: 'produto' | 'peca' }[], categoriaId: string | null) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = resolvedUserId ?? user.id;

      const produtoIds = itensParaCategorizar.filter(i => i.tipo === 'produto').map(i => i.id);
      const pecaIds = itensParaCategorizar.filter(i => i.tipo === 'peca').map(i => i.id);

      const promises: Promise<any>[] = [];

      if (produtoIds.length > 0) {
        promises.push((
          supabase
            .from('produtos')
            .update({ categoria_id: categoriaId } as any)
            .in('id', produtoIds)
            .eq('user_id', userId)
        ) as any);
      }

      if (pecaIds.length > 0) {
        promises.push((
          supabase
            .from('pecas')
            .update({ categoria_id: categoriaId } as any)
            .in('id', pecaIds)
            .eq('user_id', userId)
        ) as any);
      }

      const results = await Promise.all(promises);
      for (const result of results) {
        if (result.error) throw result.error;
      }

      const total = produtoIds.length + pecaIds.length;
      toast.success(`Categoria ${categoriaId ? 'aplicada' : 'removida'} de ${total} ${total === 1 ? 'item' : 'itens'}!`);
      await carregarTodos();
      return true;
    } catch (error: any) {
      toast.error('Erro ao categorizar itens', { description: error.message });
      return false;
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro, lojaUserId, podeSincronizarProdutos, isFuncionario]);

  const importarEmLote = useCallback(async (itens: FormularioProduto[]) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = resolvedUserId ?? user.id;

      const produtos = itens.filter(i => i.tipo === 'produto');
      const pecas = itens.filter(i => i.tipo === 'peca');
      
      let produtosInseridos = 0;
      let pecasInseridas = 0;

      if (produtos.length > 0) {
        const { error } = await supabase.from('produtos').insert(
          produtos.map(p => ({
            nome: p.nome,
            sku: p.codigo || null,
            codigo_barras: p.codigo_barras || null,
            quantidade: p.quantidade,
            custo: p.custo,
            preco: p.preco,
            preco_atacado: p.preco_atacado ?? null,
            user_id: userId,
            empresa_id: empresaFiltro ?? null,
            fotos: p.fotos || [],
            categoria_id: p.categoria_id || null,
          }))
        );
        if (error) throw error;
        produtosInseridos = produtos.length;
      }

      if (pecas.length > 0) {
        const { error } = await supabase.from('pecas').insert(
          pecas.map(p => ({
            nome: p.nome,
            quantidade: p.quantidade,
            custo: p.custo,
            preco: p.preco,
            preco_atacado: p.preco_atacado ?? null,
            user_id: userId,
            empresa_id: empresaFiltro ?? null,
            codigo_barras: p.codigo_barras || null,
            fotos: p.fotos || [],
            categoria_id: p.categoria_id || null,
          }))
        );
        if (error) throw error;
        pecasInseridas = pecas.length;
      }

      toast.success('Importação concluída!', {
        description: `${produtosInseridos} produto(s) e ${pecasInseridas} peça(s) importados.`
      });
      
      await carregarTodos();
      return { produtosInseridos, pecasInseridas, erros: 0 };
    } catch (error: any) {
      const mensagem = error?.message || 'Erro desconhecido ao importar';
      toast.error('Erro na importação', { description: mensagem });
      return { produtosInseridos: 0, pecasInseridas: 0, erros: itens.length, mensagemErro: mensagem };
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro, lojaUserId, podeSincronizarProdutos, isFuncionario]);

  // Cria N variações de um produto base de uma vez (ex: "Capa Space" para iPhone 11/12/13).
  // Cada variação é um produto comum, independente; a primeira da lista é a "raiz" do
  // grupo (produto_pai_id = null) e as demais apontam para ela — sem registro pai fictício.
  const criarProdutoComVariacoes = useCallback(async (nomeBase: string, variacoes: VariacaoInput[], categoriaId?: string, fornecedorId?: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = resolvedUserId ?? user.id;

      if (variacoes.length === 0) {
        toast.error('Informe ao menos uma variação');
        return false;
      }

      const raizId = crypto.randomUUID();

      const linhas = variacoes.map((v, index) => ({
        id: index === 0 ? raizId : crypto.randomUUID(),
        produto_pai_id: index === 0 ? null : raizId,
        nome: `${nomeBase} - ${v.label}`,
        variacao_label: v.label,
        sku: v.sku || null,
        codigo_barras: v.codigo_barras || null,
        quantidade: v.quantidade,
        custo: v.custo,
        preco: v.preco,
        preco_atacado: v.preco_atacado ?? null,
        categoria_id: categoriaId || null,
        fornecedor_id: fornecedorId || null,
        user_id: userId,
        empresa_id: empresaFiltro ?? null,
        fotos: [],
      }));

      const { error } = await supabase.from('produtos').insert(linhas);
      if (error) throw error;

      toast.success(`${variacoes.length} variações cadastradas!`, {
        description: `Produto "${nomeBase}" criado com ${variacoes.length} variação(ões).`
      });

      await carregarTodos();
      return true;
    } catch (error: any) {
      toast.error('Erro ao cadastrar variações', { description: error.message });
      return false;
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro]);

  const criarPecaComVariacoes = useCallback(async (nomeBase: string, variacoes: VariacaoInput[], categoriaId?: string, fornecedorId?: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = resolvedUserId ?? user.id;

      if (variacoes.length === 0) {
        toast.error('Informe ao menos uma variação');
        return false;
      }

      const raizId = crypto.randomUUID();

      const linhas = variacoes.map((v, index) => ({
        id: index === 0 ? raizId : crypto.randomUUID(),
        peca_pai_id: index === 0 ? null : raizId,
        nome: `${nomeBase} - ${v.label}`,
        variacao_label: v.label,
        codigo_barras: v.codigo_barras || null,
        quantidade: v.quantidade,
        custo: v.custo,
        preco: v.preco,
        preco_atacado: v.preco_atacado ?? null,
        categoria_id: categoriaId || null,
        fornecedor_id: fornecedorId || null,
        user_id: userId,
        empresa_id: empresaFiltro ?? null,
        fotos: [],
      }));

      const { error } = await supabase.from('pecas').insert(linhas as any);
      if (error) throw error;

      toast.success(`${variacoes.length} variações cadastradas!`, {
        description: `Peça "${nomeBase}" criada com ${variacoes.length} variação(ões).`
      });

      await carregarTodos();
      return true;
    } catch (error: any) {
      toast.error('Erro ao cadastrar variações de peça', { description: error.message });
      return false;
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro]);

  // Wrapper fino: resolve userId/empresaId e traduz o resultado estruturado
  // de executarConversaoTipo (src/lib/produtos/conversaoTipo.ts) em
  // toast+carregarTodos. A lógica de negócio (pré-flight, cópia de campos,
  // decisão sobre raiz de grupo) vive só lá — testável direto por
  // scripts/testar-conversao-produtos-pecas/, sem duplicação.
  const alterarTipoEmMassa = useCallback(async (itensParaAlterar: { id: string; tipo: 'produto' | 'peca' }[], novoTipo: 'produto' | 'peca') => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");
      const userId = resolvedUserId ?? user.id;

      const resultado = await executarConversaoTipo(supabase, itensParaAlterar, novoTipo, userId, empresaFiltro ?? null);

      if (resultado.jaEstavamCertos) {
        toast.info('Todos os itens selecionados já são do tipo desejado.');
        return true;
      }

      if (resultado.erro) throw new Error(resultado.erro);

      if (!resultado.ok) {
        const [primeiroMotivo] = resultado.bloqueios.values();
        toast.error(
          resultado.totalSolicitado === 1 ? 'Não foi possível converter este item' : `Nenhum dos ${resultado.totalSolicitado} itens pôde ser convertido`,
          { description: resultado.totalSolicitado === 1 ? primeiroMotivo : 'Todos têm vínculos que impedem a conversão (vendas, serviços, trocas de garantia ou variações).' }
        );
        return false;
      }

      toast.success(`${resultado.convertidos.length} ${resultado.convertidos.length === 1 ? 'item alterado' : 'itens alterados'} para ${novoTipo === 'produto' ? 'Produto' : 'Peça'}!`);

      if (resultado.idsQueEramVariacao.length > 0) {
        toast.info(
          resultado.idsQueEramVariacao.length === 1
            ? 'O item convertido deixou de fazer parte do grupo de variações original.'
            : `${resultado.idsQueEramVariacao.length} itens convertidos deixaram de fazer parte do grupo de variações original.`,
          { description: 'Grupos de variação só existem dentro do mesmo tipo (produto ou peça).' }
        );
      }

      const avisosDosConvertidos = [...new Set(resultado.convertidos.filter((id) => resultado.avisos.has(id)).map((id) => resultado.avisos.get(id)!))];
      if (avisosDosConvertidos.length > 0) {
        toast.info(avisosDosConvertidos.length === 1 ? 'Atenção' : `Atenção (${avisosDosConvertidos.length} itens)`, {
          description: avisosDosConvertidos.join(' '),
        });
      }

      if (resultado.bloqueios.size > 0) {
        const motivos = [...new Set(resultado.bloqueios.values())];
        toast.error(
          `${resultado.bloqueios.size} ${resultado.bloqueios.size === 1 ? 'item não pôde' : 'itens não puderam'} ser convertido(s)`,
          { description: motivos.join(' ') }
        );
      }

      await carregarTodos();
      return true;
    } catch (error: any) {
      toast.error('Erro ao alterar tipo', { description: error.message });
      return false;
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro, lojaUserId, podeSincronizarProdutos, isFuncionario]);

  // Renomeia só o rótulo da variação (ex: "iPhone 11" → "iPhone 11 Pro Max"),
  // sem mexer em mais nada do item. Usado na seção "Variações deste item" do
  // dialog de edição — variacao_label era write-once (só na criação em lote)
  // até esta função existir.
  const renomearVariacao = useCallback(async (id: string, tipo: 'produto' | 'peca', novoLabel: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");
      const userId = resolvedUserId ?? user.id;

      const resultado = await renomearVariacaoCore(supabase, id, tipo, novoLabel, userId);
      if (!resultado.ok) throw new Error(resultado.erro);

      toast.success('Nome da variação atualizado!');
      await carregarTodos();
      return true;
    } catch (error: any) {
      toast.error('Erro ao renomear variação', { description: error.message });
      return false;
    }
  }, [carregarTodos, resolvedUserId]);

  // Adiciona UMA variação nova a um grupo JÁ EXISTENTE (diferente de
  // criarProdutoComVariacoes/criarPecaComVariacoes, que sempre criam um grupo
  // novo com raiz nova) — aponta produto_pai_id/peca_pai_id pro id da raiz
  // do grupo já existente.
  const adicionarVariacaoAoGrupo = useCallback(async (
    grupoRootId: string,
    tipo: 'produto' | 'peca',
    dados: {
      nome: string;
      label: string;
      quantidade: number;
      custo: number;
      preco: number;
      preco_atacado: number | null;
      codigo_barras?: string;
      categoria_id?: string | null;
      fornecedor_id?: string | null;
    },
  ) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");
      const userId = resolvedUserId ?? user.id;

      const resultado = await adicionarVariacaoAoGrupoCore(supabase, grupoRootId, tipo, dados, userId, empresaFiltro ?? null);
      if (!resultado.ok) throw new Error(resultado.erro);

      toast.success('Variação adicionada ao grupo!');
      await carregarTodos();
      return true;
    } catch (error: any) {
      toast.error('Erro ao adicionar variação', { description: error.message });
      return false;
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro]);

  // Desvincula um item do grupo de variações (vira item avulso) — NÃO
  // exclui. Exclusão de verdade já tem fluxo próprio (com checagem de FK) na
  // lista principal; duplicar isso aqui só aumentaria a chance de excluir por
  // engano um item com vínculos (vendas, serviços) sem a checagem completa.
  const removerDoGrupo = useCallback(async (id: string, tipo: 'produto' | 'peca') => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");
      const userId = resolvedUserId ?? user.id;

      const resultado = await removerDoGrupoCore(supabase, id, tipo, userId);
      if (!resultado.ok) throw new Error(resultado.erro);

      toast.success('Item desvinculado do grupo de variações.');
      await carregarTodos();
      return true;
    } catch (error: any) {
      toast.error('Erro ao remover do grupo', { description: error.message });
      return false;
    }
  }, [carregarTodos, resolvedUserId]);

  const alterarPrecoEmMassa = useCallback(async (
    itens: { id: string; tipo: 'produto' | 'peca' }[],
    novoPreco: number,
    novoPrecoAtacado: number | null
  ) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = resolvedUserId ?? user.id;

      const produtoIds = itens.filter(i => i.tipo === 'produto').map(i => i.id);
      const pecaIds = itens.filter(i => i.tipo === 'peca').map(i => i.id);

      const atualizacao: Record<string, any> = { preco: novoPreco };
      if (novoPrecoAtacado !== null) atualizacao.preco_atacado = novoPrecoAtacado;

      const promises: Promise<any>[] = [];

      if (produtoIds.length > 0) {
        const lucro = novoPreco; // será recalculado por custo no Supabase; aqui só enviamos o preco
        promises.push(
          supabase
            .from('produtos')
            .update(atualizacao as any)
            .in('id', produtoIds)
            .eq('user_id', userId)
        );
      }

      if (pecaIds.length > 0) {
        promises.push(
          supabase
            .from('pecas')
            .update(atualizacao as any)
            .in('id', pecaIds)
            .eq('user_id', userId)
        );
      }

      const results = await Promise.all(promises);
      for (const result of results) {
        if (result.error) throw result.error;
      }

      const total = produtoIds.length + pecaIds.length;
      toast.success(`Preço atualizado em ${total} ${total === 1 ? 'item' : 'itens'}!`);
      await carregarTodos();
      return true;
    } catch (error: any) {
      toast.error('Erro ao alterar preço', { description: error.message });
      return false;
    }
  }, [carregarTodos, resolvedUserId, empresaFiltro, lojaUserId, podeSincronizarProdutos, isFuncionario]);

  // Adiciona UMA foto (já enviada ao Storage previamente — recebe só a URL)
  // ao array `fotos` de cada item selecionado, preservando as fotos que já
  // existiam. Itens que já estão no limite de 5 fotos são pulados (não é
  // erro — reportado à parte pro chamador decidir como avisar o usuário).
  const adicionarFotoEmMassa = useCallback(async (
    itens: { id: string; tipo: 'produto' | 'peca' }[],
    urlFoto: string
  ) => {
    const MAX_FOTOS = 5;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = resolvedUserId ?? user.id;

      const pulados: { id: string; nome: string }[] = [];
      const atualizacoes: { id: string; tipo: 'produto' | 'peca'; novasFotos: string[] }[] = [];

      for (const { id, tipo } of itens) {
        const item = items.find(i => i.id === id && i.tipo === tipo);
        const fotosAtuais = item?.fotos ?? [];
        if (fotosAtuais.length >= MAX_FOTOS) {
          pulados.push({ id, nome: item?.nome ?? id });
          continue;
        }
        atualizacoes.push({ id, tipo, novasFotos: [...fotosAtuais, urlFoto] });
      }

      const resultados = await Promise.all(
        atualizacoes.map(({ id, tipo, novasFotos }) => {
          const tabela = tipo === 'produto' ? 'produtos' : 'pecas';
          return supabase
            .from(tabela)
            .update({ fotos: novasFotos } as any)
            .eq('id', id)
            .eq('user_id', userId);
        })
      );

      const comErro = resultados.filter(r => r.error);
      const atualizados = atualizacoes.length - comErro.length;

      if (atualizados > 0) {
        toast.success(`${atualizados} ${atualizados === 1 ? 'item atualizado' : 'itens atualizados'} com a nova imagem!`);
      }
      if (comErro.length > 0) {
        toast.error(`Erro ao adicionar imagem em ${comErro.length} ${comErro.length === 1 ? 'item' : 'itens'}`, {
          description: comErro[0].error?.message,
        });
      }
      if (pulados.length > 0) {
        toast.warning(
          `${pulados.length} ${pulados.length === 1 ? 'item foi pulado' : 'itens foram pulados'} por já estar${pulados.length === 1 ? '' : 'em'} no limite de ${MAX_FOTOS} fotos`,
          { description: pulados.map(p => p.nome).join(', ') }
        );
      }

      await carregarTodos();
      return { atualizados, pulados: pulados.length };
    } catch (error: any) {
      toast.error('Erro ao adicionar imagem em massa', { description: error.message });
      return { atualizados: 0, pulados: 0 };
    }
  }, [carregarTodos, items, resolvedUserId, empresaFiltro, lojaUserId, podeSincronizarProdutos, isFuncionario]);

  // Entrada de estoque atômica via RPC (soma quantidade, custo médio opcional,
  // conta a pagar opcional e histórico em entradas_estoque). Sem `compra`, só soma
  // a quantidade — mas também fica registrada no histórico.
  const reporEstoque = useCallback(async (
    id: string,
    tipo: 'produto' | 'peca',
    quantidadeAdicional: number,
    compra: DadosCompraEntrada = {},
  ) => {
    const montagem = montarEntradaEstoque({ tipo, itemId: id, quantidade: quantidadeAdicional, ...compra });
    if (!montagem.ok) {
      toast.error('Erro ao repor estoque', { description: montagem.erro });
      return false;
    }
    const params = montagem.params!;
    const itemAntes = items.find((i) => i.id === id && i.tipo === tipo);

    try {
      const { data, error } = await supabase.rpc('registrar_entrada_estoque', {
        p_item_tipo: params.p_item_tipo,
        p_item_id: params.p_item_id,
        p_quantidade: params.p_quantidade,
        p_custo_unitario: params.p_custo_unitario ?? undefined,
        p_fornecedor_id: params.p_fornecedor_id ?? undefined,
        p_gerar_conta: params.p_gerar_conta,
        p_pago: params.p_pago,
        p_forma_pagamento: params.p_forma_pagamento ?? undefined,
        p_observacao: params.p_observacao ?? undefined,
        p_atualizar_custo_medio: params.p_atualizar_custo_medio,
      });
      if (error) {
        toast.error('Erro ao repor estoque', { description: traduzirErroEntradaEstoque(error) });
        return false;
      }

      const resultado = Array.isArray(data) ? data[0] : data;
      const valorConta = params.p_gerar_conta && params.p_custo_unitario !== null
        ? Math.round(params.p_custo_unitario * 100) * params.p_quantidade / 100
        : null;
      toast.success(mensagemSucessoEntrada({
        quantidade: params.p_quantidade,
        quantidadeFinal: Number(resultado?.quantidade_final ?? (itemAntes?.quantidade ?? 0) + params.p_quantidade),
        atualizouCusto: params.p_atualizar_custo_medio,
        custoAnterior: itemAntes?.custo,
        custoFinal: resultado?.custo_final,
        contaGerada: !!resultado?.conta_id,
        valorConta,
        pago: params.p_pago,
      }));

      await carregarTodos();
      // Dashboard escuta este evento para recarregar contas a pagar.
      if (resultado?.conta_id) window.dispatchEvent(new CustomEvent('conta-atualizada'));
      return true;
    } catch (error: any) {
      toast.error('Erro ao repor estoque', { description: traduzirErroEntradaEstoque(error) });
      return false;
    }
  }, [carregarTodos, items]);

  // Realtime: recarrega quando outro usuário (ex: funcionário) inserir/atualizar/excluir
  useEffect(() => {
    if (identidadeCarregando) return;
    if (!resolvedUserId) return;

    const channel = supabase
      .channel(`produtos_pecas_changes_${resolvedUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'produtos', filter: `user_id=eq.${resolvedUserId}` }, () => { carregarTodos(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pecas',    filter: `user_id=eq.${resolvedUserId}` }, () => { carregarTodos(); })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [resolvedUserId, identidadeCarregando, carregarTodos]);

  return {
    items,
    loading,
    erroCarregamento,
    carregarTodos,
    buscarCandidatosDuplicados,
    buscarItemDaLoja,
    criar,
    atualizar,
    excluir,
    excluirEmMassa,
    categorizarEmMassa,
    alterarTipoEmMassa,
    alterarPrecoEmMassa,
    adicionarFotoEmMassa,
    importarEmLote,
    criarProdutoComVariacoes,
    criarPecaComVariacoes,
    reporEstoque,
    renomearVariacao,
    adicionarVariacaoAoGrupo,
    removerDoGrupo,
  };
};
