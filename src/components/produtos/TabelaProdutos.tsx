import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CategoriaProduto } from '@/types/categoria-produto';
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Pencil, Trash2, Package, Wrench, ImageOff, ImagePlus, Truck, Calendar, Lock, Tag, Tags, X, PackagePlus, ArrowRightLeft, DollarSign, Eye, EyeOff, History, ChevronLeft, ChevronRight } from 'lucide-react';
import { ItemEstoque } from '@/types/produto';
import { formatCurrency, formatDate } from '@/lib/formatters';
import { LIMITE_PADRAO_LISTA_PRODUTOS, situacaoEstoque } from '@/lib/estoque/situacaoEstoque';
import { limiteDoItem } from '@/lib/estoque/estoqueMinimoItem';
import { ValorMonetario } from '@/components/ui/valor-monetario';
import { useIsMobile } from '@/hooks/use-mobile';
import { useFuncionarioPermissoes } from '@/hooks/useFuncionarioPermissoes';
import { useConfiguracaoEstoque } from '@/hooks/useConfiguracaoEstoque';
import { DialogAlterarPrecoEmMassa } from './DialogAlterarPrecoEmMassa';
import { DialogAdicionarFotoEmMassa } from './DialogAdicionarFotoEmMassa';
import { DialogGerarEtiquetas } from './DialogGerarEtiquetas';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface TabelaProdutosProps {
  items: ItemEstoque[];
  todosItems?: ItemEstoque[];
  categorias?: CategoriaProduto[];
  onEdit: (item: ItemEstoque) => void;
  onDelete: (id: string, tipo: 'produto' | 'peca') => void;
  onDeleteBulk?: (itens: { id: string; tipo: 'produto' | 'peca' }[]) => Promise<{ excluidos: number; erros: number }>;
  onCategorizarEmMassa?: (itens: { id: string; tipo: 'produto' | 'peca' }[], categoriaId: string | null) => Promise<boolean>;
  onAlterarTipoEmMassa?: (itens: { id: string; tipo: 'produto' | 'peca' }[], novoTipo: 'produto' | 'peca') => Promise<boolean>;
  onAlterarPrecoEmMassa?: (itens: { id: string; tipo: 'produto' | 'peca' }[], novoPreco: number, novoPrecoAtacado: number | null) => Promise<boolean>;
  onAdicionarFotoEmMassa?: (itens: { id: string; tipo: 'produto' | 'peca' }[], urlFoto: string) => Promise<{ atualizados: number; pulados: number }>;
  onReporEstoque?: (item: ItemEstoque) => void;
  /** Abre o histórico de vendas do item. Sem a prop, o botão não aparece. */
  onVerVendas?: (item: ItemEstoque) => void;
  onAtualizado?: () => void;
  colunasVisiveis?: Set<string>;
  /** Nome da loja, opcional na etiqueta de produto. */
  nomeLoja?: string;
  /** Abre as Configurações de Produtos na aba de padrões de etiqueta. */
  onGerenciarPadroesEtiqueta?: () => void;
}

// Componente para exibir thumbnail da foto
const FotoProduto = ({ fotos, tamanho = 'sm' }: { fotos?: string[]; tamanho?: 'sm' | 'lg' }) => {
  const tamanhoClasses = tamanho === 'sm' 
    ? 'w-10 h-10' 
    : 'w-full h-28';
  
  if (!fotos || fotos.length === 0) {
    return (
      <div className={`${tamanhoClasses} rounded bg-muted flex items-center justify-center`}>
        <ImageOff className={tamanho === 'sm' ? 'w-4 h-4' : 'w-8 h-8'} />
      </div>
    );
  }
  
  return (
    <img 
      src={fotos[0]} 
      alt="Produto" 
      className={`${tamanhoClasses} rounded object-cover`}
    />
  );
};

