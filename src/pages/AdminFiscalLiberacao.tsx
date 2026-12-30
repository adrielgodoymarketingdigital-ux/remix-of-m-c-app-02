import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Search, ShieldAlert } from "lucide-react";
import { BotaoBloquearFiscal, CardAcessoPorPlano, CardCapacidade, CardPedidosProducao, SeloBloqueado } from "@/components/admin/PainelFiscalSimples";
import { PainelProducaoFiscal } from "@/components/admin/PainelProducaoFiscal";
import { AppLayout } from "@/components/layout/AppLayout";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { useIsAdminMecApp } from "@/hooks/useCompatibilidadePelicula";
import { useAdminFiscalLiberacao, useBuscaLojaFiscal } from "@/hooks/useAdminFiscalLiberacao";
import { avisoLimiteProprio, descreverEvento, lojasComLimiteProprio, PALAVRA_LIGAR, podeLigar, resumoFranquia, validarLimite } from "@/lib/fiscal/painelAdminFiscal";
import { nivelUso } from "@/lib/fiscal/usoNotas";
import { cn } from "@/lib/utils";

type Painel = ReturnType<typeof useAdminFiscalLiberacao>;

const dataHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—";

const nomeLoja = (nome: string | null) => nome ?? "(loja sem nome)";

function erroToast(err: unknown) {
  toast.error(err instanceof Error ? err.message : "Não foi possível gravar.");
}

/** Caixa "Sem limite" ao lado do campo do número. */
function CaixaSemLimite({ id, marcada, onMudar }: { id: string; marcada: boolean; onMudar: (v: boolean) => void }) {
  return (
    <div className="flex h-10 items-center gap-2">
      <Checkbox id={id} checked={marcada} onCheckedChange={(v) => onMudar(v === true)} />
      <Label htmlFor={id} className="cursor-pointer whitespace-nowrap">Sem limite</Label>
    </div>
  );
}

