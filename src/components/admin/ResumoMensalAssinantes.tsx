import { useMemo, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarRange, UserPlus, UserMinus, Users, Scale, AlertCircle, ChevronDown, ChevronUp } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FuncaoDesatualizadaError, useResumoMensalAssinantes, type MotivoSaida } from "@/hooks/useResumoMensalAssinantes";

/** Primeiro mês com dados de pagamento confiáveis (pagamentos_pix começa em mar/2026). */
const PRIMEIRO_MES = "2026-03";
/** Carga de lançamento/migração Stripe → Pagar.me: números inflados. */
const MESES_MIGRACAO = ["2026-03", "2026-04", "2026-05"];

const ROTULO_MOTIVO: Record<MotivoSaida, string> = {
  venceu_sem_pagar: "Venceu sem pagar",
  pediu_cancelamento: "Cancelou",
  cartao_recusado: "Cartão recusado",
  voltou_depois: "Saiu e voltou depois",
};

/** Rótulo no resumo do bloco, depois do número ("3 sem pagar · 1 cancelaram"). */
const RESUMO_MOTIVO: Record<MotivoSaida, string> = {
  venceu_sem_pagar: "venceram sem pagar",
  pediu_cancelamento: "cancelaram",
  cartao_recusado: "cartão recusado",
  voltou_depois: "voltaram depois",
};

const COR_MOTIVO: Record<MotivoSaida, string> = {
  venceu_sem_pagar: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20",
  pediu_cancelamento: "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20",
  cartao_recusado: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  voltou_depois: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
};

function mesAtual(): string {
  return format(new Date(), "yyyy-MM");
}

/** Meses de PRIMEIRO_MES até o atual, do mais recente para o mais antigo. */
function listarMeses(): string[] {
  const meses: string[] = [];
  const d = new Date();
  d.setDate(1);
  for (let i = 0; i < 60; i++) {
    const m = format(d, "yyyy-MM");
    if (m < PRIMEIRO_MES) break;
    meses.push(m);
    d.setMonth(d.getMonth() - 1);
  }
  return meses;
}

