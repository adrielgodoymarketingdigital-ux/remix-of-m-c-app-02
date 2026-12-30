import { type ReactNode, useEffect, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { useAdminFiscalLiberacao } from "@/hooks/useAdminFiscalLiberacao";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import {
  avisosDoPedido, formatarCnpj, impedeAprovar, marcadosNoPedido, nomesDosTipos, PALAVRA_LIGAR, podeLigar, validarLimite,
} from "@/lib/fiscal/painelAdminFiscal";
import { cn } from "@/lib/utils";

type Painel = ReturnType<typeof useAdminFiscalLiberacao>;
type Pedido = NonNullable<Painel["pedidos"]["data"]>[number];

const erroToast = (err: unknown) => toast.error((err as { message?: string } | null)?.message || "Não foi possível gravar.");
const nomeLoja = (nome: string | null) => nome ?? "(loja sem nome)";
const dataHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "—";
const NOME_PLANO: Record<string, string> = { profissional: "Profissional", ultra: "Ultra" };

// ── Fila de pedidos ──

/** Lojas pedindo nota REAL. Aprovar libera a produção (o dono ainda ativa com o certificado); recusar pede o motivo. */
export function CardPedidosProducao({ painel }: { painel: Painel }) {
  const { pedidos } = painel;
  const todos = pedidos.data ?? [];
  const pendentes = todos.filter((p) => p.status === "pendente");
  const decididos = todos.filter((p) => p.status !== "pendente");
  const [verDecididos, setVerDecididos] = useState(false);

  return (
    <Card className={cn("rounded-2xl", pendentes.length > 0 && "border-primary")} data-testid="fila-pedidos">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          Pedidos de nota REAL
          {pendentes.length > 0 && <Badge data-testid="fila-quantidade">{pendentes.length}</Badge>}
        </CardTitle>
        <CardDescription>A loja já cumpriu os requisitos e emitiu nota de teste. Confira o CNPJ antes de aprovar.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {pedidos.isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : pedidos.isError ? (
          <p className="text-sm text-destructive">Não foi possível ler os pedidos.</p>
        ) : pendentes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum pedido esperando.</p>
        ) : (
          <ul className="divide-y">{pendentes.map((p) => <LinhaPedido key={p.id} painel={painel} pedido={p} />)}</ul>
        )}
        {decididos.length > 0 && (
          <div className="border-t pt-3">
            <Button type="button" variant="ghost" className="h-10 px-2" onClick={() => setVerDecididos((v) => !v)} aria-expanded={verDecididos}>
              {verDecididos ? "Esconder decididos" : `Ver decididos (${decididos.length})`}
            </Button>
            {verDecididos && (
              <ul className="divide-y text-sm" data-testid="pedidos-decididos">
                {decididos.map((p) => (
                  <li key={p.id} className="py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{nomeLoja(p.nome_loja)}</span>
                      <Badge variant={p.status === "aprovado" ? "default" : "secondary"}>{p.status === "aprovado" ? "Aprovado" : "Recusado"}</Badge>
                      <span className="text-muted-foreground">{dataHora(p.decidido_em)}</span>
                    </div>
                    {p.status === "aprovado" && (
                      <p className="text-muted-foreground">
                        Liberado: {[p.aprovado_servico && "serviço", p.aprovado_produtos && "produtos"].filter(Boolean).join(" e ")}
                      </p>
                    )}
                    {p.motivo && <p className="break-words text-muted-foreground">Motivo: {p.motivo}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function LinhaPedido({ painel, pedido: p }: { painel: Painel; pedido: Pedido }) {
  const [dialogo, setDialogo] = useState<"aprovar" | "recusar" | null>(null);
  const [marcados, setMarcados] = useState(() => marcadosNoPedido(p));
  const [motivo, setMotivo] = useState("");
  const { decidirPedido } = painel;
  const impedimento = impedeAprovar(p);
  const avisos = avisosDoPedido(p, dataBrasiliaISO());
  // Produtos sem o serviço liberado: a ativação da loja começa pelo serviço.
  const combinacaoValida = marcados.servico || (marcados.produtos && p.servico_liberado);

  const decidir = (aprovar: boolean) =>
    decidirPedido.mutate(
      { pedidoId: p.id, servico: aprovar && marcados.servico, produtos: aprovar && marcados.produtos, motivo: motivo.trim() || null },
      {
        onSuccess: () => {
          toast.success(aprovar ? `${nomeLoja(p.nome_loja)}: nota real liberada.` : "Pedido recusado.");
          setDialogo(null);
        },
        onError: erroToast,
      },
    );

  return (
    <li className="space-y-2 py-3" data-testid="linha-pedido">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{nomeLoja(p.nome_loja)}</span>
        <Badge variant="outline">{p.plano ? NOME_PLANO[p.plano] ?? p.plano : "Sem plano"}</Badge>
        {p.servico_liberado && <Badge variant="secondary">Já emite serviço</Badge>}
      </div>
      <div className="space-y-0.5 text-sm text-muted-foreground">
        <p>CNPJ: <strong className="text-foreground">{formatarCnpj(p.cnpj)}</strong></p>
        <p>Pediu: {nomesDosTipos(p.tipos)}</p>
        <p>Já testou: {nomesDosTipos(p.testes)}</p>
        <p>Pedido em {dataHora(p.solicitado_em)}</p>
        {avisos.map((a) => <p key={a} className="font-medium text-amber-700 dark:text-amber-400">{a}</p>)}
        {impedimento && <p className="font-semibold text-destructive" data-testid="pedido-impedimento">{impedimento}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="h-10" disabled={!!impedimento || decidirPedido.isPending} onClick={() => setDialogo("aprovar")}>Aprovar</Button>
        <Button type="button" variant="outline" className="h-10 text-destructive" disabled={decidirPedido.isPending} onClick={() => setDialogo("recusar")}>Recusar</Button>
      </div>

      <AlertDialog open={dialogo === "aprovar"} onOpenChange={(o) => { if (!o) setDialogo(null); }}>
        <AlertDialogContent data-testid="dialogo-aprovar">
          <AlertDialogHeader>
            <AlertDialogTitle>Liberar nota REAL para {nomeLoja(p.nome_loja)}?</AlertDialogTitle>
            <AlertDialogDescription>
              Confira se o CNPJ é mesmo desta loja. Ele fica congelado. Depois de liberada, a loja ainda ativa sozinha, com o certificado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="rounded-lg border p-3 text-center text-lg font-semibold">{formatarCnpj(p.cnpj)}</p>
          <div className="space-y-2">
            {!p.servico_liberado && (
              <Marcar marcado={marcados.servico} onMudar={(v) => setMarcados((m) => ({ ...m, servico: v }))} testId="aprovar-servico">
                Nota de serviço (NFS-e)
              </Marcar>
            )}
            {!p.produtos_liberados && (
              <Marcar marcado={marcados.produtos} onMudar={(v) => setMarcados((m) => ({ ...m, produtos: v }))} testId="aprovar-produtos">
                Nota de produtos (NFC-e e NF-e)
              </Marcar>
            )}
            {!combinacaoValida && (
              <p className="text-sm text-amber-700 dark:text-amber-400">
                {marcados.produtos ? "A ativação da loja começa pela nota de serviço. Marque também o serviço." : "Marque o que será liberado."}
              </p>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button type="button" disabled={!combinacaoValida || decidirPedido.isPending} onClick={() => decidir(true)} data-testid="confirmar-aprovar">Conferi, liberar</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={dialogo === "recusar"} onOpenChange={(o) => { if (!o) setDialogo(null); }}>
        <AlertDialogContent data-testid="dialogo-recusar">
          <AlertDialogHeader>
            <AlertDialogTitle>Recusar o pedido de {nomeLoja(p.nome_loja)}?</AlertDialogTitle>
            <AlertDialogDescription>A loja continua com as notas de teste e pode pedir de novo. O dono lê o motivo.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1">
            <Label htmlFor={`motivo-${p.id}`}>Motivo (opcional)</Label>
            <Textarea id={`motivo-${p.id}`} value={motivo} maxLength={300} onChange={(ev) => setMotivo(ev.target.value)} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={decidirPedido.isPending} onClick={() => decidir(false)} data-testid="confirmar-recusar">Recusar pedido</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

function Marcar({ marcado, onMudar, testId, children }: { marcado: boolean; onMudar: (v: boolean) => void; testId: string; children: ReactNode }) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border px-3">
      <Checkbox checked={marcado} onCheckedChange={(v) => onMudar(v === true)} data-testid={testId} />
      <span className="text-sm font-medium">{children}</span>
    </label>
  );
}

// ── Acesso pelo plano ──

/** A chave que abre o fiscal (teste) para todo Profissional e Ultra em dia, e o limite de cada plano. */
export function CardAcessoPorPlano({ painel }: { painel: Painel }) {
  const { planos, capacidade, definirAcessoPorPlano } = painel;
  const e = planos.data;
  const [dialogo, setDialogo] = useState<"ligar" | "desligar" | null>(null);
  const [palavra, setPalavra] = useState("");
  const lojas = (e?.lojas_profissional ?? 0) + (e?.lojas_ultra ?? 0);
  const c = capacidade.data;
  const livres = c ? Math.max(0, c.teto_homologacao - c.usadas_homologacao) : null;

  const fechar = () => { setDialogo(null); setPalavra(""); };
  const confirmar = (ligada: boolean) =>
    definirAcessoPorPlano.mutate(ligada, {
      onSuccess: () => toast.success(ligada ? "Acesso pelo plano ligado." : "Acesso pelo plano desligado."),
      onError: erroToast,
      onSettled: fechar,
    });

  return (
    <Card className="rounded-2xl" data-testid="acesso-por-plano">
      <CardHeader>
        <CardTitle className="text-lg">Acesso pelo plano</CardTitle>
        <CardDescription>Ligado: todo dono Profissional ou Ultra em dia usa o fiscal em teste. Os outros planos veem um aviso para assinar.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {planos.isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : planos.isError || !e ? (
          <p className="text-sm text-destructive">Não foi possível ler os planos.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Switch checked={e.acesso_por_plano} disabled={definirAcessoPorPlano.isPending} onCheckedChange={(v) => setDialogo(v ? "ligar" : "desligar")}
                aria-label="Acesso pelo plano" data-testid="chave-plano" />
              <Badge variant={e.acesso_por_plano ? "default" : "secondary"}>{e.acesso_por_plano ? "LIGADO" : "Desligado"}</Badge>
              <span className="text-sm text-muted-foreground" data-testid="lojas-por-plano">
                Em dia hoje: {e.lojas_profissional} Profissional e {e.lojas_ultra} Ultra
              </span>
            </div>
            {livres !== null && lojas > livres && (
              <Alert className="border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100" data-testid="aviso-vagas-plano">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Vagas de teste não bastam para todos</AlertTitle>
                <AlertDescription>
                  São {lojas} lojas nesses planos e {livres} vagas de teste livres na Spedy. Quem passar do teto vê um aviso para falar com o suporte.
                  Peça mais vagas à Spedy.
                </AlertDescription>
              </Alert>
            )}
            <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
              <LimitePlano painel={painel} plano="profissional" limite={e.limite_profissional} />
              <LimitePlano painel={painel} plano="ultra" limite={e.limite_ultra} />
            </div>
            <p className="text-xs text-muted-foreground">Só nota real conta no limite. O limite próprio de uma loja, na lista abaixo, vale mais que o do plano.</p>
          </>
        )}
      </CardContent>

      <AlertDialog open={dialogo === "ligar"} onOpenChange={(o) => { if (!o) fechar(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Abrir o fiscal para todos os planos Profissional e Ultra?</AlertDialogTitle>
            <AlertDialogDescription>
              {lojas} lojas passam a ver o fiscal e a emitir notas de TESTE. Nota real continua dependendo da sua aprovação. Para confirmar, digite {PALAVRA_LIGAR}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={palavra} onChange={(ev) => setPalavra(ev.target.value)} placeholder={PALAVRA_LIGAR} autoComplete="off" data-testid="confirmar-ligar-plano" />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button type="button" disabled={!podeLigar(palavra) || definirAcessoPorPlano.isPending} onClick={() => confirmar(true)}>Ligar</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={dialogo === "desligar"} onOpenChange={(o) => { if (!o) fechar(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desligar o acesso pelo plano?</AlertDialogTitle>
            <AlertDialogDescription>
              Quem entrou só pelo plano deixa de emitir na hora. As notas reais já emitidas continuam podendo ser consultadas, baixadas e canceladas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={definirAcessoPorPlano.isPending} onClick={() => confirmar(false)}>Desligar</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function LimitePlano({ painel, plano, limite }: { painel: Painel; plano: "profissional" | "ultra"; limite: number | null }) {
  const { definirLimitePlano } = painel;
  const [texto, setTexto] = useState("");
  useEffect(() => setTexto(limite === null ? "" : String(limite)), [limite]);
  const salvar = () => {
    const v = validarLimite(texto, true);
    if ("erro" in v) return toast.error(v.erro);
    definirLimitePlano.mutate({ plano, limite: v.valor }, { onSuccess: () => toast.success(`Limite do ${NOME_PLANO[plano]} salvo.`), onError: erroToast });
  };
  return (
    <div className="space-y-1">
      <Label htmlFor={`limite-${plano}`}>{NOME_PLANO[plano]}: notas por mês (vazio = sem limite)</Label>
      <div className="flex gap-2">
        <Input id={`limite-${plano}`} inputMode="numeric" className="w-32" placeholder="Sem limite" value={texto} onChange={(ev) => setTexto(ev.target.value)} />
        <Button type="button" variant="outline" className="h-10" disabled={definirLimitePlano.isPending} onClick={salvar} data-testid={`salvar-limite-${plano}`}>Salvar</Button>
      </div>
      <p className="text-sm text-muted-foreground">Hoje: {limite === null ? "sem limite" : `${limite} notas por mês`}</p>
    </div>
  );
}

// ── Capacidade na Spedy ──

/** Vagas de empresa de TESTE e franquia de notas do mês contratadas na Spedy. */
export function CardCapacidade({ painel }: { painel: Painel }) {
  const { capacidade, definirCapacidade } = painel;
  const c = capacidade.data;
  const [teto, setTeto] = useState("");
  const [externas, setExternas] = useState("");
  const [franquia, setFranquia] = useState("");
  useEffect(() => {
    if (!c) return;
    setTeto(String(c.teto_homologacao));
    setExternas(String(c.externas_homologacao));
    setFranquia(String(c.franquia));
  }, [c]);

  const salvar = () => {
    const campos = [["Vagas de teste", teto], ["Fora do MecApp", externas], ["Franquia", franquia]] as const;
    const valores: number[] = [];
    for (const [nome, texto] of campos) {
      const v = validarLimite(texto, false);
      if ("erro" in v) return toast.error(`${nome}: ${v.erro}`);
      valores.push(v.valor ?? 0);
    }
    definirCapacidade.mutate({ teto: valores[0], externas: valores[1], franquia: valores[2] },
      { onSuccess: () => toast.success("Capacidade salva."), onError: erroToast });
  };

  return (
    <Card className="rounded-2xl" data-testid="capacidade-spedy">
      <CardHeader>
        <CardTitle className="text-lg">Capacidade na Spedy</CardTitle>
        <CardDescription>Você recebe um aviso quando as vagas de teste ou a franquia chegam perto do fim.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {capacidade.isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : capacidade.isError || !c ? (
          <p className="text-sm text-destructive">Não foi possível ler a capacidade.</p>
        ) : (
          <>
            <div className="space-y-1">
              <div className="flex justify-between gap-2 text-sm">
                <span>Vagas de empresa de teste</span>
                <span className="font-semibold" data-testid="vagas-teste">{c.usadas_homologacao} de {c.teto_homologacao}</span>
              </div>
              <Progress value={c.teto_homologacao > 0 ? Math.min(100, Math.floor((c.usadas_homologacao * 100) / c.teto_homologacao)) : 100} />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <CampoNumero id="capacidade-teto" rotulo="Vagas de teste" valor={teto} onMudar={setTeto} />
              <CampoNumero id="capacidade-externas" rotulo="Fora do MecApp" valor={externas} onMudar={setExternas} />
              <CampoNumero id="capacidade-franquia" rotulo="Franquia de notas/mês" valor={franquia} onMudar={setFranquia} />
              <Button type="button" variant="outline" className="h-10" disabled={definirCapacidade.isPending} onClick={salvar} data-testid="salvar-capacidade">Salvar</Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Sem vaga de teste livre, a loja não consegue conectar a empresa e vê um aviso para falar com o suporte. Passar da franquia não bloqueia ninguém: a Spedy cobra à parte.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function CampoNumero({ id, rotulo, valor, onMudar }: { id: string; rotulo: string; valor: string; onMudar: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{rotulo}</Label>
      <Input id={id} inputMode="numeric" className="w-32" value={valor} onChange={(ev) => onMudar(ev.target.value)} />
    </div>
  );
}

// ── Bloquear uma loja ──

/** "Bloquear fiscal" / "Desbloquear": vence o plano, a liberação manual e a chave geral. */
export function BotaoBloquearFiscal({ painel, loja }: { painel: Painel; loja: { user_id: string; nome_loja: string | null } }) {
  const { planos, bloquearLoja } = painel;
  const [aberto, setAberto] = useState(false);
  if (!planos.data) return null; // sem saber, não oferece
  const bloqueada = (planos.data.bloqueadas ?? []).includes(loja.user_id);
  const gravar = (nova: boolean) =>
    bloquearLoja.mutate({ userId: loja.user_id, bloqueada: nova }, {
      onSuccess: () => toast.success(nova ? "Fiscal bloqueado." : "Fiscal desbloqueado."),
      onError: erroToast,
      onSettled: () => setAberto(false),
    });
  return (
    <>
      <Button type="button" variant="outline" className={cn("h-10", !bloqueada && "text-destructive")} disabled={bloquearLoja.isPending}
        onClick={() => (bloqueada ? gravar(false) : setAberto(true))} data-testid="bloquear-fiscal">
        {bloqueada ? "Desbloquear fiscal" : "Bloquear fiscal"}
      </Button>
      <AlertDialog open={aberto} onOpenChange={setAberto}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bloquear o fiscal de {nomeLoja(loja.nome_loja)}?</AlertDialogTitle>
            <AlertDialogDescription>
              A loja para de emitir na hora, mesmo com o plano em dia ou liberada à mão. As notas reais já emitidas continuam podendo ser consultadas e canceladas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={bloquearLoja.isPending} onClick={() => gravar(true)} data-testid="confirmar-bloquear">Bloquear</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** Mostra "Fiscal bloqueado" na linha da loja. */
export function SeloBloqueado({ painel, userId }: { painel: Painel; userId: string }) {
  return (painel.planos.data?.bloqueadas ?? []).includes(userId) ? <Badge variant="destructive">Fiscal bloqueado</Badge> : null;
}
