import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import { ArrowLeft, ChevronRight, Pencil, Phone, RotateCcw, Search, Smartphone, UserX } from "lucide-react";
import { DialogCadastroPessoa } from "./DialogCadastroPessoa";
import type { CompraDispositivo, FormularioOrigemPessoa, OrigemPessoa } from "@/types/origem";
import { filtrarPessoas } from "@/lib/busca/normalizarBusca";
import { formatDate } from "@/lib/formatters";
import { ROTULO_PAGAMENTO } from "@/lib/origem/listaComprasDesktop";
import {
  acoesDoVendedor,
  aparelhosDaCompra,
  comprasDoVendedor,
  contarPorFiltro,
  filtrarResumos,
  resumirVendedores,
  totalPago,
  vendedorAtivo,
  type FiltroListaVendedores,
} from "@/lib/origem/vendedores";

interface DialogVendedoresProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Vendedores do usuário (ativos e inativos), já filtrados por empresa/filial no hook. */
  pessoas: OrigemPessoa[];
  /** Compras já carregadas pela tela (mesmo filtro de dono e empresa). */
  compras: CompraDispositivo[];
  loading?: boolean;
  onAtualizarPessoa: (id: string, dados: Partial<FormularioOrigemPessoa>) => Promise<boolean>;
  onDefinirAtivo: (id: string, ativo: boolean) => Promise<boolean>;
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Lista dos vendedores de aparelhos usados (origem_pessoas) com quantas compras e
 * quanto foi pago a cada um; ao tocar, o detalhe com os aparelhos comprados.
 * Cabeçalho fixo e só o corpo rola (no celular ocupa a tela toda).
 */