function ConfirmarSemLimite({ aberto, titulo, children, ocupado, onCancelar, onConfirmar }: {
  aberto: boolean; titulo: string; children: React.ReactNode; ocupado: boolean; onCancelar: () => void; onConfirmar: () => void;
}) {
  return (
    <AlertDialog open={aberto} onOpenChange={(o) => { if (!o) onCancelar(); }}>
      <AlertDialogContent data-testid="confirmar-sem-limite">
        <AlertDialogHeader>
          <AlertDialogTitle>{titulo}</AlertDialogTitle>
          <AlertDialogDescription asChild><div className="space-y-2">{children}</div></AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <Button type="button" disabled={ocupado} onClick={onConfirmar}>Deixar sem limite</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const AVISO_CUSTO = "Nenhuma nota será bloqueada por quantidade. O que passar da franquia da Spedy é cobrado do MecApp.";

/**
 * Admin › Fiscal: liberação (Parte D, D7). Só o admin do MecApp; o banco recusa
 * os demais. A tela não liga nada sozinha: toda gravação é um clique do admin,
 * e ligar a chave geral exige digitar LIGAR.
 */
export default function AdminFiscalLiberacao() {
  const { data: isAdmin, isLoading } = useIsAdminMecApp();
  const painel = useAdminFiscalLiberacao(isAdmin === true);

  if (!isLoading && !isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <AppLayout>
      <main className="flex-1 overflow-auto p-4 sm:p-6">
        <div className="mx-auto max-w-5xl space-y-5">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">Fiscal: liberação para lojistas</h1>
            <p className="text-sm text-muted-foreground">
              Quem usa o fiscal em teste (homologação) e quem pode emitir nota REAL (produção). São liberações separadas.
            </p>
          </div>
          <CardPedidosProducao painel={painel} />
          <CardAcessoPorPlano painel={painel} />
          <CardUso painel={painel} />
          <CardCapacidade painel={painel} />
          <CardChaveGeral painel={painel} />
          <CardLojas painel={painel} />
          <CardBusca painel={painel} />
          <PainelProducaoFiscal painel={painel} />
          <CardHistorico painel={painel} />
        </div>
      </main>
    </AppLayout>
  );
}

function CardChaveGeral({ painel }: { painel: Painel }) {
  const { estado, definirGlobal, definirLimitePadrao, definirSemLimite } = painel;
  const [ligando, setLigando] = useState(false);
  const [desligando, setDesligando] = useState(false);
  const [palavra, setPalavra] = useState("");
  const [padrao, setPadrao] = useState("");
  const [semLimite, setSemLimite] = useState(false);
  const [confirmandoSemLimite, setConfirmandoSemLimite] = useState(false);
  const e = estado.data;
  const avisoProprio = avisoLimiteProprio(lojasComLimiteProprio(painel.lojas.data ?? []));

  useEffect(() => {
    if (!e) return;
    setPadrao(String(e.limite_padrao));
    setSemLimite(e.sem_limite_padrao);
  }, [e]);

  const confirmar = (ligada: boolean) =>
    definirGlobal.mutate(ligada, {
      onSuccess: () => toast.success(ligada ? "Chave geral ligada." : "Chave geral desligada."),
      onError: erroToast,
      onSettled: () => {
        setLigando(false);
        setDesligando(false);
        setPalavra("");
      },
    });

  const salvarPadrao = () => {
    if (semLimite) {
      if (e?.sem_limite_padrao) return toast.info("O padrão já está sem limite.");
      return setConfirmandoSemLimite(true);
    }
    const v = validarLimite(padrao, false);
    if ("erro" in v) return toast.error(v.erro);
    if (v.valor === null) return toast.error("Informe um número.");
    definirLimitePadrao.mutate(v.valor, { onSuccess: () => toast.success("Limite padrão salvo."), onError: erroToast });
  };

  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="text-lg">Chave geral</CardTitle>
        <CardDescription>Exceção: ligada, todo dono de loja vê e usa o fiscal em teste, em qualquer plano. O normal é usar o acesso pelo plano.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {estado.isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : estado.isError || !e ? (
          <p className="text-sm text-destructive">Não foi possível ler a chave geral.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Switch
                checked={e.ligada}
                disabled={definirGlobal.isPending}
                onCheckedChange={(v) => (v ? setLigando(true) : setDesligando(true))}
                aria-label="Chave geral do fiscal"
                data-testid="chave-geral-fiscal"
              />
              <Badge variant={e.ligada ? "destructive" : "secondary"}>{e.ligada ? "LIGADA" : "Desligada"}</Badge>
              <span className="text-sm text-muted-foreground">
                Última mudança: {dataHora(e.alterado_em)}
                {e.alterado_por_email ? ` por ${e.alterado_por_email}` : ""}
              </span>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label htmlFor="limite-padrao">Limite padrão (notas por mês, por loja)</Label>
                <Input id="limite-padrao" inputMode="numeric" className="w-32" disabled={semLimite} value={padrao} onChange={(ev) => setPadrao(ev.target.value)} />
              </div>
              <CaixaSemLimite id="sem-limite-padrao" marcada={semLimite} onMudar={setSemLimite} />
              <Button type="button" variant="outline" className="h-10" disabled={definirLimitePadrao.isPending || definirSemLimite.isPending} onClick={salvarPadrao}>
                Salvar padrão
              </Button>
            </div>
            <p className="text-sm text-muted-foreground" data-testid="limite-padrao-atual">
              Hoje: {e.sem_limite_padrao ? "sem limite" : `${e.limite_padrao} notas por mês`}.
              {e.sem_limite_padrao && avisoProprio ? ` ${avisoProprio}` : ""}
            </p>
          </>
        )}
      </CardContent>

      <ConfirmarSemLimite
        aberto={confirmandoSemLimite}
        titulo="Deixar TODAS as lojas sem limite de notas?"
        ocupado={definirSemLimite.isPending}
        onCancelar={() => { setConfirmandoSemLimite(false); setSemLimite(e?.sem_limite_padrao ?? false); }}
        onConfirmar={() => definirSemLimite.mutate(null, {
          onSuccess: () => { toast.success("Padrão: sem limite."); setConfirmandoSemLimite(false); },
          onError: erroToast,
        })}
      >
        <p>{AVISO_CUSTO}</p>
        {avisoProprio && <p>{avisoProprio}</p>}
      </ConfirmarSemLimite>

      <AlertDialog open={ligando} onOpenChange={(o) => { if (!o) { setLigando(false); setPalavra(""); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ligar o fiscal para TODOS os lojistas?</AlertDialogTitle>
            <AlertDialogDescription>
              Todo dono de loja passa a ver a tela Fiscal e a emitir notas de teste. Para confirmar, digite {PALAVRA_LIGAR}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={palavra} onChange={(ev) => setPalavra(ev.target.value)} placeholder={PALAVRA_LIGAR} autoComplete="off" data-testid="confirmar-ligar" />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={!podeLigar(palavra) || definirGlobal.isPending}
              onClick={() => confirmar(true)}
            >
              Ligar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={desligando} onOpenChange={setDesligando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desligar a chave geral?</AlertDialogTitle>
            <AlertDialogDescription>
              Os lojistas deixam de ver o fiscal, menos as lojas liberadas uma a uma.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirmar(false)}>Desligar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function CardUso({ painel }: { painel: Painel }) {
  const usos = painel.uso.data ?? [];
  const r = resumoFranquia(usos, painel.capacidade.data?.franquia);
  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="text-lg">Uso do mês (produção)</CardTitle>
        <CardDescription>Notas de produção enviadas ao emissor neste mês, horário de Brasília.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {painel.uso.isError ? (
          <p className="text-sm text-destructive">Não foi possível ler o uso.</p>
        ) : (
          <>
            <div className="space-y-1">
              <div className="flex justify-between text-sm">
                <span>Todas as lojas</span>
                <span className="font-semibold">{r.total} de {r.franquia.toLocaleString("pt-BR")} ({r.percentual}%)</span>
              </div>
              <Progress value={Math.min(r.percentual, 100)} />
            </div>
            {r.nivel !== "normal" && (
              <Alert variant={r.nivel === "limite" ? "destructive" : "default"} className={cn(r.nivel === "atencao" && "border-amber-400 bg-amber-50 text-amber-900")}>
                {r.nivel === "limite" ? <ShieldAlert className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                <AlertTitle>{r.nivel === "limite" ? "Franquia da Spedy esgotada" : "Perto da franquia da Spedy"}</AlertTitle>
                <AlertDescription>
                  {r.total} de {r.franquia.toLocaleString("pt-BR")} notas este mês. Acima da franquia, a Spedy cobra à parte.
                </AlertDescription>
              </Alert>
            )}
            <ul className="divide-y text-sm">
              {usos.filter((u) => u.usadas > 0).map((u) => (
                <li key={u.user_id} className="flex justify-between py-1.5">
                  <span>{nomeLoja(u.nome_loja)}</span>
                  <span className={cn(nivelUso({ ...u, semLimite: u.sem_limite }) === "limite" && "font-semibold text-destructive", nivelUso({ ...u, semLimite: u.sem_limite }) === "atencao" && "text-amber-600")}>
                    {u.sem_limite ? `${u.usadas} (sem limite)` : `${u.usadas} / ${u.limite}`}
                  </span>
                </li>
              ))}
              {usos.every((u) => u.usadas === 0) && <li className="py-1.5 text-muted-foreground">Nenhuma nota de produção este mês.</li>}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function LinhaLoja({ painel, loja }: { painel: Painel; loja: NonNullable<Painel["lojas"]["data"]>[number] }) {
  const [obs, setObs] = useState(loja.observacao ?? "");
  const [limite, setLimite] = useState(loja.limite_notas_mes === null ? "" : String(loja.limite_notas_mes));
  const [semLimite, setSemLimite] = useState(loja.sem_limite);
  const [confirmando, setConfirmando] = useState(false);
  const ocupado = painel.liberarLoja.isPending || painel.definirLimite.isPending || painel.definirSemLimite.isPending;

  const liberar = (liberada: boolean) =>
    painel.liberarLoja.mutate(
      { userId: loja.user_id, liberada, observacao: obs.trim() || null },
      { onSuccess: () => toast.success(liberada ? "Loja liberada." : "Liberação removida."), onError: erroToast },
    );
  const salvarLimite = () => {
    if (semLimite) {
      if (loja.sem_limite) return toast.info("Esta loja já está sem limite.");
      return setConfirmando(true);
    }
    const v = validarLimite(limite, true);
    if ("erro" in v) return toast.error(v.erro);
    painel.definirLimite.mutate({ userId: loja.user_id, limite: v.valor }, { onSuccess: () => toast.success("Limite salvo."), onError: erroToast });
  };

  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{nomeLoja(loja.nome_loja)}</span>
        <Badge variant={loja.liberada ? "default" : "secondary"}>{loja.liberada ? "Liberada" : "Não liberada"}</Badge>
        <SeloBloqueado painel={painel} userId={loja.user_id} />
        <span className={cn("text-sm text-muted-foreground", nivelUso({ usadas: loja.usadas_mes, limite: loja.limite_efetivo, semLimite: loja.sem_limite_efetivo }) === "limite" && "font-semibold text-destructive")}>
          {loja.sem_limite_efetivo ? `${loja.usadas_mes} notas este mês, sem limite` : `${loja.usadas_mes} / ${loja.limite_efetivo} notas este mês`}
          {loja.limite_notas_mes === null && !loja.sem_limite ? " (padrão)" : ""}
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1 space-y-1">
          <Label className="text-xs">Observação</Label>
          <Input value={obs} maxLength={300} onChange={(ev) => setObs(ev.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Limite próprio (vazio = padrão)</Label>
          <Input className="w-28" inputMode="numeric" disabled={semLimite} value={semLimite ? "" : limite} onChange={(ev) => setLimite(ev.target.value)} />
        </div>
        <CaixaSemLimite id={`sem-limite-${loja.user_id}`} marcada={semLimite} onMudar={setSemLimite} />
        <Button type="button" variant="outline" className="h-10" disabled={ocupado} onClick={salvarLimite}>Salvar limite</Button>
        {loja.liberada ? (
          <Button type="button" variant="outline" className="h-10 text-destructive" disabled={ocupado} onClick={() => liberar(false)}>Remover</Button>
        ) : (
          <Button type="button" className="h-10" disabled={ocupado} onClick={() => liberar(true)}>Liberar</Button>
        )}
        <BotaoBloquearFiscal painel={painel} loja={loja} />
      </div>
      <ConfirmarSemLimite
        aberto={confirmando}
        titulo={`Deixar ${nomeLoja(loja.nome_loja)} sem limite de notas?`}
        ocupado={ocupado}
        onCancelar={() => { setConfirmando(false); setSemLimite(loja.sem_limite); }}
        onConfirmar={() => painel.definirSemLimite.mutate(loja.user_id, {
          onSuccess: () => { toast.success("Loja sem limite."); setLimite(""); setConfirmando(false); },
          onError: erroToast,
        })}
      >
        <p>{AVISO_CUSTO}</p>
        {loja.limite_notas_mes !== null && <p>O limite próprio de {loja.limite_notas_mes} notas deixa de valer.</p>}
      </ConfirmarSemLimite>
    </li>
  );
}

function CardLojas({ painel }: { painel: Painel }) {
  const lojas = painel.lojas.data ?? [];
  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="text-lg">Lojas na lista</CardTitle>
        <CardDescription>Liberadas uma a uma (piloto) ou com limite próprio.</CardDescription>
      </CardHeader>
      <CardContent>
        {painel.lojas.isError ? (
          <p className="text-sm text-destructive">Não foi possível ler as lojas.</p>
        ) : lojas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma loja na lista.</p>
        ) : (
          <ul className="divide-y">{lojas.map((l) => <LinhaLoja key={l.user_id} painel={painel} loja={l} />)}</ul>
        )}
      </CardContent>
    </Card>
  );
}

function CardBusca({ painel }: { painel: Painel }) {
  const [texto, setTexto] = useState("");
  const [atraso, setAtraso] = useState("");
  const [escolhida, setEscolhida] = useState<{ user_id: string; nome_loja: string | null } | null>(null);
  const [obs, setObs] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setAtraso(texto), 350);
    return () => clearTimeout(t);
  }, [texto]);
  const busca = useBuscaLojaFiscal(atraso, true);
  const naLista = new Set((painel.lojas.data ?? []).map((l) => l.user_id));

  const liberar = () => {
    if (!escolhida) return;
    painel.liberarLoja.mutate(
      { userId: escolhida.user_id, liberada: true, observacao: obs.trim() || null },
      {
        onSuccess: () => toast.success("Loja liberada."),
        onError: erroToast,
        onSettled: () => { setEscolhida(null); setObs(""); },
      },
    );
  };

  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="text-lg">Liberar ou bloquear uma loja</CardTitle>
        <CardDescription>Busque pelo e-mail do dono ou pelo nome da loja (mínimo 3 letras, até 10 resultados).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" value={texto} onChange={(ev) => setTexto(ev.target.value)} placeholder="e-mail ou nome da loja" />
        </div>
        {busca.isFetching && <Loader2 className="h-4 w-4 animate-spin" />}
        {busca.isError && <p className="text-sm text-destructive">Não foi possível buscar.</p>}
        {busca.data && atraso.trim().length >= 3 && (
          <ul className="divide-y text-sm">
            {busca.data.length === 0 && <li className="py-2 text-muted-foreground">Nenhuma loja encontrada.</li>}
            {busca.data.map((r) => (
              <li key={r.user_id} className="flex items-center justify-between gap-2 py-2">
                <span>{nomeLoja(r.nome_loja)}</span>
                {naLista.has(r.user_id) ? (
                  <span className="text-muted-foreground">já na lista</span>
                ) : (
                  <span className="flex flex-wrap justify-end gap-2">
                    <Button type="button" className="h-10" onClick={() => setEscolhida(r)}>Liberar</Button>
                    <BotaoBloquearFiscal painel={painel} loja={r} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <AlertDialog open={escolhida !== null} onOpenChange={(o) => { if (!o) { setEscolhida(null); setObs(""); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Liberar o fiscal para {nomeLoja(escolhida?.nome_loja ?? null)}?</AlertDialogTitle>
            <AlertDialogDescription>O dono da loja passa a ver a tela Fiscal e a emitir notas de teste.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1">
            <Label htmlFor="obs-liberar">Observação (opcional)</Label>
            <Input id="obs-liberar" value={obs} maxLength={300} onChange={(ev) => setObs(ev.target.value)} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={painel.liberarLoja.isPending} onClick={liberar}>Liberar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function CardHistorico({ painel }: { painel: Painel }) {
  const eventos = painel.historico.data ?? [];
  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="text-lg">Histórico</CardTitle>
        <CardDescription>Últimas 40 mudanças.</CardDescription>
      </CardHeader>
      <CardContent>
        {painel.historico.isError ? (
          <p className="text-sm text-destructive">Não foi possível ler o histórico.</p>
        ) : eventos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nada ainda.</p>
        ) : (
          <ul className="divide-y text-sm">
            {eventos.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                <span>
                  {descreverEvento(e)}
                  {e.observacao ? <span className="text-muted-foreground"> — {e.observacao}</span> : null}
                </span>
                <span className="text-muted-foreground">
                  {dataHora(e.feito_em)} · {e.feito_por_email ?? "SQL direto"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
