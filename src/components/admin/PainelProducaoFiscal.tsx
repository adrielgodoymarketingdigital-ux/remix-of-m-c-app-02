import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, ShieldAlert } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { ProdutosProducaoLoja } from "@/components/admin/ProdutosProducaoLoja";
import type { useAdminFiscalLiberacao } from "@/hooks/useAdminFiscalLiberacao";
import {
  type DecisaoProducao,
  emiteProducao,
  estadoDaEmpresa,
  formatarCnpj,
  PALAVRA_DEVOLVER,
  PALAVRA_LIGAR,
  podeDevolver,
  podeLigar,
  ROTULO_DECISAO,
  vagaDevolvivel,
  validarLimite,
} from "@/lib/fiscal/painelAdminFiscal";

type Painel = ReturnType<typeof useAdminFiscalLiberacao>;
type Loja = NonNullable<Painel["producaoLojas"]["data"]>[number];

const erroToast = (err: unknown) => toast.error((err as { message?: string } | null)?.message || "Não foi possível gravar.");
const nomeLoja = (l: Loja) => l.nome_loja ?? "(loja sem nome)";
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Produção por loja (D3): quem pode emitir nota REAL, as vagas de empresa na Spedy
 * e as vagas incertas. Quem decide é o banco (RPCs fiscal_admin_*).
 *
 * O MecApp NUNCA exclui empresa na Spedy: não existe botão, rota nem função para
 * isso. Vaga incerta segue o procedimento escrito no diálogo, feito à mão.
 */
export function PainelProducaoFiscal({ painel }: { painel: Painel }) {
  return (
    <>
      <CardProducaoGeral painel={painel} />
      <CardProducaoLojas painel={painel} />
    </>
  );
}

