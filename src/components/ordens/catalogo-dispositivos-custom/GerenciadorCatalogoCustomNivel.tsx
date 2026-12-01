import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Plus, Pencil, Trash2, Check, X, Merge, EyeOff, Eye, Search, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  useCatalogoDispositivosCustom,
  NivelCatalogoCustom,
  RegistroCatalogoCustom,
} from "@/hooks/useCatalogoDispositivosCustom";
import { useCatalogoDispositivosOcultos, type ItemCatalogo } from "@/hooks/useCatalogoDispositivosOcultos";
import {
  casaBusca,
  nomeExisteNaLista,
  ocultoDiretamente,
  paiQueOculta,
  tiposVisiveisRestantes,
  type TipoOpcao,
} from "@/lib/ordemServico/catalogoOcultos";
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
import { MesclarCatalogoCustomDialog } from "./MesclarCatalogoCustomDialog";

interface GerenciadorCatalogoCustomNivelProps {
  nivel: NivelCatalogoCustom;
  /**
   * Itens do catálogo FIXO neste escopo (value = o que fica salvo na OS; label =
   * o que aparece). Listados para mostrar/ocultar e para avisar de duplicata.
   */
  itensFixos: readonly TipoOpcao[];
  escopo?: { tipoValor?: string; marcaNome?: string };
  placeholder: string;
  /** Nível "tipo": TODOS os tipos (fixos + da loja), para nunca ocultar o último visível. */
  todosTipos?: readonly string[];
}

interface ItemLista {
  key: string;
  nome: string;
  rotulo: string;
  registro?: RegistroCatalogoCustom;
}

/** A partir daqui a lista ganha busca. */
const MIN_ITENS_BUSCA = 8;

/**
 * Uma aba do Catálogo de Dispositivos num escopo (tipo; ou tipo + marca):
 * cadastra/edita/exclui os itens da loja e, para TODOS os itens (fixos e da
 * loja), liga/desliga "Mostrar na criação de OS". Ocultar não apaga nada.
 */
