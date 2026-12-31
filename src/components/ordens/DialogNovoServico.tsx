import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { InputDecimal } from "@/components/ui/input-decimal";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { formatCurrency } from "@/lib/formatters";
import { useFornecedores } from "@/hooks/useFornecedores";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { Calendar, Package, User, CreditCard, AlertCircle, CheckCircle2, Plus } from "lucide-react";
import { toast } from "sonner";
import { DialogCadastroFornecedor } from "@/components/fornecedores/DialogCadastroFornecedor";
import { FormularioFornecedor } from "@/types/fornecedor";
import { useTranslation } from "react-i18next";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { DialogCadastroProduto } from "@/components/produtos/DialogCadastroProduto";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import type { FormularioProduto, ItemEstoque } from "@/types/produto";
import type { ProdutoUtilizado } from "@/types/ordem-servico";
import { servicoQueRepassaPeca, type ModoPecaRepetida } from "@/lib/ordemServico/pecaVinculadaServico";
import type { EstoqueOS } from "./SelecionadorProduto";
import { EscolhaPecaRepetida, ListaPecasEstoque, PecaEscolhida } from "./PecaDoEstoqueNoServico";

export interface ServicoComFornecedor {
  nome: string;
  custo: number;
  preco: number;
  fornecedor_id?: string;
  fornecedor_nome?: string;
  status_pagamento: 'pago' | 'a_pagar';
  data_pagamento?: string;
}

/** Serviço com peça do estoque: `maoDeObra` é o preço do serviço; a peça vira item da OS. */
export interface ServicoComPecaEstoque {
  nome: string;
  maoDeObra: number;
  item: ItemEstoque;
  /** Preço da peça só nesta OS. */
  precoPeca: number;
  modo: ModoPecaRepetida;
}

interface DialogNovoServicoProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCriar: (servico: ServicoComFornecedor) => void;
  /** Opção "Usar peça do estoque". Ausente: o diálogo só tem o custo digitado, como sempre. */
  pecaEstoque?: {
    estoque: EstoqueOS;
    produtosDaOS: readonly ProdutoUtilizado[];
    servicosDaOS: readonly object[];
    /** Devolve false se não criou (o diálogo fica aberto). */
    onCriar: (servico: ServicoComPecaEstoque) => Promise<boolean>;
  };
}