function CardProducaoGeral({ painel }: { painel: Painel }) {
  const { producao, definirProducaoAutomatica, definirVagas } = painel;
  const e = producao.data;
  const [dialogo, setDialogo] = useState<"ligar" | "desligar" | null>(null);
  const [palavra, setPalavra] = useState("");
  const [teto, setTeto] = useState("");
  const [externas, setExternas] = useState("");

  useEffect(() => {
    if (!e) return;
    setTeto(String(e.teto));
    setExternas(String(e.externas));
  }, [e]);

  const fechar = () => {
    setDialogo(null);
    setPalavra("");
  };
  const confirmar = (ligada: boolean) =>
    definirProducaoAutomatica.mutate({ ligada, confirmacao: ligada ? palavra : null }, {
      onSuccess: () => toast.success(ligada ? "Produção automática ligada." : "Produção automática desligada."),
      onError: erroToast,
      onSettled: fechar,
    });
  const salvarVagas = () => {
    const t = validarLimite(teto, false);
    const x = validarLimite(externas, false);
    if ("erro" in t) return toast.error(`Teto de vagas: ${t.erro}`);
    if ("erro" in x) return toast.error(`Vagas fora do MecApp: ${x.erro}`);
    definirVagas.mutate({ teto: t.valor ?? 0, externas: x.valor ?? 0 }, { onSuccess: () => toast.success("Vagas salvas."), onError: erroToast });
  };

  return (
    <Card className="rounded-2xl" data-testid="producao-geral">
      <CardHeader>
        <CardTitle className="text-lg">Produção: nota REAL</CardTitle>
        <CardDescription>Notas com valor fiscal. A liberação é por loja, na lista abaixo.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {producao.isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : producao.isError || !e ? (
          <p className="text-sm text-destructive">Não foi possível ler a produção.</p>
        ) : (
          <>
            <div className="space-y-2" data-testid="producao-vagas">
              <div className="flex justify-between gap-2 text-sm">
                <span>Vagas de empresa na Spedy</span>
                <span className="font-semibold">{e.usadas} de {e.teto} ({plural(e.livres, "livre", "livres")})</span>
              </div>
              <Progress value={e.teto > 0 ? Math.min(100, Math.floor((e.usadas * 100) / e.teto)) : 100} />
              {e.incertas > 0 && (
                <Alert variant="destructive">
                  <ShieldAlert className="h-4 w-4" />
                  <AlertTitle>{plural(e.incertas, "vaga incerta", "vagas incertas")}</AlertTitle>
                  <AlertDescription>Confira no painel da Spedy. O passo a passo está na loja, na lista abaixo.</AlertDescription>
                </Alert>
              )}
              <div className="flex flex-wrap items-end gap-2 pt-1">
                <div className="space-y-1">
                  <Label htmlFor="teto-vagas">Teto de vagas</Label>
                  <Input id="teto-vagas" inputMode="numeric" className="w-28" value={teto} onChange={(ev) => setTeto(ev.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="vagas-externas">Fora do MecApp</Label>
                  <Input id="vagas-externas" inputMode="numeric" className="w-28" value={externas} onChange={(ev) => setExternas(ev.target.value)} />
                </div>
                <Button type="button" variant="outline" className="h-10" disabled={definirVagas.isPending} onClick={salvarVagas}>Salvar vagas</Button>
              </div>
              <p className="text-xs text-muted-foreground">
                "Fora do MecApp" são as empresas da Spedy que não aparecem na lista abaixo. A sua (titular) é 1. Teto igual ao número de usadas para só
                as ativações novas.
              </p>
            </div>

            <div className="space-y-3 border-t pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <Switch
                  checked={e.automatica}
                  disabled={definirProducaoAutomatica.isPending}
                  onCheckedChange={(v) => setDialogo(v ? "ligar" : "desligar")}
                  aria-label="Produção automática"
                  data-testid="producao-automatica"
                />
                <span className="text-sm font-medium">Produção automática</span>
                <Badge variant={e.automatica ? "destructive" : "secondary"}>{e.automatica ? "LIGADA" : "Desligada"}</Badge>
              </div>
              <Alert className="border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Recomendado: manter desligada</AlertTitle>
                <AlertDescription>
                  Ligada, qualquer loja com 1 nota de teste autorizada ativa a nota real sozinha, sem ninguém conferir o CNPJ. Um certificado
                  forjado só seria recusado pela Spedy depois de gastar uma vaga.
                </AlertDescription>
              </Alert>
            </div>
          </>
        )}
      </CardContent>

      <AlertDialog open={dialogo === "ligar"} onOpenChange={(o) => { if (!o) fechar(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ligar a produção automática?</AlertDialogTitle>
            <AlertDialogDescription>
              Não recomendado: toda loja com 1 nota de teste autorizada, que você não bloqueou, passa a poder emitir nota REAL e gastar vaga na
              Spedy sem a sua conferência. Para confirmar, digite {PALAVRA_LIGAR}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={palavra} onChange={(ev) => setPalavra(ev.target.value)} placeholder={PALAVRA_LIGAR} autoComplete="off" data-testid="confirmar-ligar-producao" />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={!podeLigar(palavra) || definirProducaoAutomatica.isPending} onClick={() => confirmar(true)}>Ligar</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={dialogo === "desligar"} onOpenChange={(o) => { if (!o) fechar(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desligar a produção automática?</AlertDialogTitle>
            <AlertDialogDescription data-testid="aviso-desligar-automatica">
              {(e?.lojas_pela_automatica ?? 0) === 0
                ? "Nenhuma loja ativa entrou pela automática: ninguém para de emitir."
                : `${plural(e?.lojas_pela_automatica ?? 0, "loja para", "lojas param")} de emitir nota real NA HORA. Consultar e cancelar as notas já emitidas continua funcionando. Para manter uma loja emitindo, libere-a na lista antes.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button type="button" disabled={definirProducaoAutomatica.isPending} onClick={() => confirmar(false)}>Desligar</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function CardProducaoLojas({ painel }: { painel: Painel }) {
  const { producaoLojas, definirProducaoLoja, produtosProducao } = painel;
  const lojas = producaoLojas.data ?? [];
  // A loja titular não tem linha na lista da NFS-e: aparece só com a decisão da nota de produtos.
  const soProdutos = (produtosProducao.data ?? []).filter((p) => !lojas.some((l) => l.user_id === p.user_id));
  const [liberando, setLiberando] = useState<Loja | null>(null);
  const [devolvendo, setDevolvendo] = useState<Loja | null>(null);

  const decidir = (l: Loja, decisao: DecisaoProducao) =>
    definirProducaoLoja.mutate({ userId: l.user_id, decisao }, {
      onSuccess: () => toast.success(`${nomeLoja(l)}: produção ${ROTULO_DECISAO[decisao].toLowerCase()}.`),
      onError: erroToast,
      onSettled: () => setLiberando(null),
    });

  return (
    <Card className="rounded-2xl" data-testid="producao-lojas">
      <CardHeader>
        <CardTitle className="text-lg">Produção por loja</CardTitle>
        <CardDescription>
          Liberar guarda o CNPJ do cadastro: só ele pode ser ativado. Bloquear para a emissão na hora; consultar e cancelar continuam.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {producaoLojas.isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : producaoLojas.isError ? (
          <p className="text-sm text-destructive">Não foi possível ler as lojas.</p>
        ) : lojas.length === 0 && soProdutos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma loja. Primeiro libere a loja em "Liberar uma loja", acima.</p>
        ) : (
          <ul className="divide-y">
            {lojas.map((l) => (
              <LinhaProducao
                key={l.user_id}
                loja={l}
                painel={painel}
                ocupado={definirProducaoLoja.isPending}
                onLiberar={() => setLiberando(l)}
                onDecidir={(d) => decidir(l, d)}
                onDevolver={() => setDevolvendo(l)}
              />
            ))}
            {soProdutos.map((p) => (
              <li key={p.user_id} className="space-y-2 py-3" data-testid="linha-so-produtos">
                <span className="font-medium">{p.nome_loja ?? "(loja sem nome)"}</span>
                {p.titular && <Badge variant="outline" className="ml-2">Titular</Badge>}
                <ProdutosProducaoLoja painel={painel} userId={p.user_id} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <AlertDialog open={liberando !== null} onOpenChange={(o) => { if (!o) setLiberando(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Liberar nota REAL para {liberando ? nomeLoja(liberando) : ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              Confira se o CNPJ é mesmo desta loja. Ele fica congelado: se o dono mudar o cadastro, a emissão real para e você precisa liberar de novo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p className="rounded-lg border p-3 text-center text-lg font-semibold" data-testid="cnpj-a-congelar">{formatarCnpj(liberando?.cnpj_cadastro ?? null)}</p>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button type="button" disabled={!liberando?.cnpj_cadastro || definirProducaoLoja.isPending} onClick={() => liberando && decidir(liberando, "liberada")}>
              Conferi, liberar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DialogDevolverVaga painel={painel} loja={devolvendo} onFechar={() => setDevolvendo(null)} />
    </Card>
  );
}

function LinhaProducao({ loja: l, painel, ocupado, onLiberar, onDecidir, onDevolver }: {
  loja: Loja;
  painel: Painel;
  ocupado: boolean;
  onLiberar: () => void;
  onDecidir: (d: DecisaoProducao) => void;
  onDevolver: () => void;
}) {
  const decisao = (l.decisao in ROTULO_DECISAO ? l.decisao : "nao_decidida") as DecisaoProducao;
  const cnpjMudou = !!l.cnpj_congelado && l.cnpj_congelado !== l.cnpj_cadastro;
  const incerta = l.vaga_estado === "incerta";
  // Empresa já criada fica presa ao CNPJ dela: liberar de novo não troca.
  const reliberar = decisao === "liberada" && cnpjMudou && l.vaga_estado === null;
  return (
    <li className="space-y-2 py-3" data-testid="linha-producao">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{nomeLoja(l)}</span>
        <Badge variant={decisao === "liberada" ? "default" : decisao === "bloqueada" ? "destructive" : "secondary"}>{ROTULO_DECISAO[decisao]}</Badge>
        {l.situacao === "liberada_automatica" && <Badge variant="outline">Pela automática</Badge>}
        {emiteProducao(l) && <Badge className="bg-emerald-600 hover:bg-emerald-600">Emite nota real</Badge>}
      </div>
      <div className="space-y-0.5 text-sm text-muted-foreground">
        <p className={incerta ? "font-semibold text-destructive" : undefined}>{estadoDaEmpresa(l)}</p>
        <p>CNPJ: {formatarCnpj(l.cnpj_congelado ?? l.cnpj_cadastro)}{l.cnpj_congelado ? " (congelado)" : ""}</p>
        {cnpjMudou && <p className="font-medium text-amber-700 dark:text-amber-400">O cadastro mudou para {formatarCnpj(l.cnpj_cadastro)}: a loja não ativa nem emite.</p>}
        {l.vaga_estado === "ativa" && (
          <p>Certificado: {l.certificado_status ?? "não enviado"}{l.certificado_validade ? `, até ${l.certificado_validade.split("-").reverse().join("/")}` : ""}</p>
        )}
        {l.vaga_estado === null && <p>{l.teste_autorizado ? "Já tem nota de teste autorizada" : "Ainda sem nota de teste autorizada"}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {(decisao !== "liberada" || reliberar) && (
          <Button type="button" className="h-10" disabled={ocupado} onClick={onLiberar}>{reliberar ? "Conferir e liberar de novo" : "Liberar produção"}</Button>
        )}
        {decisao !== "bloqueada" && (
          <Button type="button" variant="outline" className="h-10 text-destructive" disabled={ocupado} onClick={() => onDecidir("bloqueada")}>Bloquear</Button>
        )}
        {decisao !== "nao_decidida" && (
          <Button type="button" variant="outline" className="h-10" disabled={ocupado} onClick={() => onDecidir("nao_decidida")}>Voltar a não decidida</Button>
        )}
        {vagaDevolvivel(l) && (
          <Button type="button" variant="outline" className="h-10" onClick={onDevolver}>{incerta ? "Resolver vaga incerta" : "Devolver vaga"}</Button>
        )}
      </div>
      <ProdutosProducaoLoja painel={painel} userId={l.user_id} />
    </li>
  );
}

function DialogDevolverVaga({ painel, loja, onFechar }: { painel: Painel; loja: Loja | null; onFechar: () => void }) {
  const { devolverVaga } = painel;
  const [palavra, setPalavra] = useState("");
  const fechar = () => {
    setPalavra("");
    onFechar();
  };
  const devolver = () => {
    if (!loja?.vaga_id) return;
    devolverVaga.mutate({ vagaId: loja.vaga_id, confirmacao: palavra }, {
      onSuccess: () => toast.success("Vaga devolvida."),
      onError: erroToast,
      onSettled: fechar,
    });
  };
  return (
    <AlertDialog open={loja !== null} onOpenChange={(o) => { if (!o) fechar(); }}>
      <AlertDialogContent className="max-h-[90dvh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>Devolver a vaga de {loja ? nomeLoja(loja) : ""}?</AlertDialogTitle>
          <AlertDialogDescription>
            A criação da empresa foi interrompida e ela pode existir na Spedy. Confira antes, na ordem:
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ol className="list-decimal space-y-2 pl-5 text-sm" data-testid="passos-vaga-incerta">
          <li>No painel da Spedy, procure o CNPJ <strong>{formatarCnpj(loja?.cnpj_congelado ?? null)}</strong> nas empresas da conta.</li>
          <li><strong>Não existe:</strong> pode devolver a vaga aqui.</li>
          <li><strong>Existe e NENHUMA nota foi emitida por ela:</strong> exclua a empresa à mão no painel da Spedy e só depois devolva a vaga aqui.</li>
          <li><strong>Existe e tem nota emitida:</strong> não exclua e não devolva. As notas deixariam de poder ser consultadas.</li>
        </ol>
        <p className="text-xs text-muted-foreground">O MecApp nunca exclui empresa na Spedy. A devolução fica no histórico com o seu e-mail.</p>
        <div className="space-y-1">
          <Label htmlFor="confirmar-devolver">Já conferi. Digite {PALAVRA_DEVOLVER}</Label>
          <Input id="confirmar-devolver" value={palavra} onChange={(ev) => setPalavra(ev.target.value)} placeholder={PALAVRA_DEVOLVER} autoComplete="off" />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={!podeDevolver(palavra) || devolverVaga.isPending} onClick={devolver}>Devolver vaga</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