export function GerenciadorCatalogoCustomNivel({ nivel, itensFixos, escopo, placeholder, todosTipos = [] }: GerenciadorCatalogoCustomNivelProps) {
  const { t } = useTranslation("servicos");
  const {
    registros,
    loading,
    criar,
    atualizar,
    excluir,
    verificarUso,
    detectarGruposSimilares,
    mesclarRegistros,
  } = useCatalogoDispositivosCustom();
  const ocultos = useCatalogoDispositivosOcultos();

  const [novoNome, setNovoNome] = useState("");
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [editandoNome, setEditandoNome] = useState("");
  const [excluindoId, setExcluindoId] = useState<string | null>(null);
  const [mesclarAberto, setMesclarAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [confirmarOcultar, setConfirmarOcultar] = useState<ItemLista[] | null>(null);

  const tipoValor = escopo?.tipoValor;
  const marcaNome = escopo?.marcaNome;
  const escopoItem = useMemo(() => ({ tipoValor, marcaNome }), [tipoValor, marcaNome]);

  const registrosDoEscopo = useMemo(
    () =>
      registros.filter((r) => {
        if (r.nivel !== nivel) return false;
        if (nivel !== "tipo" && r.tipo_valor !== tipoValor) return false;
        if ((nivel === "modelo" || nivel === "cor") && r.marca_nome !== marcaNome) return false;
        return true;
      }),
    [registros, nivel, tipoValor, marcaNome],
  );

  const gruposDuplicados = useMemo(
    () => detectarGruposSimilares(nivel, escopoItem),
    [detectarGruposSimilares, nivel, escopoItem],
  );

  // Fixos primeiro (ordem do catálogo), depois os da loja.
  const itens = useMemo<ItemLista[]>(
    () => [
      ...itensFixos.map((f) => ({ key: `f:${f.value}`, nome: f.value, rotulo: f.label })),
      ...registrosDoEscopo.map((r) => ({ key: `c:${r.id}`, nome: r.nome, rotulo: r.nome, registro: r })),
    ],
    [itensFixos, registrosDoEscopo],
  );
  const itensFiltrados = useMemo(
    () => (busca.trim() ? itens.filter((i) => casaBusca(i.rotulo, busca) || casaBusca(i.nome, busca)) : itens),
    [itens, busca],
  );

  const conjunto = ocultos.conjunto;
  const estaOculto = (i: ItemLista) => ocultoDiretamente(conjunto, nivel, i.nome, escopoItem);
  const totalOcultos = itens.filter(estaOculto).length;
  const visiveisNaBusca = itensFiltrados.filter((i) => !estaOculto(i));
  const ocultosNaBusca = itensFiltrados.filter(estaOculto);
  const comBusca = busca.trim().length > 0;
  const pai = paiQueOculta(conjunto, nivel, escopoItem);
  const podeAlternar = ocultos.podeGerenciar;

  const avisoControles = ocultos.carregando
    ? null
    : !ocultos.tabelaDisponivel
      ? t("catalogoDispositivos.ocultar.tabelaIndisponivel")
      : ocultos.falhouLeitura
        ? t("catalogoDispositivos.ocultar.falhaLeitura")
        : !ocultos.ehDono
          ? t("catalogoDispositivos.ocultar.soDono")
          : null;

  const paraItem = (i: ItemLista): ItemCatalogo => ({ nivel, nome: i.nome, escopo: escopoItem });

  /** Tipo: a criação de OS precisa de pelo menos um visível (o Tipo não tem "digitar à mão"). */
  const deixariaSemTipo = (aOcultar: ItemLista[]) =>
    nivel === "tipo" && tiposVisiveisRestantes(todosTipos, conjunto, aOcultar.map((i) => i.nome)) === 0;

  const ocultarItens = async (lista: ItemLista[]) => {
    if (lista.length === 0) return;
    if (deixariaSemTipo(lista)) {
      toast.error(t("catalogoDispositivos.ocultar.ultimoTipo"));
      return;
    }
    try {
      await ocultos.ocultar(lista.map(paraItem));
    } catch (e) {
      console.error("Erro ao ocultar itens do catálogo:", e);
      toast.error(t("catalogoDispositivos.ocultar.erroSalvar"));
    }
  };

  const mostrarItens = async (lista: ItemLista[]) => {
    if (lista.length === 0) return;
    try {
      await ocultos.mostrar(lista.map(paraItem));
    } catch (e) {
      console.error("Erro ao mostrar itens do catálogo:", e);
      toast.error(t("catalogoDispositivos.ocultar.erroSalvar"));
    }
  };

  const alternar = (i: ItemLista, mostrar: boolean) => (mostrar ? mostrarItens([i]) : ocultarItens([i]));

  const nomesExistentes = (excetoId?: string) => [
    ...itensFixos.map((f) => f.value),
    ...registrosDoEscopo.filter((r) => r.id !== excetoId).map((r) => r.nome),
  ];

  const jaExisteFixo = (nome: string) => {
    const n = nome.trim().toLowerCase();
    return itensFixos.some((f) => f.label.toLowerCase() === n || f.value.toLowerCase() === n);
  };

  const handleCriar = async () => {
    if (!novoNome.trim()) return;
    const criado = await criar(nivel, novoNome.trim(), escopoItem);
    setNovoNome("");
    // Criar com o nome de um oculto = quer usar: volta a aparecer (e avisa).
    if (criado && (await ocultos.reexibirSeOculto({ nivel, nome: criado.nome, escopo: escopoItem }))) {
      toast.info(t("catalogoDispositivos.ocultar.reexibido", { nome: criado.nome }));
    }
  };

  const handleAtualizar = async () => {
    if (!editandoId || !editandoNome.trim()) return;
    const registro = registrosDoEscopo.find((r) => r.id === editandoId);
    const novo = editandoNome.trim();
    const ok = await atualizar(editandoId, novo);
    if (ok && registro && registro.nome !== novo) {
      await ocultos.aoRenomear(nivel, registro.nome, novo, escopoItem, nomeExisteNaLista(nomesExistentes(registro.id), registro.nome));
    }
    setEditandoId(null);
    setEditandoNome("");
  };

  const handleExcluir = async () => {
    if (!excluindoId) return;
    const registro = registrosDoEscopo.find((r) => r.id === excluindoId);
    const ok = await excluir(excluindoId);
    if (ok && registro) {
      await ocultos.limparOrfas({ nivel, nome: registro.nome, escopo: escopoItem }, nomeExisteNaLista(nomesExistentes(registro.id), registro.nome));
    }
    setExcluindoId(null);
  };

  const nomePai = pai === "tipo" ? tipoValor : marcaNome;

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Input
          placeholder={placeholder}
          value={novoNome}
          onChange={(e) => setNovoNome(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleCriar()}
          className="h-11 sm:h-10 min-w-0"
        />
        <Button onClick={handleCriar} disabled={!novoNome.trim()} className="h-11 sm:h-10 shrink-0">
          <Plus className="h-4 w-4 mr-1" />
          {t("catalogoDispositivos.adicionar")}
        </Button>
      </div>
      {novoNome.trim() && jaExisteFixo(novoNome) && (
        <p className="text-xs text-muted-foreground">{t("catalogoDispositivos.jaExisteFixo")}</p>
      )}

      {gruposDuplicados.length > 0 && (
        <Button variant="outline" size="sm" className="h-11 sm:h-9" onClick={() => setMesclarAberto(true)}>
          <Merge className="h-4 w-4 mr-1.5" />
          {t("catalogoDispositivos.mesclarDuplicados", { n: gruposDuplicados.length })}
        </Button>
      )}

      <p className="flex gap-2 text-xs text-muted-foreground">
        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden />
        <span>{t("catalogoDispositivos.ocultar.ajuda")}</span>
      </p>

      {avisoControles && (
        <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground" data-aviso-ocultar>
          {avisoControles}
        </p>
      )}

      {pai && nomePai && (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200" data-aviso-pai-oculto>
          {t(pai === "tipo" ? "catalogoDispositivos.ocultar.paiTipoOculto" : "catalogoDispositivos.ocultar.paiMarcaOculta", { nome: nomePai })}
        </p>
      )}

      {loading && itens.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("catalogoDispositivos.carregando")}</p>
      ) : itens.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground" data-lista-vazia>
          {t("catalogoDispositivos.ocultar.vazio")}
        </p>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {itens.length >= MIN_ITENS_BUSCA && (
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  type="search"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder={t("catalogoDispositivos.ocultar.buscar")}
                  aria-label={t("catalogoDispositivos.ocultar.buscarRotulo")}
                  className="h-11 sm:h-9 pl-9"
                  data-busca-catalogo
                />
              </div>
            )}
            <span className="text-xs text-muted-foreground tabular-nums" data-contador-ocultos aria-live="polite">
              {t("catalogoDispositivos.ocultar.contador", { count: totalOcultos, total: itens.length })}
            </span>
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-11 sm:h-9"
                disabled={!podeAlternar || visiveisNaBusca.length === 0}
                onClick={() => setConfirmarOcultar(visiveisNaBusca)}
                data-ocultar-todos
              >
                <EyeOff className="h-4 w-4 mr-1.5" aria-hidden />
                {comBusca
                  ? t("catalogoDispositivos.ocultar.ocultarEncontrados", { n: visiveisNaBusca.length })
                  : t("catalogoDispositivos.ocultar.ocultarTodos")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-11 sm:h-9"
                disabled={!podeAlternar || ocultosNaBusca.length === 0}
                onClick={() => void mostrarItens(ocultosNaBusca)}
                data-mostrar-todos
              >
                <Eye className="h-4 w-4 mr-1.5" aria-hidden />
                {comBusca
                  ? t("catalogoDispositivos.ocultar.mostrarEncontrados", { n: ocultosNaBusca.length })
                  : t("catalogoDispositivos.ocultar.mostrarTodos")}
              </Button>
            </div>
          </div>

          {itensFiltrados.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("catalogoDispositivos.ocultar.nadaNaBusca", { busca: busca.trim() })}</p>
          ) : (
            <ul className="divide-y rounded-md border" data-lista-catalogo>
              {itensFiltrados.map((i) => {
                const oculto = estaOculto(i);
                const r = i.registro;
                const rotuloSwitch = t("catalogoDispositivos.ocultar.rotuloSwitch", { nome: i.rotulo });
                return (
                  <li
                    key={i.key}
                    className={cn("flex min-h-11 items-center gap-1 pl-3 pr-1", oculto && "bg-muted/40")}
                    data-item-catalogo={i.rotulo}
                    data-oculto={oculto ? "1" : "0"}
                  >
                    {r && editandoId === r.id ? (
                      <div className="flex flex-1 items-center gap-1 py-1">
                        <Input
                          value={editandoNome}
                          onChange={(e) => setEditandoNome(e.target.value)}
                          onKeyDown={(e) => e.key === "Enter" && handleAtualizar()}
                          className="h-11 sm:h-8 min-w-0"
                          autoFocus
                        />
                        <Button size="icon" variant="ghost" className="h-11 w-11 sm:h-8 sm:w-8 shrink-0" onClick={handleAtualizar} aria-label={t("catalogoDispositivos.salvarEdicao")}>
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-11 w-11 sm:h-8 sm:w-8 shrink-0"
                          onClick={() => { setEditandoId(null); setEditandoNome(""); }}
                          aria-label={t("catalogoDispositivos.cancelarEdicao")}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 py-2", oculto && "opacity-60")}>
                          <span className={cn("truncate text-sm", oculto ? "line-through decoration-muted-foreground/60" : "font-medium")}>
                            {i.rotulo}
                          </span>
                          {r && (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                              {t("catalogoDispositivos.personalizado")}
                            </span>
                          )}
                          {oculto && (
                            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                              <EyeOff className="h-3 w-3" aria-hidden />
                              {t("catalogoDispositivos.ocultar.oculto")}
                            </span>
                          )}
                        </div>
                        {/* label = área de toque de 44 px em volta do switch */}
                        <label className={cn("flex h-11 w-12 shrink-0 items-center justify-center sm:h-9", podeAlternar && "cursor-pointer")} title={rotuloSwitch}>
                          <Switch
                            checked={!oculto}
                            disabled={!podeAlternar}
                            onCheckedChange={(v) => void alternar(i, v)}
                            aria-label={rotuloSwitch}
                          />
                        </label>
                        {r && (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-11 w-11 sm:h-8 sm:w-8 shrink-0"
                              onClick={() => { setEditandoId(r.id); setEditandoNome(r.nome); }}
                              aria-label={t("catalogoDispositivos.editar", { nome: r.nome })}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-11 w-11 sm:h-8 sm:w-8 shrink-0 text-destructive"
                              onClick={() => setExcluindoId(r.id)}
                              aria-label={t("catalogoDispositivos.excluir", { nome: r.nome })}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <AlertDialog open={!!confirmarOcultar} onOpenChange={(open) => !open && setConfirmarOcultar(null)}>
        <AlertDialogContent data-confirmar-ocultar>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("catalogoDispositivos.ocultar.confirmarTitulo", { n: confirmarOcultar?.length ?? 0 })}</AlertDialogTitle>
            <AlertDialogDescription>{t("catalogoDispositivos.ocultar.confirmarTexto")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("catalogoDispositivos.cancelar")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const lista = confirmarOcultar ?? [];
                setConfirmarOcultar(null);
                void ocultarItens(lista);
              }}
            >
              {t("catalogoDispositivos.ocultar.confirmar")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!excluindoId} onOpenChange={(open) => !open && setExcluindoId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("catalogoDispositivos.excluirTitulo")}</AlertDialogTitle>
            <AlertDialogDescription>{t("catalogoDispositivos.excluirTexto")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("catalogoDispositivos.cancelar")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleExcluir}>{t("catalogoDispositivos.confirmarExcluir")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <MesclarCatalogoCustomDialog
        open={mesclarAberto}
        onOpenChange={setMesclarAberto}
        grupos={gruposDuplicados}
        verificarUso={verificarUso}
        onConfirm={async (merges) => {
          // Mesclar não deixa ocultação órfã: os duplicados têm o mesmo nome normalizado
          // do sobrevivente, e a chave da ocultação usa a mesma normalização (e mais: sem acento).
          for (const m of merges) {
            await mesclarRegistros(nivel, m.sobreviventeId, m.duplicadosIds, escopoItem);
          }
        }}
      />
    </div>
  );
}