export const TabelaProdutos = ({ items, todosItems, categorias, onEdit, onDelete, onDeleteBulk, onCategorizarEmMassa, onAlterarTipoEmMassa, onAlterarPrecoEmMassa, onAdicionarFotoEmMassa, onReporEstoque, onVerVendas, onAtualizado, colunasVisiveis, nomeLoja, onGerenciarPadroesEtiqueta }: TabelaProdutosProps) => {
  const { t } = useTranslation('comum');
  const [itemParaExcluir, setItemParaExcluir] = useState<ItemEstoque | null>(null);
  const [atualizandoCatalogo, setAtualizandoCatalogo] = useState<Set<string>>(new Set());
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [confirmarExclusaoMassa, setConfirmarExclusaoMassa] = useState(false);
  const [excluindoMassa, setExcluindoMassa] = useState(false);
  const [categorizando, setCategorizando] = useState(false);
  const [mostrarSeletorCategoria, setMostrarSeletorCategoria] = useState(false);
  const [alterandoTipo, setAlterandoTipo] = useState(false);
  const [dialogPrecoAberto, setDialogPrecoAberto] = useState(false);
  const [dialogFotoAberto, setDialogFotoAberto] = useState(false);
  const [dialogEtiquetasAberto, setDialogEtiquetasAberto] = useState(false);
  const isMobile = useIsMobile();
  const { podeVerCustos, podeVerLucros } = useFuncionarioPermissoes();
  // Limite da loja (null = padrão da lista: baixo de 1 a 4). O mínimo do item vence o da loja.
  const { limiteBaixo } = useConfiguracaoEstoque();
  // Paginação — só afeta o layout desktop (a lista mobile continua renderizando tudo).
  const [pagina, setPagina] = useState(1);
  const [itensPorPagina, setItensPorPagina] = useState(20);
  useEffect(() => { setPagina(1); }, [items, itensPorPagina]);
  const tabelaWrapperRef = useRef<HTMLDivElement>(null);
  const tabelaRef = useRef<HTMLTableElement>(null);
  const [tabelaVisivel, setTabelaVisivel] = useState(false);
  const [dimensoes, setDimensoes] = useState({ larguraVisivel: 0, larguraTotal: 0, alturaVisivel: 0, alturaTotal: 0 });
  const [posicaoFlutuante, setPosicaoFlutuante] = useState({ left: 0, right: 0, top: 0, bottom: 0 });
  const [navMobileVisivel, setNavMobileVisivel] = useState(false);
  const [scrollTabela, setScrollTabela] = useState({ left: 0, top: 0 });
  const arrastoRef = useRef<{ eixo: 'x' | 'y'; inicioMouse: number; inicioScroll: number } | null>(null);

  useEffect(() => {
    const mql = window.matchMedia('(max-width: 1023px)');
    const onChange = () => setNavMobileVisivel(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const wrapper = tabelaWrapperRef.current;
    if (!wrapper) return;

    const medir = () => {
      const rect = wrapper.getBoundingClientRect();
      setDimensoes({
        larguraVisivel: wrapper.clientWidth,
        larguraTotal: wrapper.scrollWidth,
        alturaVisivel: wrapper.clientHeight,
        alturaTotal: wrapper.scrollHeight,
      });
      setPosicaoFlutuante({
        left: rect.left,
        right: window.innerWidth - rect.right,
        top: rect.top,
        bottom: window.innerHeight - rect.bottom,
      });
    };

    const observer = new IntersectionObserver(
      ([entry]) => setTabelaVisivel(entry.isIntersecting),
      { threshold: 0 }
    );
    observer.observe(wrapper);

    medir();
    const frameId = requestAnimationFrame(medir);
    const timeoutId = setTimeout(medir, 300);

    if ('fonts' in document) {
      (document as Document & { fonts: { ready: Promise<unknown> } }).fonts.ready.then(medir);
    }

    const imagens = Array.from(wrapper.querySelectorAll('img'));
    imagens.forEach((img) => {
      if (!img.complete) img.addEventListener('load', medir);
    });

    const resizeObserver = new ResizeObserver(medir);
    resizeObserver.observe(wrapper);
    if (tabelaRef.current) resizeObserver.observe(tabelaRef.current);

    window.addEventListener('resize', medir);
    window.addEventListener('scroll', medir, { passive: true });
    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(timeoutId);
      imagens.forEach((img) => img.removeEventListener('load', medir));
      observer.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('resize', medir);
      window.removeEventListener('scroll', medir);
    };
  }, [items.length]);

  const sincronizarDaTabela = () => {
    const wrapper = tabelaWrapperRef.current;
    if (wrapper) {
      setScrollTabela({ left: wrapper.scrollLeft, top: wrapper.scrollTop });
    }
  };

  const precisaScrollH = dimensoes.larguraTotal > dimensoes.larguraVisivel + 1;
  const precisaScrollV = dimensoes.alturaTotal > dimensoes.alturaVisivel + 1;

  const larguraThumbH = precisaScrollH
    ? Math.max((dimensoes.larguraVisivel / dimensoes.larguraTotal) * dimensoes.larguraVisivel, 30)
    : 0;
  const maxScrollLeft = Math.max(dimensoes.larguraTotal - dimensoes.larguraVisivel, 1);
  const leftThumbH = (scrollTabela.left / maxScrollLeft) * Math.max(dimensoes.larguraVisivel - larguraThumbH, 0);

  const alturaThumbV = precisaScrollV
    ? Math.max((dimensoes.alturaVisivel / dimensoes.alturaTotal) * dimensoes.alturaVisivel, 30)
    : 0;
  const maxScrollTop = Math.max(dimensoes.alturaTotal - dimensoes.alturaVisivel, 1);
  const topThumbV = (scrollTabela.top / maxScrollTop) * Math.max(dimensoes.alturaVisivel - alturaThumbV, 0);

  const iniciarArrasto = (eixo: 'x' | 'y') => (e: React.MouseEvent) => {
    e.preventDefault();
    arrastoRef.current = {
      eixo,
      inicioMouse: eixo === 'x' ? e.clientX : e.clientY,
      inicioScroll: eixo === 'x' ? scrollTabela.left : scrollTabela.top,
    };
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      const arrasto = arrastoRef.current;
      const wrapper = tabelaWrapperRef.current;
      if (!arrasto || !wrapper) return;
      if (arrasto.eixo === 'x') {
        const delta = e.clientX - arrasto.inicioMouse;
        const fator = maxScrollLeft / Math.max(dimensoes.larguraVisivel - larguraThumbH, 1);
        wrapper.scrollLeft = arrasto.inicioScroll + delta * fator;
      } else {
        const delta = e.clientY - arrasto.inicioMouse;
        const fator = maxScrollTop / Math.max(dimensoes.alturaVisivel - alturaThumbV, 1);
        wrapper.scrollTop = arrasto.inicioScroll + delta * fator;
      }
    };
    const handleMouseUp = () => {
      arrastoRef.current = null;
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [maxScrollLeft, maxScrollTop, dimensoes.larguraVisivel, dimensoes.alturaVisivel, larguraThumbH, alturaThumbV]);

  const handleConfirmDelete = () => {
    if (itemParaExcluir) {
      onDelete(itemParaExcluir.id, itemParaExcluir.tipo);
      setItemParaExcluir(null);
    }
  };

  const toggleSelecionado = (id: string) => {
    setSelecionados(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleTodos = () => {
    if (selecionados.size === items.length) {
      setSelecionados(new Set());
    } else {
      setSelecionados(new Set(items.map(i => i.id)));
    }
  };

  const limparSelecao = () => setSelecionados(new Set());

  const toggleExibirNoCatalogo = async (item: ItemEstoque) => {
    const novoValor = !item.exibir_no_catalogo;
    const tabela = item.tipo === 'produto' ? 'produtos' : 'pecas';

    setAtualizandoCatalogo(prev => new Set(prev).add(item.id));
    try {
      const { error } = await supabase
        .from(tabela)
        .update({ exibir_no_catalogo: novoValor })
        .eq('id', item.id);

      if (error) throw error;

      toast.success(novoValor ? 'Item visível no catálogo' : 'Item ocultado do catálogo');
      onAtualizado?.();
    } catch (error: any) {
      toast.error('Erro ao atualizar exibição no catálogo', { description: error.message });
    } finally {
      setAtualizandoCatalogo(prev => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  const handleExcluirEmMassa = async () => {
    if (!onDeleteBulk) return;
    setExcluindoMassa(true);
    const itensParaExcluir = items
      .filter(i => selecionados.has(i.id))
      .map(i => ({ id: i.id, tipo: i.tipo }));
    await onDeleteBulk(itensParaExcluir);
    setSelecionados(new Set());
    setConfirmarExclusaoMassa(false);
    setExcluindoMassa(false);
  };

  const todosChecked = items.length > 0 && selecionados.size === items.length;
  const algunsChecked = selecionados.size > 0 && selecionados.size < items.length;

  if (items.length === 0) {
    return (
      <div className="text-center py-12">
        <Package className="w-16 h-16 mx-auto text-muted-foreground mb-4" />
        <h3 className="text-lg font-semibold mb-2">Nenhum item cadastrado</h3>
        <p className="text-muted-foreground">
          Clique em "Novo Item" para começar a cadastrar produtos ou peças.
        </p>
      </div>
    );
  }

  const handleCategorizarEmMassa = async (categoriaId: string | null) => {
    if (!onCategorizarEmMassa) return;
    setCategorizando(true);
    const itens = items
      .filter(i => selecionados.has(i.id))
      .map(i => ({ id: i.id, tipo: i.tipo }));
    const ok = await onCategorizarEmMassa(itens, categoriaId);
    if (ok) {
      setSelecionados(new Set());
      setMostrarSeletorCategoria(false);
    }
    setCategorizando(false);
  };

  const handleAlterarTipoEmMassa = async (novoTipo: 'produto' | 'peca') => {
    if (!onAlterarTipoEmMassa) return;
    setAlterandoTipo(true);
    const itens = items
      .filter(i => selecionados.has(i.id))
      .map(i => ({ id: i.id, tipo: i.tipo }));
    const ok = await onAlterarTipoEmMassa(itens, novoTipo);
    if (ok) {
      setSelecionados(new Set());
    }
    setAlterandoTipo(false);
  };

  // Barra de ações em massa
  const BarraSelecao = () => {
    if (selecionados.size === 0) return null;
    return (
      <div className="space-y-2 mb-3 animate-in fade-in slide-in-from-top-2 duration-200">
        <div className="flex items-center gap-3 p-3 rounded-lg bg-accent border border-border flex-wrap">
          <span className="text-sm font-medium">
            {selecionados.size} {selecionados.size === 1 ? 'item selecionado' : 'itens selecionados'}
          </span>
          <div className="flex-1" />
          <Button variant="ghost" size="sm" onClick={limparSelecao}>
            <X className="w-4 h-4 mr-1" />
            Limpar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDialogEtiquetasAberto(true)}
          >
            <Tags className="w-4 h-4 mr-1" />
            Gerar Etiquetas ({selecionados.size})
          </Button>
          {onAlterarTipoEmMassa && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleAlterarTipoEmMassa('produto')}
                disabled={alterandoTipo}
              >
                <Package className="w-4 h-4 mr-1" />
                Tornar Produto
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleAlterarTipoEmMassa('peca')}
                disabled={alterandoTipo}
              >
                <Wrench className="w-4 h-4 mr-1" />
                Tornar Peça
              </Button>
            </>
          )}
          {onAlterarPrecoEmMassa && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDialogPrecoAberto(true)}
            >
              <DollarSign className="w-4 h-4 mr-1" />
              Alterar Preço ({selecionados.size})
            </Button>
          )}
          {onAdicionarFotoEmMassa && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDialogFotoAberto(true)}
            >
              <ImagePlus className="w-4 h-4 mr-1" />
              Adicionar Imagem ({selecionados.size})
            </Button>
          )}
          {onCategorizarEmMassa && categorias && categorias.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setMostrarSeletorCategoria(!mostrarSeletorCategoria)}
              disabled={categorizando}
            >
              <Tag className="w-4 h-4 mr-1" />
              Categorizar ({selecionados.size})
            </Button>
          )}
          <Button 
            variant="destructive" 
            size="sm" 
            onClick={() => setConfirmarExclusaoMassa(true)}
          >
            <Trash2 className="w-4 h-4 mr-1" />
            Excluir ({selecionados.size})
          </Button>
        </div>
        {mostrarSeletorCategoria && categorias && (
          <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border border-border">
            <span className="text-sm text-muted-foreground">Selecione a categoria:</span>
            <div className="flex flex-wrap gap-2">
              {categorias.map((cat) => (
                <Button
                  key={cat.id}
                  variant="outline"
                  size="sm"
                  disabled={categorizando}
                  onClick={() => handleCategorizarEmMassa(cat.id)}
                  className="gap-1.5"
                >
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: cat.cor }} />
                  {cat.nome}
                </Button>
              ))}
              <Button
                variant="ghost"
                size="sm"
                disabled={categorizando}
                onClick={() => handleCategorizarEmMassa(null)}
                className="text-muted-foreground"
              >
                Remover categoria
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  };

  // Mobile: Card-based layout
  if (isMobile) {
    return (
      <>
        <BarraSelecao />
        <div className="space-y-3">
          {items.map((item) => {
            const lucro = item.tipo === 'produto' ? item.lucro : item.preco - item.custo;
            const situacao = situacaoEstoque(item.quantidade, limiteDoItem(item.estoque_minimo, limiteBaixo), LIMITE_PADRAO_LISTA_PRODUTOS);
            const semEstoque = situacao === 'sem_estoque';
            const estoqueNegativo = situacao === 'negativo';
            const estoqueBaixo = situacao === 'baixo';
            const isChecked = selecionados.has(item.id);

            return (
              <Card key={item.id} className={`overflow-hidden transition-colors ${isChecked ? 'ring-2 ring-primary' : ''}`}>
                {/* Foto no topo do card */}
                <FotoProduto fotos={item.fotos} tamanho="lg" />
                
                <div className="p-4">
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex items-start gap-2 flex-1">
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={() => toggleSelecionado(item.id)}
                        className="mt-1"
                      />
                      <div>
                        <p className="font-medium flex items-center gap-1.5">
                          {item.nome}
                          {item.tipo === 'produto' && (item as any).produto_pai_id && (
                            <Badge variant="outline" className="text-xs shrink-0">Variação</Badge>
                          )}
                          {item.tipo === 'peca' && (item as any).peca_pai_id && (
                            <Badge variant="outline" className="text-xs shrink-0">Variação</Badge>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground font-mono">
                          {item.tipo === 'produto' ? item.sku || '-' : '-'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={item.tipo === 'produto' ? 'default' : 'secondary'} className="text-xs">
                        {item.tipo === 'produto' ? <Package className="w-3 h-3 mr-1" /> : <Wrench className="w-3 h-3 mr-1" />}
                        {item.tipo === 'produto' ? 'Produto' : 'Peça'}
                      </Badge>
                      {estoqueNegativo && (
                        <Badge variant="destructive" className="text-xs">Negativo</Badge>
                      )}
                      {semEstoque && (
                        <Badge variant="outline" className="text-xs text-orange-500 border-orange-500">Sem estoque</Badge>
                      )}
                      {estoqueBaixo && (
                        <Badge variant="secondary" className="text-xs">Baixo</Badge>
                      )}
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-2 text-sm mb-3">
                    <div>
                      <span className="text-muted-foreground">Qtd:</span>
                      <span className="ml-1 font-medium">{item.quantidade}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Custo:</span>
                      <span className="ml-1">
                        {podeVerCustos ? <ValorMonetario valor={item.custo} /> : <Lock className="inline h-3 w-3 text-muted-foreground" />}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Preço:</span>
                      <span className="ml-1 font-medium"><ValorMonetario valor={item.preco} tipo="preco" /></span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Lucro:</span>
                      <span className={`ml-1 font-semibold ${lucro >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {podeVerLucros ? <ValorMonetario valor={lucro} /> : <Lock className="inline h-3 w-3 text-muted-foreground" />}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-muted-foreground mb-3 flex-wrap">
                    {item.categoria_nome && (
                      <Badge variant="outline" className="text-xs" style={{ borderColor: item.categoria_cor || undefined, color: item.categoria_cor || undefined }}>
                        <Tag className="w-3 h-3 mr-1" />
                        {item.categoria_nome}
                      </Badge>
                    )}
                    {item.fornecedor_nome && (
                      <div className="flex items-center gap-1">
                        <Truck className="w-3 h-3" />
                        <span>{item.fornecedor_nome}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      <span>{formatDate(item.created_at)}</span>
                    </div>
                  </div>
                  
                  <div className="flex items-center justify-end gap-2 pt-3 border-t">
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => toggleExibirNoCatalogo(item)}
                            disabled={atualizandoCatalogo.has(item.id)}
                            className="h-9"
                          >
                            {item.exibir_no_catalogo === false ? (
                              <EyeOff className="w-4 h-4 text-muted-foreground" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Exibir no catálogo</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                    {onVerVendas && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onVerVendas(item)}
                        className="h-9"
                        title={t('historicoVendas.verVendas')}
                        aria-label={t('historicoVendas.verVendas')}
                      >
                        <History className="w-4 h-4" />
                      </Button>
                    )}
                    {onReporEstoque && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onReporEstoque(item)}
                        className="h-9"
                        title="Repor Estoque"
                      >
                        <PackagePlus className="w-4 h-4" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onEdit(item)}
                      className="h-9"
                    >
                      <Pencil className="w-4 h-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setItemParaExcluir(item)}
                      className="h-9"
                    >
                      <Trash2 className="w-4 h-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>

        <AlertDialog open={!!itemParaExcluir} onOpenChange={(open) => !open && setItemParaExcluir(null)}>
          <AlertDialogContent className="mx-4 max-w-[calc(100%-2rem)]">
            <AlertDialogHeader>
              <AlertDialogTitle>Confirmar Exclusão</AlertDialogTitle>
              <AlertDialogDescription>
                Excluir <strong>{itemParaExcluir?.nome}</strong>?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="flex-col sm:flex-row gap-2">
              <AlertDialogCancel className="w-full sm:w-auto">Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={handleConfirmDelete} className="w-full sm:w-auto bg-destructive text-destructive-foreground">
                Excluir
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <AlertDialog open={confirmarExclusaoMassa} onOpenChange={setConfirmarExclusaoMassa}>
          <AlertDialogContent className="mx-4 max-w-[calc(100%-2rem)]">
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir {selecionados.size} {selecionados.size === 1 ? 'item' : 'itens'}?</AlertDialogTitle>
              <AlertDialogDescription>
                Esta ação não pode ser desfeita. Itens com vendas vinculadas não serão excluídos.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="flex-col sm:flex-row gap-2">
              <AlertDialogCancel disabled={excluindoMassa} className="w-full sm:w-auto">Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleExcluirEmMassa}
                disabled={excluindoMassa}
                className="w-full sm:w-auto bg-destructive text-destructive-foreground"
              >
                {excluindoMassa ? 'Excluindo...' : `Excluir ${selecionados.size} ${selecionados.size === 1 ? 'item' : 'itens'}`}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {onAlterarPrecoEmMassa && (
          <DialogAlterarPrecoEmMassa
            open={dialogPrecoAberto}
            onOpenChange={(open) => {
              setDialogPrecoAberto(open);
              if (!open) setSelecionados(new Set());
            }}
            itensSelecionados={items.filter((i) => selecionados.has(i.id))}

            onConfirmar={onAlterarPrecoEmMassa}
          />
        )}

        {onAdicionarFotoEmMassa && (
          <DialogAdicionarFotoEmMassa
            open={dialogFotoAberto}
            onOpenChange={(open) => {
              setDialogFotoAberto(open);
              if (!open) setSelecionados(new Set());
            }}
            itensSelecionados={items.filter((i) => selecionados.has(i.id))}
            onConfirmar={onAdicionarFotoEmMassa}
          />
        )}

        <DialogGerarEtiquetas
          open={dialogEtiquetasAberto}
          onOpenChange={setDialogEtiquetasAberto}
          itensSelecionados={items.filter((i) => selecionados.has(i.id))}
          nomeLoja={nomeLoja}
          onGerenciarPadroes={onGerenciarPadroesEtiqueta}
        />
      </>
    );
  }

  // Desktop: Table layout
  const col = (id: string) => !colunasVisiveis || colunasVisiveis.has(id);

  const totalPaginas = Math.max(1, Math.ceil(items.length / itensPorPagina));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const inicioPagina = (paginaAtual - 1) * itensPorPagina;
  const itemsPagina = items.slice(inicioPagina, inicioPagina + itensPorPagina);
  const janelaPaginas = () => {
    const max = 5;
    const fim = Math.min(totalPaginas, Math.max(paginaAtual + 2, max));
    const ini = Math.max(1, fim - max + 1);
    return Array.from({ length: fim - ini + 1 }, (_, i) => ini + i);
  };

  return (
    <>
      <BarraSelecao />
      <div
        ref={tabelaWrapperRef}
        className="rounded-md border overflow-auto w-full min-w-0 max-w-full"
        onScroll={sincronizarDaTabela}
      >
        <table ref={tabelaRef} className="w-full min-w-max caption-bottom text-sm">
          <TableHeader className="sticky top-0 z-10 bg-background">
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={todosChecked}
                  ref={(el) => {
                    if (el) {
                      (el as any).indeterminate = algunsChecked;
                    }
                  }}
                  onCheckedChange={toggleTodos}
                />
              </TableHead>
              {col('foto') && <TableHead className="w-14">Foto</TableHead>}
              {col('tipo') && <TableHead>Tipo</TableHead>}
              {col('codigo') && <TableHead>Código</TableHead>}
              <TableHead>Nome</TableHead>
              {col('categoria') && <TableHead>Categoria</TableHead>}
              {col('fornecedor') && <TableHead>Fornecedor</TableHead>}
              {col('cadastro') && <TableHead>Cadastro</TableHead>}
              {col('quantidade') && <TableHead className="text-center">Quantidade</TableHead>}
              {col('custo') && <TableHead className="text-right">Custo</TableHead>}
              {col('preco_venda') && <TableHead className="text-right">Preço Venda</TableHead>}
              {col('preco_atacado') && <TableHead className="text-right">Preço Atacado</TableHead>}
              {col('lucro') && <TableHead className="text-right">Lucro</TableHead>}
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {itemsPagina.map((item) => {
              const lucro = item.tipo === 'produto' ? item.lucro : item.preco - item.custo;
              const situacao = situacaoEstoque(item.quantidade, limiteDoItem(item.estoque_minimo, limiteBaixo), LIMITE_PADRAO_LISTA_PRODUTOS);
              const semEstoque = situacao === 'sem_estoque';
              const estoqueNegativo = situacao === 'negativo';
              const estoqueBaixo = situacao === 'baixo';
              const estoqueSaudavel = situacao === 'ok';
              const isChecked = selecionados.has(item.id);

              return (
                <TableRow key={item.id} className={isChecked ? 'bg-accent/50' : ''}>
                  <TableCell>
                    <Checkbox
                      checked={isChecked}
                      onCheckedChange={() => toggleSelecionado(item.id)}
                    />
                  </TableCell>
                  {col('foto') && (
                    <TableCell>
                      <FotoProduto fotos={item.fotos} tamanho="sm" />
                    </TableCell>
                  )}
                  {col('tipo') && (
                    <TableCell>
                      <Badge variant={item.tipo === 'produto' ? 'default' : 'secondary'}>
                        {item.tipo === 'produto' ? (
                          <Package className="w-3 h-3 mr-1" />
                        ) : (
                          <Wrench className="w-3 h-3 mr-1" />
                        )}
                        {item.tipo === 'produto' ? 'Produto' : 'Peça'}
                      </Badge>
                    </TableCell>
                  )}
                  {col('codigo') && (
                    <TableCell className="font-mono text-sm">
                      {item.tipo === 'produto' ? item.sku || '-' : '-'}
                    </TableCell>
                  )}
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-1.5">
                      {item.nome}
                      {item.tipo === 'produto' && (item as any).produto_pai_id && (
                        <Badge variant="outline" className="text-xs shrink-0">Variação</Badge>
                      )}
                      {item.tipo === 'peca' && (item as any).peca_pai_id && (
                        <Badge variant="outline" className="text-xs shrink-0">Variação</Badge>
                      )}
                    </span>
                  </TableCell>
                  {col('categoria') && (
                    <TableCell>
                      {item.categoria_nome ? (
                        <Badge variant="outline" className="text-xs" style={{ borderColor: item.categoria_cor || undefined, color: item.categoria_cor || undefined }}>
                          <Tag className="w-3 h-3 mr-1" />
                          {item.categoria_nome}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                  )}
                  {col('fornecedor') && (
                    <TableCell>
                      {item.fornecedor_nome ? (
                        <span className="flex items-center gap-1 text-sm">
                          <Truck className="w-3 h-3 text-muted-foreground" />
                          {item.fornecedor_nome}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                  )}
                  {col('cadastro') && (
                    <TableCell className="text-sm text-muted-foreground">
                      {formatDate(item.created_at)}
                    </TableCell>
                  )}
                  {col('quantidade') && (
                    <TableCell className="text-center">
                      <div className="flex items-center justify-center gap-2">
                        <span>{item.quantidade}</span>
                        {estoqueNegativo && (
                          <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400">
                            Negativo
                          </span>
                        )}
                        {semEstoque && (
                          <span className="inline-flex items-center rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-600 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-400">
                            Sem estoque
                          </span>
                        )}
                        {estoqueBaixo && (
                          <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-600 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">
                            Baixo
                          </span>
                        )}
                        {estoqueSaudavel && (
                          <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400">
                            Em estoque
                          </span>
                        )}
                      </div>
                    </TableCell>
                  )}
                  {col('custo') && (
                    <TableCell className="text-right">
                      {podeVerCustos
                        ? <ValorMonetario valor={item.custo} />
                        : <span className="flex items-center justify-end gap-1 text-muted-foreground"><Lock className="h-3 w-3" /></span>
                      }
                    </TableCell>
                  )}
                  {col('preco_venda') && (
                    <TableCell className="text-right">
                      <ValorMonetario valor={item.preco} tipo="preco" />
                    </TableCell>
                  )}
                  {col('preco_atacado') && (
                    <TableCell className="text-right">
                      {item.preco_atacado != null
                        ? <ValorMonetario valor={item.preco_atacado} tipo="preco" />
                        : <span className="text-muted-foreground">-</span>
                      }
                    </TableCell>
                  )}
                  {col('lucro') && (
                    <TableCell className="text-right">
                      {podeVerLucros ? (
                        <span className={lucro >= 0 ? 'text-green-600 dark:text-green-400 font-semibold' : 'text-red-600 dark:text-red-400 font-semibold'}>
                          <ValorMonetario valor={lucro} />
                        </span>
                      ) : (
                        <span className="flex items-center justify-end gap-1 text-muted-foreground"><Lock className="h-3 w-3" /></span>
                      )}
                    </TableCell>
                  )}
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-0.5">
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
                              onClick={() => toggleExibirNoCatalogo(item)}
                              disabled={atualizandoCatalogo.has(item.id)}
                            >
                              {item.exibir_no_catalogo === false ? (
                                <EyeOff className="w-4 h-4 text-muted-foreground" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>Exibir no catálogo</TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                      {onVerVendas && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
                          onClick={() => onVerVendas(item)}
                          title={t('historicoVendas.verVendas')}
                          aria-label={t('historicoVendas.verVendas')}
                        >
                          <History className="w-4 h-4" />
                        </Button>
                      )}
                      {onReporEstoque && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
                          onClick={() => onReporEstoque(item)}
                          title="Repor Estoque"
                        >
                          <PackagePlus className="w-4 h-4" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
                        onClick={() => onEdit(item)}
                        title="Editar"
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 rounded-full text-destructive hover:text-destructive"
                        onClick={() => setItemParaExcluir(item)}
                        title="Excluir"
                      >
                        <Trash2 className="w-4 h-4 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </table>
      </div>

      {items.length > 0 && (
        <div className="mt-3 flex flex-col gap-3 rounded-md border px-4 py-3 text-xs text-muted-foreground lg:flex-row lg:items-center lg:justify-between">
          <span>
            Mostrando {inicioPagina + 1} a {Math.min(inicioPagina + itensPorPagina, items.length)} de {items.length} {items.length === 1 ? 'item' : 'itens'}
          </span>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 rounded-lg"
              disabled={paginaAtual <= 1}
              onClick={() => setPagina(paginaAtual - 1)}
              aria-label="Página anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            {janelaPaginas().map((p) => (
              <Button
                key={p}
                variant={p === paginaAtual ? 'default' : 'outline'}
                size="icon"
                className="h-8 w-8 rounded-lg text-xs"
                onClick={() => setPagina(p)}
              >
                {p}
              </Button>
            ))}
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 rounded-lg"
              disabled={paginaAtual >= totalPaginas}
              onClick={() => setPagina(paginaAtual + 1)}
              aria-label="Próxima página"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <span>Itens por página:</span>
            <select
              value={itensPorPagina}
              onChange={(e) => { setItensPorPagina(Number(e.target.value)); setPagina(1); }}
              className="h-8 rounded-lg border bg-background px-2 text-foreground outline-none"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>
      )}

      {tabelaVisivel && precisaScrollH && (
        <div
          className="fixed z-50 h-3 bg-muted/80 border-t rounded-full"
          style={{
            left: posicaoFlutuante.left,
            right: Math.max(posicaoFlutuante.right, precisaScrollV ? 14 : 0),
            bottom: navMobileVisivel
              ? `calc(${Math.max(posicaoFlutuante.bottom, 0)}px + 4rem + env(safe-area-inset-bottom))`
              : Math.max(posicaoFlutuante.bottom, 0),
          }}
          onClick={(e) => {
            const wrapper = tabelaWrapperRef.current;
            const track = e.currentTarget;
            if (!wrapper) return;
            const rect = track.getBoundingClientRect();
            const proporcao = (e.clientX - rect.left) / rect.width;
            wrapper.scrollLeft = proporcao * dimensoes.larguraTotal - dimensoes.larguraVisivel / 2;
          }}
        >
          <div
            onMouseDown={iniciarArrasto('x')}
            className="absolute top-0 h-full bg-muted-foreground/60 hover:bg-muted-foreground/80 rounded-full cursor-pointer"
            style={{ width: larguraThumbH, left: leftThumbH }}
          />
        </div>
      )}

      {tabelaVisivel && precisaScrollV && (
        <div
          className="fixed z-50 w-3 bg-muted/80 border-l rounded-full"
          style={{
            top: Math.max(posicaoFlutuante.top, 0),
            right: Math.max(posicaoFlutuante.right, 0),
            bottom: navMobileVisivel
              ? `calc(${Math.max(posicaoFlutuante.bottom, precisaScrollH ? 14 : 0)}px + 4rem + env(safe-area-inset-bottom))`
              : Math.max(posicaoFlutuante.bottom, precisaScrollH ? 14 : 0),
          }}
          onClick={(e) => {
            const wrapper = tabelaWrapperRef.current;
            const track = e.currentTarget;
            if (!wrapper) return;
            const rect = track.getBoundingClientRect();
            const proporcao = (e.clientY - rect.top) / rect.height;
            wrapper.scrollTop = proporcao * dimensoes.alturaTotal - dimensoes.alturaVisivel / 2;
          }}
        >
          <div
            onMouseDown={iniciarArrasto('y')}
            className="absolute left-0 w-full bg-muted-foreground/60 hover:bg-muted-foreground/80 rounded-full cursor-pointer"
            style={{ height: alturaThumbV, top: topThumbV }}
          />
        </div>
      )}

      <AlertDialog open={!!itemParaExcluir} onOpenChange={(open) => !open && setItemParaExcluir(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar Exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir <strong>{itemParaExcluir?.nome}</strong>?
              Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmarExclusaoMassa} onOpenChange={setConfirmarExclusaoMassa}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir {selecionados.size} {selecionados.size === 1 ? 'item' : 'itens'}?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação não pode ser desfeita. Itens com vendas vinculadas não serão excluídos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={excluindoMassa}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleExcluirEmMassa}
              disabled={excluindoMassa}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {excluindoMassa ? 'Excluindo...' : `Excluir ${selecionados.size} ${selecionados.size === 1 ? 'item' : 'itens'}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {onAlterarPrecoEmMassa && (
        <DialogAlterarPrecoEmMassa
          open={dialogPrecoAberto}
          onOpenChange={(open) => {
            setDialogPrecoAberto(open);
            if (!open) setSelecionados(new Set());
          }}
          itensSelecionados={items.filter((i) => selecionados.has(i.id))}
          todosItems={todosItems ?? items}
          onConfirmar={onAlterarPrecoEmMassa}
        />
      )}

      {onAdicionarFotoEmMassa && (
        <DialogAdicionarFotoEmMassa
          open={dialogFotoAberto}
          onOpenChange={(open) => {
            setDialogFotoAberto(open);
            if (!open) setSelecionados(new Set());
          }}
          itensSelecionados={items.filter((i) => selecionados.has(i.id))}
          onConfirmar={onAdicionarFotoEmMassa}
        />
      )}

      <DialogGerarEtiquetas
        open={dialogEtiquetasAberto}
        onOpenChange={setDialogEtiquetasAberto}
        itensSelecionados={items.filter((i) => selecionados.has(i.id))}
        nomeLoja={nomeLoja}
        onGerenciarPadroes={onGerenciarPadroesEtiqueta}
      />
    </>
  );
};