function nomeMes(mes: string): string {
  const s = format(new Date(`${mes}-01T12:00:00`), "MMMM 'de' yyyy", { locale: ptBR });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const dataCurta = (iso: string) => format(new Date(iso), "dd/MM/yyyy", { locale: ptBR });

export function ResumoMensalAssinantes() {
  const meses = useMemo(listarMeses, []);
  const [mes, setMes] = useState(mesAtual);
  const [mostrarLista, setMostrarLista] = useState(false);
  const { data, isLoading, isFetching, error } = useResumoMensalAssinantes(mes);
  const carregando = isLoading || (isFetching && data?.mes !== mes);


  const entraram = (data?.novos_assinantes ?? 0) + (data?.reativacoes ?? 0);
  const saldo = entraram - (data?.sairam ?? 0);
  const motivos = (Object.keys(ROTULO_MOTIVO) as MotivoSaida[]).filter(
    (m) => (data?.sairam_por_motivo?.[m] ?? 0) > 0,
  );

  return (
    <Card className="border-primary/20">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarRange className="h-4 w-4 text-primary" />
              Entradas e saídas do mês
            </CardTitle>
            <CardDescription>
              Quantos usuários entraram e quantos não renovaram ou cancelaram no mês escolhido
            </CardDescription>
          </div>
          <Select value={mes} onValueChange={(v) => { setMes(v); setMostrarLista(false); }}>
            <SelectTrigger className="w-full sm:w-[200px]" aria-label="Mês">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {meses.map((m) => (
                <SelectItem key={m} value={m}>{nomeMes(m)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
            <AlertCircle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
            <span>{error instanceof FuncaoDesatualizadaError ? error.message : "Não foi possível carregar o resumo do mês. Tente de novo em instantes."}</span>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Bloco
                icone={<Users className="h-4 w-4" />}
                titulo="Novos cadastros"
                valor={data?.novos_cadastros}
                carregando={carregando}
                cor="text-foreground"
                detalhe="Contas criadas no mês (teste grátis incluso)"
              />
              <Bloco
                icone={<UserPlus className="h-4 w-4" />}
                titulo="Novos assinantes"
                valor={data?.novos_assinantes}
                carregando={carregando}
                cor="text-emerald-600 dark:text-emerald-400"
                detalhe={
                  data ? `Pagaram pela 1ª vez · + ${data.reativacoes} voltaram a pagar` : "Pagaram pela 1ª vez"
                }
              />
              <Bloco
                icone={<UserMinus className="h-4 w-4" />}
                titulo="Não renovaram / cancelaram"
                valor={data?.sairam}
                carregando={carregando}
                cor="text-red-600 dark:text-red-400"
                detalhe={
                  data && motivos.length > 0
                    ? motivos.map((m) => `${data.sairam_por_motivo[m]} ${RESUMO_MOTIVO[m]}`).join(" · ")
                    : "Período pago acabou no mês sem renovação"
                }
              />
              <Bloco
                icone={<Scale className="h-4 w-4" />}
                titulo="Saldo de assinantes"
                valor={data ? saldo : undefined}
                sinal
                carregando={carregando}
                cor={saldo >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}
                detalhe={data ? `${entraram} entraram − ${data.sairam} saíram` : "Entraram − saíram"}
              />
            </div>

            {!carregando && data?.mes_em_andamento && (
              <p className="text-xs text-muted-foreground rounded-md bg-muted/40 p-3">
                Mês em andamento: {data.em_carencia ?? 0} venceram e estão na carência de 3 dias (ainda podem pagar)
                {" "}e {data.vencem_ate_fim_do_mes ?? 0} vencem até o fim do mês. Eles só entram em
                “não renovaram” depois que a carência acaba.
              </p>
            )}
            {MESES_MIGRACAO.includes(mes) && (
              <p className="text-xs text-amber-700 dark:text-amber-400 rounded-md bg-amber-500/10 p-3">
                Mês da migração Stripe → Pagar.me: os números de novos assinantes incluem contas migradas.
              </p>
            )}

            {!carregando && data && (
              <div>
                <Button variant="ghost" size="sm" className="px-2" onClick={() => setMostrarLista((v) => !v)}>
                  {mostrarLista ? <ChevronUp className="h-4 w-4 mr-1" /> : <ChevronDown className="h-4 w-4 mr-1" />}
                  {mostrarLista ? "Esconder lista" : "Ver quem entrou e quem saiu"}
                </Button>
                {mostrarLista && <Listas data={data} />}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Bloco({
  icone,
  titulo,
  valor,
  detalhe,
  cor,
  carregando,
  sinal = false,
}: {
  icone: ReactNode;
  titulo: string;
  valor: number | undefined;
  detalhe: string;
  cor: string;
  carregando: boolean;
  sinal?: boolean;
}) {
  const corFinal = valor === 0 ? "text-muted-foreground" : cor;
  const texto = valor === undefined ? "—" : sinal && valor > 0 ? `+${valor}` : String(valor);
  return (
    <div className="rounded-lg border bg-muted/20 p-4">
      <div className="flex items-center gap-2 text-muted-foreground">
        {icone}
        <p className="text-xs font-semibold uppercase tracking-wide">{titulo}</p>
      </div>
      {carregando ? (
        <Skeleton className="h-9 w-20 mt-2" />
      ) : (
        <p className={`text-3xl font-bold tracking-tight mt-2 ${corFinal}`}>{texto}</p>
      )}
      <p className="text-xs text-muted-foreground mt-1">{carregando ? " " : detalhe}</p>
    </div>
  );
}

function Pessoa({ nome, email }: { nome: string | null; email: string | null }) {
  return (
    <div className="min-w-0">
      <p className="font-medium truncate">{nome || "—"}</p>
      <p className="text-xs text-muted-foreground truncate">{email || "—"}</p>
    </div>
  );
}

function Listas({ data }: { data: NonNullable<ReturnType<typeof useResumoMensalAssinantes>["data"]> }) {
  return (
    <Tabs defaultValue="sairam" className="mt-2">
      <TabsList>
        <TabsTrigger value="sairam">Saíram ({data.sairam})</TabsTrigger>
        <TabsTrigger value="entraram">Novos assinantes ({data.novos_assinantes})</TabsTrigger>
      </TabsList>
      <TabsContent value="sairam">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cliente</TableHead>
                <TableHead className="hidden sm:table-cell">Plano</TableHead>
                <TableHead className="hidden sm:table-cell">Venceu em</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.sairam_detalhes.map((s) => (
                <TableRow key={s.user_id}>
                  <TableCell className="max-w-[130px] sm:max-w-[240px]"><Pessoa nome={s.nome} email={s.email} /></TableCell>
                  <TableCell className="hidden sm:table-cell whitespace-nowrap">{s.plano_nome}</TableCell>
                  <TableCell className="hidden sm:table-cell whitespace-nowrap">{dataCurta(s.venceu_em)}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={COR_MOTIVO[s.motivo]}>{ROTULO_MOTIVO[s.motivo]}</Badge>
                    <p className="text-xs text-muted-foreground mt-1 sm:hidden">venceu em {dataCurta(s.venceu_em)}</p>
                    {s.voltou_em && (
                      <p className="text-xs text-muted-foreground mt-1">voltou em {dataCurta(s.voltou_em)}</p>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {data.sairam_detalhes.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground py-6">
                    Ninguém saiu neste mês
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </TabsContent>
      <TabsContent value="entraram">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cliente</TableHead>
                <TableHead>Pagou via</TableHead>
                <TableHead>Virou assinante em</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.novos_assinantes_detalhes.map((n) => (
                <TableRow key={n.user_id}>
                  <TableCell className="max-w-[130px] sm:max-w-[240px]"><Pessoa nome={n.nome} email={n.email} /></TableCell>
                  <TableCell>{n.via === "cartao" ? "Cartão" : "PIX"}</TableCell>
                  <TableCell className="whitespace-nowrap">{dataCurta(n.em)}</TableCell>
                </TableRow>
              ))}
              {data.novos_assinantes_detalhes.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground py-6">
                    Nenhum novo assinante neste mês
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </TabsContent>
    </Tabs>
  );
}
