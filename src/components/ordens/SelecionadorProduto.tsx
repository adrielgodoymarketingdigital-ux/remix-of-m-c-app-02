import { useState, useEffect, useCallback, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { InputDecimal } from "@/components/ui/input-decimal";
import { Plus, Minus, X, Package, Check, ChevronsUpDown, Pencil, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/formatters";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import { useProdutos } from "@/hooks/useProdutos";
import { ProdutoUtilizado } from "@/types/ordem-servico";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { DialogCadastroProduto } from "@/components/produtos/DialogCadastroProduto";
import type { FormularioProduto, ItemEstoque } from "@/types/produto";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { supabase } from "@/integrations/supabase/client";
import { carregarComRenovacaoDeSessao, deveRecarregarAoAbrir } from "@/lib/produtos/carregamentoItens";
import { mudarQuantidadeItem, servicoQueRepassaPeca, servicosDoItem } from "@/lib/ordemServico/pecaVinculadaServico";
import { pecaSeparadaRenomeavel, renomearPecaSeparada } from "@/lib/ordemServico/separarPecaOS";
import { EtiquetaOrigemPecaSeparada, linhasFormParaEtiqueta, NomePecaSeparadaEditavel } from "./PecaSeparadaNaLista";

// Mesmo padrão de useAssinatura/useVerificacaoAcesso: renova e confere se voltou sessão.
const renovarSessao = async (): Promise<boolean> => {
  const { data, error } = await supabase.auth.refreshSession();
  return !!data.session && !error;
};

interface SelecionadorProdutoProps {
  value: ProdutoUtilizado[];
  onChange: (produtos: ProdutoUtilizado[]) => void;
  /**
   * Serviços da OS no formulário: só para a etiqueta "Peça separada do serviço"
   * das peças vindas de "Separar a peça". Ausente: etiqueta genérica.
   */
  servicos?: readonly object[];
  /**
   * Estoque já carregado pela tela, para dividir a mesma lista com o "Novo serviço".
   * Ausente: o seletor carrega o próprio.
   */
  estoque?: EstoqueOS;
}

export type EstoqueOS = ReturnType<typeof useProdutos>;

/** Estoque para os seletores de serviço e de peça da mesma OS (uma carga só). */
export const ComEstoqueOS = ({ children }: { children: (estoque: EstoqueOS) => ReactNode }) => <>{children(useProdutos())}</>;

export const SelecionadorProduto = ({ estoque, ...props }: SelecionadorProdutoProps) =>
  estoque ? <ListaProdutosOS {...props} estoque={estoque} /> : <ComEstoqueOS>{(proprio) => <ListaProdutosOS {...props} estoque={proprio} />}</ComEstoqueOS>;

const ListaProdutosOS = ({ value, onChange, servicos, estoque }: SelecionadorProdutoProps & { estoque: EstoqueOS }) => {
  const { t } = useTranslation("servicos");
  const { items, loading, erroCarregamento, carregarTodos, criar, criarProdutoComVariacoes, buscarCandidatosDuplicados } = estoque;
  const [open, setOpen] = useState(false);
  const [itemSelecionado, setItemSelecionado] = useState("");
  const [dialogCadastroOpen, setDialogCadastroOpen] = useState(false);
  // Cobre o intervalo entre a 1ª falha por sessão e a 2ª tentativa (renovando a sessão).
  const [renovando, setRenovando] = useState(false);

  // Carrega a lista; erro de sessão renova a sessão e tenta mais uma vez.
  const carregar = useCallback(async () => {
    setRenovando(true);
    try {
      await carregarComRenovacaoDeSessao(carregarTodos, renovarSessao);
    } finally {
      setRenovando(false);
    }
  }, [carregarTodos]);

  // Carregar produtos/peças ao montar o componente
  useEffect(() => {
    carregar();
  }, [carregar]);

  const carregandoLista = loading || renovando;
  const linhasEtiqueta = linhasFormParaEtiqueta(servicos);

  // Só a peça separada (avulsa) é renomeada; o nome vai junto quando a OS for salva.
  const handleRenomearPecaSeparada = (id: string, nome: string): boolean => {
    const r = renomearPecaSeparada(value, id, nome);
    if (r.ok) onChange(r.produtos);
    return r.ok;
  };

  // Abrir a lista depois de uma carga que falhou (ou que não trouxe nada) busca de novo.
  const handleOpenChange = (aberto: boolean) => {
    setOpen(aberto);
    if (aberto && deveRecarregarAoAbrir({ totalItens: items.length, comErro: !!erroCarregamento, carregando: carregandoLista })) {
      carregar();
    }
  };

  const handleCriarProduto = async (dados: FormularioProduto): Promise<boolean> => {
    const result = await criar(dados);
    if (result) {
      await carregarTodos();
    }
    return !!result;
  };

  const handleAdicionarProduto = (itemId: string) => {
    adicionarItem(items.find(i => i.id === itemId));
  };

  // "Usar esta" no aviso de peça duplicada do cadastro: entra na OS em vez de criar outra.
  const handleUsarExistente = (item: ItemEstoque) => {
    setDialogCadastroOpen(false);
    if (value.some(p => p.id === item.id)) toast.info(t("pecaVinculada.jaEstaNaOS", { nome: item.nome }));
    else adicionarItem(item);
  };

  const adicionarItem = (item: ItemEstoque | undefined) => {
    if (item && !value.find(p => p.id === item.id)) {
      const novoProduto: ProdutoUtilizado = {
        id: item.id,
        nome: item.nome,
        tipo: item.tipo,
        quantidade: 1,
        preco_unitario: item.preco || 0,
        custo_unitario: item.custo || 0,
        preco_total: item.preco || 0,
        estoque_disponivel: item.quantidade || 0,
        preco_cadastro: item.preco || 0,
        preco_editado: false,
      };
      onChange([...value, novoProduto]);
      setItemSelecionado("");
      setOpen(false);
    }
  };

  const handleRemoverProduto = (id: string) => {
    onChange(value.filter(p => p.id !== id));
  };

  const handleAlterarQuantidade = (id: string, novaQuantidade: number) => {
    if (novaQuantidade < 1) return;
    onChange(value.map(p =>
      p.id === id
        ? { ...mudarQuantidadeItem(p, novaQuantidade), preco_total: p.preco_unitario * novaQuantidade }
        : p
    ));
  };

  const handleAlterarPrecoUnitario = (id: string, novoPreco: number) => {
    if (novoPreco < 0 || Number.isNaN(novoPreco)) return;
    onChange(value.map(p =>
      p.id === id
        ? {
            ...p,
            preco_unitario: novoPreco,
            preco_total: novoPreco * p.quantidade,
            preco_editado: novoPreco !== (p.preco_cadastro ?? p.preco_unitario),
          }
        : p
    ));
  };

  const total = value.reduce((sum, p) => sum + p.preco_total, 0);

  // Filtrar apenas itens já adicionados (estoque zero não bloqueia na OS)
  const itensDisponiveis = items.filter(item =>
    !value.find(p => p.id === item.id)
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <Label htmlFor="produto">Selecionar Produto/Peça</Label>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-6 w-6"
                  onClick={() => setDialogCadastroOpen(true)}
                >
                  <Plus className="h-3 w-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Cadastrar novo produto/peça</TooltipContent>
            </Tooltip>
          </div>
          <Popover open={open} onOpenChange={handleOpenChange}>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                role="combobox"
                aria-expanded={open}
                className="w-full justify-between font-normal"
                disabled={loading}
              >
                {loading ? "Carregando..." : "Digite para buscar produto ou peça..."}
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-2rem)] p-0" align="start">
              <Command>
                <CommandInput placeholder="Buscar produto ou peça..." />
                <CommandList>
                  {erroCarregamento && !carregandoLista ? (
                    <div className="flex flex-col items-center gap-3 px-4 py-6 text-center text-sm">
                      <p>Não foi possível carregar os produtos.</p>
                      <Button type="button" size="sm" variant="outline" className="h-11 sm:h-9" onClick={() => carregar()}>
                        Tentar de novo
                      </Button>
                    </div>
                  ) : carregandoLista && items.length === 0 ? (
                    <div className="py-6 text-center text-sm text-muted-foreground">Carregando...</div>
                  ) : (
                    <CommandEmpty>Nenhum produto ou peça encontrado.</CommandEmpty>
                  )}
                  <CommandGroup>
                    {itensDisponiveis.map((item) => (
                      <CommandItem
                        key={item.id}
                        value={`${item.nome} ${item.tipo}`}
                        onSelect={() => handleAdicionarProduto(item.id)}
                      >
                        <Check
                          className={cn(
                            "mr-2 h-4 w-4",
                            itemSelecionado === item.id ? "opacity-100" : "opacity-0"
                          )}
                        />
                        <div className="flex items-center gap-2 flex-1">
                          <Badge variant="outline" className="text-xs">
                            {item.tipo === 'peca' ? 'Peça' : 'Produto'}
                          </Badge>
                          <span>{item.nome}</span>
                          <span className="text-muted-foreground">
                            - <ValorMonetario valor={item.preco || 0} tipo="preco" />
                          </span>
                          <span className="text-muted-foreground text-xs ml-auto">
                            (Est: {item.quantidade})
                          </span>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {value.length > 0 && (
        <Card className="p-4">
          <Label className="mb-3 block flex items-center gap-2">
            <Package className="w-4 h-4" />
            Produtos/Peças Selecionados
          </Label>
          <div className="space-y-2">
            {value.map((produto) => {
              const usadoEm = servicosDoItem(produto, servicos ?? []);
              const repassadaEm = servicoQueRepassaPeca(servicos ?? [], produto.id);
              return (
              <div key={produto.id} className="flex items-center justify-between p-3 bg-muted rounded-lg gap-2">
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className="text-xs">
                      {produto.tipo === 'peca' ? 'Peça' : 'Produto'}
                    </Badge>
                    {pecaSeparadaRenomeavel(produto) ? (
                      <NomePecaSeparadaEditavel
                        nome={produto.nome}
                        onRenomear={(nome) => handleRenomearPecaSeparada(produto.id, nome)}
                      />
                    ) : (
                      <p className="font-medium truncate">{produto.nome}</p>
                    )}
                    {produto.preco_editado && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Badge variant="secondary" className="text-xs gap-1">
                            <Pencil className="w-3 h-3" />
                            Valor personalizado
                          </Badge>
                        </TooltipTrigger>
                        <TooltipContent>
                          Preço de cadastro: <ValorMonetario valor={produto.preco_cadastro ?? 0} tipo="preco" />
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                  {produto.separado_da_linha && (
                    <EtiquetaOrigemPecaSeparada chave={produto.separado_da_linha} servicos={linhasEtiqueta} />
                  )}
                  {usadoEm.length > 0 && (
                    <p className="text-xs text-muted-foreground" data-testid="etiqueta-peca-vinculada">
                      {t("pecaVinculada.etiqueta", { servico: usadoEm.join(", ") })}
                    </p>
                  )}
                  {repassadaEm && (
                    <p className="flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400" role="status" data-testid="aviso-peca-repassada">
                      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {t("pecaVinculada.jaRepassada", { servico: repassadaEm })}
                    </p>
                  )}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm text-muted-foreground">Valor unit.:</span>
                    <div className="relative">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">R$</span>
                      <InputDecimal
                        min="0"
                        value={produto.preco_unitario}
                        onChange={(v) => handleAlterarPrecoUnitario(produto.id, parseFloat(v))}
                        className="h-8 w-24 pl-7 text-right"
                      />
                    </div>
                    <span className="text-sm text-muted-foreground">
                      × {produto.quantidade} = <ValorMonetario valor={produto.preco_total} tipo="preco" />
                    </span>
                    {produto.estoque_disponivel !== undefined && (
                      <span className="text-xs text-muted-foreground">
                        (Estoque: {produto.estoque_disponivel})
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {/* Controle de quantidade */}
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="h-8 w-8"
                    onClick={() => handleAlterarQuantidade(produto.id, produto.quantidade - 1)}
                    disabled={produto.quantidade <= 1}
                  >
                    <Minus className="w-3 h-3" />
                  </Button>
                  <Input
                    type="number"
                    min="1"
                    value={produto.quantidade}
                    onChange={(e) => handleAlterarQuantidade(produto.id, parseInt(e.target.value) || 1)}
                    className="h-8 w-14 text-center"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="h-8 w-8"
                    onClick={() => handleAlterarQuantidade(produto.id, produto.quantidade + 1)}
                    disabled={false}
                  >
                    <Plus className="w-3 h-3" />
                  </Button>
                  <button
                    type="button"
                    onClick={() => handleRemoverProduto(produto.id)}
                    className="text-red-500 hover:text-red-700 p-1 ml-2"
                    title="Remover produto"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              );
            })}
          </div>
          <div className="mt-4 pt-4 border-t">
            <div className="flex justify-between items-center">
              <span className="font-semibold">Total Produtos/Peças:</span>
              <span className="text-lg font-bold"><ValorMonetario valor={total} tipo="preco" /></span>
            </div>
          </div>
        </Card>
      )}

      <DialogCadastroProduto
        open={dialogCadastroOpen}
        onOpenChange={setDialogCadastroOpen}
        onSubmit={handleCriarProduto}
        onSubmitComVariacoes={criarProdutoComVariacoes}
        todosItens={items}
        buscarCandidatos={buscarCandidatosDuplicados}
        onUsarExistente={handleUsarExistente}
      />
    </div>
  );
};