export function DialogVendedores({
  open,
  onOpenChange,
  pessoas,
  compras,
  loading = false,
  onAtualizarPessoa,
  onDefinirAtivo,
}: DialogVendedoresProps) {
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<FiltroListaVendedores>("ativos");
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [confirmarSituacao, setConfirmarSituacao] = useState(false);
  const [salvandoSituacao, setSalvandoSituacao] = useState(false);

  useEffect(() => {
    if (!open) {
      setBusca("");
      setFiltro("ativos");
      setSelecionadoId(null);
      setEditando(false);
      setConfirmarSituacao(false);
    }
  }, [open]);

  const resumos = useMemo(() => resumirVendedores(pessoas, compras), [pessoas, compras]);
  const contagem = useMemo(() => contarPorFiltro(resumos), [resumos]);

  const visiveis = useMemo(() => {
    const daSituacao = filtrarResumos(resumos, filtro);
    const ids = new Set(filtrarPessoas(daSituacao.map((r) => r.pessoa), busca).map((p) => p.id));
    return daSituacao.filter((r) => ids.has(r.pessoa.id));
  }, [resumos, filtro, busca]);

  const selecionado = selecionadoId ? resumos.find((r) => r.pessoa.id === selecionadoId) ?? null : null;
  const comprasSelecionado = useMemo(
    () => (selecionadoId ? comprasDoVendedor(compras, selecionadoId) : []),
    [compras, selecionadoId],
  );
  const acoes = selecionado ? acoesDoVendedor(selecionado.pessoa, selecionado.quantidadeCompras) : null;

  const alterarSituacao = async () => {
    if (!selecionado || !acoes) return;
    setSalvandoSituacao(true);
    const ok = await onDefinirAtivo(selecionado.pessoa.id, !vendedorAtivo(selecionado.pessoa));
    setSalvandoSituacao(false);
    if (ok) setConfirmarSituacao(false);
  };

  const filtros: { valor: FiltroListaVendedores; rotulo: string; n: number }[] = [
    { valor: "ativos", rotulo: "Ativos", n: contagem.ativos },
    { valor: "sem_compras", rotulo: "Sem compras", n: contagem.sem_compras },
    { valor: "inativos", rotulo: "Inativos", n: contagem.inativos },
  ];

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="p-0 sm:p-0 gap-0 flex flex-col overflow-hidden sm:max-w-2xl sm:h-[85vh] sm:max-h-[85vh]"
          data-testid="dialog-vendedores"
          // Sem foco automático na busca: no celular abriria o teclado por cima da lista.
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {selecionado ? (
            <>
              {/* Detalhe: cabeçalho fixo com voltar; espaço à direita para o X. */}
              <div className="flex shrink-0 items-center gap-2 border-b py-3 pl-2 pr-12 sm:pl-4 sm:pr-14">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 shrink-0"
                  onClick={() => setSelecionadoId(null)}
                  aria-label="Voltar para a lista de vendedores"
                >
                  <ArrowLeft className="h-5 w-5" />
                </Button>
                <div className="min-w-0">
                  <DialogTitle className="text-base leading-tight [overflow-wrap:anywhere]">
                    {selecionado.pessoa.nome}
                  </DialogTitle>
                  <DialogDescription className="text-xs">
                    {vendedorAtivo(selecionado.pessoa) ? "Vendedor" : "Vendedor inativo"}
                  </DialogDescription>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
                <div className="rounded-xl border bg-card p-4 space-y-3">
                  <div className="space-y-1 text-sm">
                    {selecionado.pessoa.telefone && (
                      <p className="flex items-center gap-2 [overflow-wrap:anywhere]">
                        <Phone className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        {selecionado.pessoa.telefone}
                      </p>
                    )}
                    {selecionado.pessoa.cpf_cnpj && (
                      <p className="text-muted-foreground [overflow-wrap:anywhere]">CPF/CNPJ: {selecionado.pessoa.cpf_cnpj}</p>
                    )}
                    {!vendedorAtivo(selecionado.pessoa) && (
                      <Badge variant="secondary">Inativo</Badge>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 border-t pt-3">
                    <div>
                      <p className="text-xs text-muted-foreground">Compras</p>
                      <p className="text-lg font-bold tabular-nums">{selecionado.quantidadeCompras}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">Total comprado</p>
                      <p className="text-lg font-bold tabular-nums [overflow-wrap:anywhere]" data-testid="vendedor-total-comprado">
                        <ValorMonetario valor={totalPago(comprasSelecionado)} tipo="preco" />
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button type="button" variant="outline" className="h-11 gap-2 sm:flex-1" onClick={() => setEditando(true)}>
                      <Pencil className="h-4 w-4" />
                      Editar dados
                    </Button>
                    {acoes?.podeInativar && (
                      <Button type="button" variant="outline" className="h-11 gap-2 sm:flex-1 text-destructive hover:text-destructive" onClick={() => setConfirmarSituacao(true)}>
                        <UserX className="h-4 w-4" />
                        Inativar
                      </Button>
                    )}
                    {acoes?.podeReativar && (
                      <Button type="button" variant="outline" className="h-11 gap-2 sm:flex-1" onClick={() => setConfirmarSituacao(true)}>
                        <RotateCcw className="h-4 w-4" />
                        Reativar
                      </Button>
                    )}
                  </div>
                </div>

                <h3 className="text-sm font-semibold">Aparelhos comprados</h3>
                {comprasSelecionado.length === 0 ? (
                  <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="vendedor-sem-compras">
                    Nenhuma compra registrada para este vendedor
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {comprasSelecionado.map((compra) => {
                      const aparelhos = aparelhosDaCompra(compra);
                      return (
                        <li key={compra.id} className="rounded-xl border bg-card p-4 space-y-3">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                            <span className="text-sm font-medium">{formatDate(compra.data_compra)}</span>
                            <span className="font-bold tabular-nums">
                              <ValorMonetario valor={compra.valor_pago} tipo="preco" />
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                            <span>Pagamento: {ROTULO_PAGAMENTO[compra.forma_pagamento] ?? compra.forma_pagamento}</span>
                            {compra.condicao_aparelho && (
                              <span className="[overflow-wrap:anywhere]">Condição: {compra.condicao_aparelho}</span>
                            )}
                          </div>
                          <ul className="space-y-2">
                            {aparelhos.length === 0 ? (
                              <li className="text-sm text-muted-foreground">Aparelho não encontrado</li>
                            ) : (
                              aparelhos.map((a) => (
                                <li key={a.id} className="flex items-start gap-2 rounded-lg bg-muted/50 px-3 py-2">
                                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                  <div className="min-w-0 text-sm">
                                    <p className="font-medium [overflow-wrap:anywhere]">
                                      {`${a.marca ?? ""} ${a.modelo ?? ""}`.trim() || "Dispositivo"}
                                    </p>
                                    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                                      {a.imei ? `IMEI ${a.imei}` : a.numero_serie ? `Série ${a.numero_serie}` : "Sem IMEI/série"}
                                    </p>
                                  </div>
                                </li>
                              ))
                            )}
                          </ul>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Lista: título, busca e filtros fixos; só a lista rola. */}
              <div className="shrink-0 space-y-3 border-b p-4 pr-12 sm:px-6 sm:pr-14">
                <div>
                  <DialogTitle className="text-base leading-tight">Vendedores cadastrados</DialogTitle>
                  <DialogDescription className="text-xs">
                    Pessoas de quem você compra aparelhos. Toque em um vendedor para ver o que foi comprado.
                  </DialogDescription>
                </div>
              </div>
              <div className="shrink-0 space-y-3 border-b px-4 py-3 sm:px-6">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Buscar por nome ou telefone..."
                    className="h-11 pl-10"
                    aria-label="Buscar vendedor por nome ou telefone"
                  />
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar vendedores">
                  {filtros.map((f) => (
                    <Button
                      key={f.valor}
                      type="button"
                      size="sm"
                      variant={filtro === f.valor ? "default" : "outline"}
                      className="h-9 rounded-full"
                      aria-pressed={filtro === f.valor}
                      onClick={() => setFiltro(f.valor)}
                    >
                      {f.rotulo} ({f.n})
                    </Button>
                  ))}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:px-6">
                {loading ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">Carregando vendedores...</p>
                ) : visiveis.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    {busca.trim()
                      ? "Nenhum vendedor encontrado para esta busca."
                      : filtro === "inativos"
                        ? "Nenhum vendedor inativo."
                        : filtro === "sem_compras"
                          ? "Todos os vendedores têm compra registrada."
                          : "Nenhum vendedor cadastrado ainda. Eles são criados no \"Nova Pessoa\" da Nova Compra."}
                  </p>
                ) : (
                  <ul className="space-y-2" data-testid="lista-vendedores">
                    {visiveis.map((r) => (
                      <li key={r.pessoa.id}>
                        <button
                          type="button"
                          onClick={() => setSelecionadoId(r.pessoa.id)}
                          className="flex min-h-[64px] w-full items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="font-medium leading-snug [overflow-wrap:anywhere]">{r.pessoa.nome}</p>
                            {r.pessoa.telefone && (
                              <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{r.pessoa.telefone}</p>
                            )}
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                              {r.semCompras ? (
                                <Badge variant="outline" className="border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-400">
                                  Sem compras
                                </Badge>
                              ) : (
                                <>
                                  <span className="text-muted-foreground">{plural(r.quantidadeCompras, "compra", "compras")}</span>
                                  <span className="font-semibold tabular-nums">
                                    <ValorMonetario valor={r.valorTotal} tipo="preco" />
                                  </span>
                                </>
                              )}
                              {!vendedorAtivo(r.pessoa) && <Badge variant="secondary">Inativo</Badge>}
                            </div>
                          </div>
                          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <DialogCadastroPessoa
        open={editando}
        onOpenChange={setEditando}
        pessoaParaEditar={selecionado?.pessoa ?? null}
        onSubmit={async (dados) => {
          if (!selecionado) return;
          const ok = await onAtualizarPessoa(selecionado.pessoa.id, dados);
          if (ok) setEditando(false);
        }}
      />

      <AlertDialog open={confirmarSituacao} onOpenChange={(aberto) => { if (!salvandoSituacao) setConfirmarSituacao(aberto); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {acoes?.podeReativar ? "Reativar vendedor?" : "Inativar vendedor?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {acoes?.podeReativar
                ? 'O vendedor volta a aparecer no campo "Pessoa" da nova compra.'
                : acoes?.avisoInativar}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={salvandoSituacao}>Voltar</AlertDialogCancel>
            <AlertDialogAction
              disabled={salvandoSituacao}
              onClick={(e) => {
                e.preventDefault();
                void alterarSituacao();
              }}
            >
              {acoes?.podeReativar ? "Reativar" : "Inativar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