export const DialogNovoServico = ({ open, onOpenChange, onCriar, pecaEstoque }: DialogNovoServicoProps) => {
  const { t } = useTranslation("servicos");
  const { podeVerCustos, podeVerLucros, podeEditarProdutos } = useFuncionarioPermissoes();
  const [origem, setOrigem] = useState<"custo" | "estoque">("custo");
  const [item, setItem] = useState<ItemEstoque | null>(null);
  const [precoPeca, setPrecoPeca] = useState("");
  const [maoDeObra, setMaoDeObra] = useState("");
  const [modoRepetida, setModoRepetida] = useState<ModoPecaRepetida>("usar_existente");
  const [dialogPecaOpen, setDialogPecaOpen] = useState(false);
  const [nome, setNome] = useState("");
  const [custo, setCusto] = useState("");
  const [preco, setPreco] = useState("");
  const [lucro, setLucro] = useState(0);
  const [fornecedorId, setFornecedorId] = useState<string>("");
  const [statusPagamento, setStatusPagamento] = useState<'pago' | 'a_pagar'>('pago');
  const [dataPagamento, setDataPagamento] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [dialogFornecedorOpen, setDialogFornecedorOpen] = useState(false);

  const { fornecedores, loading: loadingFornecedores, criarFornecedor, refetch: refetchFornecedores } = useFornecedores();

  useEffect(() => {
    const custoNum = parseFloat(custo) || 0;
    const precoNum = parseFloat(preco) || 0;
    setLucro(precoNum - custoNum);
  }, [custo, preco]);

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      setNome("");
      setCusto("");
      setPreco("");
      setLucro(0);
      setFornecedorId("");
      setStatusPagamento('pago');
      setDataPagamento(format(new Date(), 'yyyy-MM-dd'));
      setOrigem("custo");
      setItem(null);
      setPrecoPeca("");
      setMaoDeObra("");
      setModoRepetida("usar_existente");
    }
  }, [open]);

  const estoque = pecaEstoque?.estoque;
  const usaEstoque = !!estoque && origem === "estoque";

  const escolherOrigem = (nova: "custo" | "estoque") => {
    setOrigem(nova);
    if (nova === "estoque" && estoque && !estoque.loading && (estoque.erroCarregamento || estoque.items.length === 0)) void estoque.carregarTodos();
  };

  const escolherItem = (escolhido: ItemEstoque) => {
    setItem(escolhido);
    setPrecoPeca(String(escolhido.preco || 0));
    setModoRepetida("usar_existente");
  };

  const naOS = item ? pecaEstoque?.produtosDaOS.find((p) => p.id === item.id) : undefined;
  const repassadaEm = item && pecaEstoque ? servicoQueRepassaPeca(pecaEstoque.servicosDaOS, item.id) : null;
  const maoDeObraNum = parseFloat(maoDeObra) || 0;
  // Peça que já está na OS mantém o preço da linha dela; "é a mesma" não cobra de novo.
  const precoPecaNum = naOS ? naOS.preco_unitario : parseFloat(precoPeca) || 0;
  const cobraPeca = !naOS || modoRepetida === "mais_unidades";
  const totalEstoque = maoDeObraNum + (cobraPeca ? precoPecaNum : 0);
  const lucroEstoque = item ? totalEstoque - (cobraPeca ? (naOS ? naOS.custo_unitario : item.custo) : 0) : 0;
  const prontoEstoque = !!nome.trim() && !!item && maoDeObra !== "" && (!!naOS || precoPeca !== "");

  const handleSubmitEstoque = async () => {
    if (!prontoEstoque || !item || !pecaEstoque || isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (await pecaEstoque.onCriar({ nome: nome.trim(), maoDeObra: maoDeObraNum, item, precoPeca: precoPecaNum, modo: modoRepetida })) onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCriarPeca = async (dados: FormularioProduto): Promise<boolean> => {
    const id = await estoque?.criar(dados);
    if (!id) return false;
    const criada = await estoque?.buscarItemDaLoja(id, dados.tipo).catch(() => null);
    if (criada) escolherItem(criada);
    return true;
  };

  const handleSubmit = async () => {
    if (!nome || !custo || !preco) {
      return;
    }

    setIsSubmitting(true);

    try {
      const custoNum = parseFloat(custo);
      const fornecedorSelecionado = fornecedores.find(f => f.id === fornecedorId);

      // A conta a pagar não nasce aqui: vai junto com a OS, ao salvar
      // (lib/ordemServico/contaFornecedorOS). Desistir da OS não deixa conta solta.
      onCriar({
        nome,
        custo: custoNum,
        preco: parseFloat(preco),
        fornecedor_id: fornecedorId || undefined,
        fornecedor_nome: fornecedorSelecionado?.nome,
        status_pagamento: statusPagamento,
        data_pagamento: dataPagamento,
      });

      onOpenChange(false);
    } catch (error) {
      console.error("Erro ao criar serviço:", error);
      toast.error("Erro ao criar serviço");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCriarFornecedor = async (dados: FormularioFornecedor): Promise<boolean> => {
    try {
      const sucesso = await criarFornecedor(dados);
      if (!sucesso) return false;

      // Recarregar lista de fornecedores
      await refetchFornecedores();

      // Buscar o fornecedor recém-criado e selecioná-lo (sem quebrar caso haja mais de um com o mesmo nome)
      const { data, error } = await supabase
        .from("fornecedores")
        .select("id, nome")
        .eq("nome", dados.nome)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) {
        console.error("Erro ao buscar fornecedor recém-criado:", error);
        // Não quebrar o fluxo da OS por causa disso
        toast.success("Fornecedor cadastrado com sucesso!");
        return true;
      }

      if (data?.id) {
        setFornecedorId(data.id);
        toast.success(`Fornecedor "${dados.nome}" cadastrado e selecionado!`);
      } else {
        toast.success("Fornecedor cadastrado com sucesso!");
      }

      return true;
    } catch (error) {
      console.error("Erro no fluxo de cadastro de fornecedor:", error);
      toast.error("Não foi possível cadastrar o fornecedor.");
      return false;
    }
  };

  const fornecedoresAtivos = fornecedores.filter(f => f.ativo);

  return (
  <>
    <Dialog open={open} onOpenChange={onOpenChange} modal={!dialogFornecedorOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Package className="h-5 w-5" />
            Criar Novo Serviço
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 pt-4">
          {/* Nome do Serviço */}
          <div className="space-y-2">
            <Label htmlFor="nome-servico">Nome do Serviço *</Label>
            <Input
              id="nome-servico"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex: Troca de Tela"
            />
          </div>

          {pecaEstoque && (
            <div className="space-y-2">
              <Label>{t("pecaVinculada.origemTitulo")}</Label>
              <RadioGroup value={origem} onValueChange={(v) => escolherOrigem(v as "custo" | "estoque")} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(["custo", "estoque"] as const).map((opcao) => (
                  <Label key={opcao} htmlFor={`origem-${opcao}`} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5">
                    <RadioGroupItem value={opcao} id={`origem-${opcao}`} />
                    {t(opcao === "custo" ? "pecaVinculada.origemCusto" : "pecaVinculada.origemEstoque")}
                  </Label>
                ))}
              </RadioGroup>
            </div>
          )}

          {usaEstoque && estoque ? (
            <>
              {item ? (
                <PecaEscolhida item={item} onTrocar={() => setItem(null)} />
              ) : (
                <ListaPecasEstoque
                  itens={estoque.items}
                  carregando={estoque.loading}
                  erro={!!estoque.erroCarregamento}
                  onTentarDeNovo={() => void estoque.carregarTodos()}
                  onEscolher={escolherItem}
                  onCadastrar={podeEditarProdutos ? () => setDialogPecaOpen(true) : undefined}
                />
              )}
              {repassadaEm && (
                <p className="flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-400" role="status">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  {t("pecaVinculada.jaRepassada", { servico: repassadaEm })}
                </p>
              )}
              {naOS && <EscolhaPecaRepetida naOS={naOS} modo={modoRepetida} onModo={setModoRepetida} />}
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="preco-peca-servico">{t("pecaVinculada.precoPeca")}</Label>
                  <InputDecimal
                    // Campo novo a cada peça: já nasce com o preço dela, sem intervalo vazio para digitar por cima.
                    key={item?.id ?? "sem-peca"}
                    id="preco-peca-servico"
                    min="0"
                    value={naOS ? naOS.preco_unitario : precoPeca}
                    onChange={setPrecoPeca}
                    disabled={!item || !!naOS}
                    placeholder="0,00"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="mao-de-obra-servico">{t("pecaVinculada.maoDeObra")}</Label>
                  <InputDecimal id="mao-de-obra-servico" min="0" value={maoDeObra} onChange={setMaoDeObra} placeholder="0,00" />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{t("pecaVinculada.precoDica")}</p>
              <div className="space-y-1 rounded-md border bg-muted/50 p-3 text-sm" data-testid="total-servico-peca">
                <p className="flex justify-between gap-2 font-medium">
                  <span>{t(cobraPeca ? "pecaVinculada.total" : "pecaVinculada.totalSemPeca")}</span>
                  <ValorMonetario valor={totalEstoque} tipo="preco" />
                </p>
                {item && podeVerCustos && podeVerLucros && (
                  <p className="flex justify-between gap-2 text-muted-foreground">
                    <span>{t("pecaVinculada.lucro")}</span>
                    <ValorMonetario valor={lucroEstoque} tipo="lucro" />
                  </p>
                )}
              </div>
            </>
          ) : (
          <>
          {/* Custo e Preço */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="custo-servico">Custo da Peça *</Label>
              <InputDecimal
                id="custo-servico"
                value={custo}
                onChange={(v) => setCusto(v)}
                placeholder="0,00"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="preco-servico">Preço do Serviço *</Label>
              <InputDecimal
                id="preco-servico"
                value={preco}
                onChange={(v) => setPreco(v)}
                placeholder="0,00"
              />
            </div>
          </div>

          {/* Lucro */}
          <div className={`p-3 rounded-md border ${lucro >= 0 ? 'bg-green-50 border-green-200 dark:bg-green-950/30 dark:border-green-800' : 'bg-red-50 border-red-200 dark:bg-red-950/30 dark:border-red-800'}`}>
            <p className={`text-sm font-medium ${lucro >= 0 ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
              Lucro: {formatCurrency(lucro)}
            </p>
          </div>

          {/* Fornecedor */}
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <User className="h-4 w-4" />
              Fornecedor da Peça
            </Label>
            <div className="flex gap-2">
              <Select value={fornecedorId || "none"} onValueChange={(value) => setFornecedorId(value === "none" ? "" : value)}>
                <SelectTrigger className="flex-1">
                  <SelectValue placeholder="Selecione um fornecedor (opcional)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Nenhum</SelectItem>
                  {loadingFornecedores ? (
                    <SelectItem value="loading" disabled>Carregando...</SelectItem>
                  ) : fornecedoresAtivos.length === 0 ? (
                    <SelectItem value="empty" disabled>Nenhum fornecedor cadastrado</SelectItem>
                  ) : (
                    fornecedoresAtivos.map((fornecedor) => (
                      <SelectItem key={fornecedor.id} value={fornecedor.id}>
                        {fornecedor.nome}
                        {fornecedor.nome_fantasia && ` (${fornecedor.nome_fantasia})`}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setDialogFornecedorOpen(true)}
                title="Cadastrar novo fornecedor"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Status de Pagamento */}
          <div className="space-y-3">
            <Label className="flex items-center gap-2">
              <CreditCard className="h-4 w-4" />
              Status do Pagamento da Peça
            </Label>
            <RadioGroup
              value={statusPagamento}
              onValueChange={(value) => setStatusPagamento(value as 'pago' | 'a_pagar')}
              className="flex gap-4"
            >
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="pago" id="pago" />
                <Label 
                  htmlFor="pago" 
                  className="flex items-center gap-1.5 cursor-pointer text-green-700 dark:text-green-400"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Já Pago
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="a_pagar" id="a_pagar" />
                <Label 
                  htmlFor="a_pagar" 
                  className="flex items-center gap-1.5 cursor-pointer text-orange-700 dark:text-orange-400"
                >
                  <AlertCircle className="h-4 w-4" />
                  A Pagar
                </Label>
              </div>
            </RadioGroup>
          </div>

          {/* Data do Pagamento */}
          <div className="space-y-2">
            <Label htmlFor="data-pagamento" className="flex items-center gap-2">
              <Calendar className="h-4 w-4" />
              {statusPagamento === 'pago' ? 'Data do Pagamento' : 'Data de Vencimento'}
            </Label>
            <Input
              id="data-pagamento"
              type="date"
              value={dataPagamento}
              onChange={(e) => setDataPagamento(e.target.value)}
            />
          </div>

          {/* Aviso sobre conta a pagar */}
          {statusPagamento === 'a_pagar' && parseFloat(custo) > 0 && (
            <div className="bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800 rounded-md p-3">
              <p className="text-sm text-orange-700 dark:text-orange-400 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>
                  Ao salvar a OS, uma conta a pagar será criada no valor de{' '}
                  <strong>{formatCurrency(parseFloat(custo) || 0)}</strong> com vencimento em{' '}
                  <strong>{format(new Date(dataPagamento + 'T12:00:00'), 'dd/MM/yyyy')}</strong>
                </span>
              </p>
            </div>
          )}

          </>
          )}

          {/* Botões */}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button 
              onClick={usaEstoque ? handleSubmitEstoque : handleSubmit} 
              disabled={isSubmitting || (usaEstoque ? !prontoEstoque : !nome || !custo || !preco)}
            >
              {isSubmitting ? "Criando..." : "Criar e Adicionar"}
            </Button>
          </div>
        </div>
      </DialogContent>

    </Dialog>

    {/* Dialog para cadastrar novo fornecedor - fora do Dialog principal para evitar conflito */}
    {dialogFornecedorOpen && (
      <DialogCadastroFornecedor
        open={dialogFornecedorOpen}
        onOpenChange={(value) => {
          setDialogFornecedorOpen(value);
        }}
        onSubmit={handleCriarFornecedor}
      />
    )}
    {estoque && dialogPecaOpen && (
      <DialogCadastroProduto
        open={dialogPecaOpen}
        onOpenChange={setDialogPecaOpen}
        tipoInicial="peca"
        onSubmit={handleCriarPeca}
        onSubmitComVariacoes={estoque.criarProdutoComVariacoes}
        onSubmitPecaComVariacoes={estoque.criarPecaComVariacoes}
        todosItens={estoque.items}
        buscarCandidatos={estoque.buscarCandidatosDuplicados}
        onUsarExistente={(existente) => { setDialogPecaOpen(false); escolherItem(existente); }}
      />
    )}
  </>
  );
};