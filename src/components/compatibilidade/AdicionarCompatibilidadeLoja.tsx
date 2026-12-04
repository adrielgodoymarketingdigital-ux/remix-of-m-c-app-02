import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Layers, Loader2, Pencil, Plus, ShieldAlert, Store, Trash2, X } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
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
import { Badge, badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { SeletorMarcaModeloDados } from "@/components/compatibilidade/SeletorMarcaModeloDados";
import {
  useCompatibilidadeLoja,
  useCompatibilidadeLojaGestao,
  useCompatibilidadePelicula,
} from "@/hooks/useCompatibilidadePelicula";
import { TipoCompatibilidade, filtrarPorTipo, montarOpcoesMarcaModelo } from "@/lib/compatibilidade/compatibilidade";
import {
  LIMITE_GRUPOS_LOJA,
  LIMITE_MODELOS_POR_GRUPO,
  MAX_MARCA_MODELO,
  MAX_NOME_GRUPO,
  modeloJaNoGrupo,
} from "@/lib/compatibilidade/compatibilidadeLoja";

const NOME_ABA: Record<TipoCompatibilidade, string> = { pelicula: "Películas", vidro: "Vidros" };
const EXEMPLO_GRUPO: Record<TipoCompatibilidade, string> = {
  pelicula: "Ex: Película 6.1\" da loja",
  vidro: "Ex: Vidro A10/A10s",
};

/** Etiqueta discreta dos grupos cadastrados pela própria loja (celular e computador). */
export function EtiquetaDaMinhaLoja({ className }: { className?: string }) {
  const { t } = useTranslation("comum");
  return (
    // <span> (não o <div> do Badge): a etiqueta fica dentro de <p> nas duas telas.
    <span
      className={cn(
        badgeVariants({ variant: "secondary" }),
        "h-5 shrink-0 gap-1 whitespace-nowrap px-1.5 py-0 text-[10px] font-medium",
        className,
      )}
    >
      <Store className="h-3 w-3" aria-hidden="true" />
      {t("compatibilidade.daMinhaLoja")}
    </span>
  );
}

type Confirmacao = { alvo: "grupo"; id: string; nome: string } | { alvo: "modelo"; id: string; nome: string };

/** Novo grupo, "Meus grupos" (renomear, excluir, modelos) do tipo da aba atual. */
function DialogCompatibilidadeLoja({
  tipo,
  open,
  onOpenChange,
}: {
  tipo: TipoCompatibilidade;
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
}) {
  const loja = useCompatibilidadeLoja();
  const { criarGrupo, renomearGrupo, excluirGrupo, adicionarModelo, removerModelo } = useCompatibilidadeLojaGestao();
  // Sugestões do seletor: marcas/modelos já existentes neste tipo (oficiais + da loja); aceita digitar novos.
  const { data: todosDoTipo } = useCompatibilidadePelicula(tipo);
  const opcoes = useMemo(() => montarOpcoesMarcaModelo(todosDoTipo), [todosDoTipo]);

  const meusGrupos = useMemo(() => filtrarPorTipo(loja.grupos, tipo), [loja.grupos, tipo]);
  // O limite do banco é por loja (Películas e Vidros juntos).
  const limiteGrupos = loja.grupos.length >= LIMITE_GRUPOS_LOJA;

  const [nomeNovo, setNomeNovo] = useState("");
  const [aberto, setAberto] = useState<string>("");
  const [renomeando, setRenomeando] = useState<{ id: string; nome: string } | null>(null);
  const [confirmacao, setConfirmacao] = useState<Confirmacao | null>(null);
  const [marcaSel, setMarcaSel] = useState<Record<string, string>>({});
  const [modeloSel, setModeloSel] = useState<Record<string, string>>({});

  const criar = () => {
    if (!nomeNovo.trim() || limiteGrupos || criarGrupo.isPending) return;
    criarGrupo.mutate(
      { nome: nomeNovo, tipo },
      {
        onSuccess: (grupo) => {
          setNomeNovo("");
          if (grupo?.id) setAberto(grupo.id);
        },
      },
    );
  };

  const salvarNome = () => {
    if (!renomeando || !renomeando.nome.trim() || renomearGrupo.isPending) return;
    renomearGrupo.mutate(renomeando, { onSuccess: () => setRenomeando(null) });
  };

  const adicionar = (grupoId: string) => {
    const marca = marcaSel[grupoId] ?? "";
    const modelo = modeloSel[grupoId] ?? "";
    if (!marca || !modelo || adicionarModelo.isPending) return;
    adicionarModelo.mutate(
      { grupoId, marca, modelo },
      {
        onSuccess: () => {
          setMarcaSel((p) => ({ ...p, [grupoId]: "" }));
          setModeloSel((p) => ({ ...p, [grupoId]: "" }));
        },
      },
    );
  };

  const confirmar = () => {
    if (!confirmacao) return;
    if (confirmacao.alvo === "grupo") excluirGrupo.mutate(confirmacao.id);
    else removerModelo.mutate(confirmacao.id);
    setConfirmacao(null);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-blue-600" />
              Minha compatibilidade · {NOME_ABA[tipo]}
            </DialogTitle>
            <DialogDescription>
              Grupos que só a sua loja vê (você e seus funcionários). Os dados oficiais do MecApp não mudam.
            </DialogDescription>
          </DialogHeader>

          {/* Novo grupo */}
          <div className="space-y-2 rounded-xl border p-3">
            <Label htmlFor="compat-loja-novo-grupo" className="text-xs font-semibold">
              Nome do grupo
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="compat-loja-novo-grupo"
                placeholder={EXEMPLO_GRUPO[tipo]}
                value={nomeNovo}
                maxLength={MAX_NOME_GRUPO}
                onChange={(e) => setNomeNovo(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && criar()}
                disabled={limiteGrupos}
              />
              <Button
                type="button"
                className="h-10 shrink-0"
                onClick={criar}
                disabled={!nomeNovo.trim() || limiteGrupos || criarGrupo.isPending}
              >
                {criarGrupo.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                Criar grupo
              </Button>
            </div>
            {limiteGrupos && (
              <p className="text-xs font-medium text-destructive">
                Limite de {LIMITE_GRUPOS_LOJA} grupos (Películas e Vidros juntos). Exclua um grupo para criar outro.
              </p>
            )}
          </div>

          {/* Meus grupos */}
          <div className="space-y-2">
            <p className="text-sm font-semibold">
              Meus grupos de {NOME_ABA[tipo].toLowerCase()} ({meusGrupos.length})
            </p>

            {loja.isLoading && (
              <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Carregando...
              </div>
            )}

            {!loja.isLoading && loja.isError && (
              <p className="py-2 text-sm text-destructive">Não foi possível carregar os grupos da loja. Tente novamente.</p>
            )}

            {!loja.isLoading && !loja.isError && meusGrupos.length === 0 && (
              <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                Nenhum grupo ainda. Crie o primeiro acima e adicione os modelos que usam a mesma{" "}
                {tipo === "vidro" ? "peça de vidro" : "película"}.
              </p>
            )}

            {meusGrupos.length > 0 && (
              <Accordion type="single" collapsible value={aberto} onValueChange={setAberto} className="space-y-2">
                {meusGrupos.map((grupo) => {
                  const cheio = grupo.modelos.length >= LIMITE_MODELOS_POR_GRUPO;
                  const marca = marcaSel[grupo.id] ?? "";
                  const modelo = modeloSel[grupo.id] ?? "";
                  const repetido = !!marca && !!modelo && modeloJaNoGrupo(grupo, marca, modelo);
                  const longo = marca.trim().length > MAX_MARCA_MODELO || modelo.trim().length > MAX_MARCA_MODELO;
                  const editandoEste = renomeando?.id === grupo.id;

                  return (
                    <AccordionItem key={grupo.id} value={grupo.id} className="rounded-xl border bg-card px-3">
                      {editandoEste ? (
                        <div className="flex flex-col gap-2 py-3 sm:flex-row">
                          <Input
                            aria-label="Novo nome do grupo"
                            value={renomeando.nome}
                            maxLength={MAX_NOME_GRUPO}
                            onChange={(e) => setRenomeando({ id: grupo.id, nome: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") salvarNome();
                              if (e.key === "Escape") setRenomeando(null);
                            }}
                            autoFocus
                          />
                          <div className="flex gap-2">
                            <Button type="button" variant="outline" className="h-10 flex-1" onClick={() => setRenomeando(null)}>
                              Cancelar
                            </Button>
                            <Button
                              type="button"
                              className="h-10 flex-1"
                              onClick={salvarNome}
                              disabled={!renomeando.nome.trim() || renomearGrupo.isPending}
                            >
                              {renomearGrupo.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                              Salvar
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          <AccordionTrigger className="min-w-0 flex-1 py-3 hover:no-underline">
                            <div className="flex min-w-0 items-center gap-2 text-left">
                              <span className="truncate font-semibold">{grupo.nome}</span>
                              <Badge variant="outline" className="shrink-0">
                                {grupo.modelos.length}/{LIMITE_MODELOS_POR_GRUPO}
                              </Badge>
                            </div>
                          </AccordionTrigger>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 shrink-0"
                            aria-label={`Renomear ${grupo.nome}`}
                            onClick={() => setRenomeando({ id: grupo.id, nome: grupo.nome })}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            aria-label={`Excluir ${grupo.nome}`}
                            onClick={() => setConfirmacao({ alvo: "grupo", id: grupo.id, nome: grupo.nome })}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      )}

                      <AccordionContent className="space-y-3 pb-3">
                        {grupo.modelos.length === 0 ? (
                          <p className="text-sm text-muted-foreground">Nenhum modelo neste grupo ainda.</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {grupo.modelos.map((m) => (
                              <Badge key={m.id} variant="outline" className="gap-1.5 py-1 pl-3 pr-1.5">
                                {m.marca} {m.modelo}
                                <button
                                  type="button"
                                  onClick={() => setConfirmacao({ alvo: "modelo", id: m.id, nome: `${m.marca} ${m.modelo}` })}
                                  className="h-5 w-5 rounded-full p-0.5 hover:bg-destructive/10 hover:text-destructive"
                                  aria-label={`Remover ${m.marca} ${m.modelo}`}
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </Badge>
                            ))}
                          </div>
                        )}

                        {cheio ? (
                          <p className="border-t pt-3 text-xs font-medium text-destructive">
                            Limite de {LIMITE_MODELOS_POR_GRUPO} modelos por grupo.
                          </p>
                        ) : (
                          <div className="space-y-1 border-t pt-3">
                            <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-end">
                              <div className="min-w-0 flex-1">
                                <SeletorMarcaModeloDados
                                  opcoes={opcoes}
                                  permitirNovo
                                  marca={marca}
                                  modelo={modelo}
                                  onChangeMarca={(v) => setMarcaSel((p) => ({ ...p, [grupo.id]: v }))}
                                  onChangeModelo={(v) => setModeloSel((p) => ({ ...p, [grupo.id]: v }))}
                                />
                              </div>
                              <Button
                                type="button"
                                className="h-10 shrink-0"
                                onClick={() => adicionar(grupo.id)}
                                disabled={!marca || !modelo || repetido || longo || adicionarModelo.isPending}
                              >
                                {adicionarModelo.isPending ? (
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                  <Plus className="mr-2 h-4 w-4" />
                                )}
                                Adicionar
                              </Button>
                            </div>
                            {repetido && <p className="text-xs text-muted-foreground">Esse modelo já está neste grupo.</p>}
                            {longo && (
                              <p className="text-xs text-destructive">
                                Marca e modelo podem ter no máximo {MAX_MARCA_MODELO} caracteres cada.
                              </p>
                            )}
                          </div>
                        )}
                      </AccordionContent>
                    </AccordionItem>
                  );
                })}
              </Accordion>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirmacao} onOpenChange={(v) => !v && setConfirmacao(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-destructive" />
              {confirmacao?.alvo === "grupo" ? `Excluir o grupo "${confirmacao.nome}"?` : `Remover ${confirmacao?.nome ?? ""}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmacao?.alvo === "grupo"
                ? "Todos os modelos deste grupo também saem. Isso vale só para a sua loja e não pode ser desfeito."
                : "O modelo sai deste grupo da sua loja. Os dados oficiais não mudam."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={confirmar}
            >
              {confirmacao?.alvo === "grupo" ? "Excluir" : "Remover"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * Botão "Adicionar compatibilidade" + diálogo, para a aba atual. Só aparece
 * para o DONO da loja e depois que as tabelas da loja existem no banco
 * (antes do SQL e para funcionário: não renderiza nada).
 */
export function AdicionarCompatibilidadeLoja({ tipo, className }: { tipo: TipoCompatibilidade; className?: string }) {
  const { t } = useTranslation("comum");
  const { podeEditar } = useCompatibilidadeLoja();
  const [aberto, setAberto] = useState(false);

  if (!podeEditar) return null;

  return (
    <>
      <Button type="button" variant="outline" className={cn("h-11 gap-2 rounded-xl", className)} onClick={() => setAberto(true)}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        {t("compatibilidade.adicionarCompatibilidade")}
      </Button>
      {aberto && <DialogCompatibilidadeLoja tipo={tipo} open={aberto} onOpenChange={setAberto} />}
    </>
  );
}
