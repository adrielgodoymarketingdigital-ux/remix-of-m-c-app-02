import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BadgeCheck, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCscNfce } from "@/hooks/useCscNfce";
import { conferirCsc, type ErroCsc } from "@/lib/fiscal/cscNfce";

export interface SecaoCscNfceProps {
  /** false = sem config salva, filial ou carregando: campos desabilitados. */
  habilitado: boolean;
  /** Texto do porquê, quando desabilitado. */
  motivoDesabilitado?: string | null;
}

/**
 * CSC da NFC-e (fase 5B): ID + código de segurança. O código é digitado aqui
 * (campo de senha), vai SÓ para a Edge Function fiscal-csc-salvar e é limpo do
 * estado logo depois do envio. A tela nunca mostra o CSC salvo: só "CSC
 * cadastrado" e a opção de substituir.
 */
export function SecaoCscNfce({ habilitado, motivoDesabilitado }: SecaoCscNfceProps) {
  const { t } = useTranslation("configuracoes");
  const { configurado, salvar } = useCscNfce(habilitado);
  const [cscId, setCscId] = useState("");
  const [token, setToken] = useState("");
  const [erros, setErros] = useState<ErroCsc[]>([]);
  const [substituindo, setSubstituindo] = useState(false);

  const cadastrado = configurado.data === true;
  const mostrarCampos = !cadastrado || substituindo;

  const enviar = async () => {
    const r = conferirCsc(cscId, token);
    if ("erros" in r) {
      setErros(r.erros);
      return;
    }
    setErros([]);
    try {
      const emissor = await salvar.mutateAsync(r.corpo);
      if (emissor === "pendente") toast.warning(t("nfse.cscPendente"));
      else toast.success("CSC salvo.");
      setSubstituindo(false);
      setCscId("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar o CSC.");
    } finally {
      // O código nunca fica no estado depois do envio (deu certo ou não).
      setToken("");
    }
  };

  return (
    <Card className="rounded-2xl" data-testid="secao-csc-nfce">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <KeyRound className="h-5 w-5" aria-hidden="true" /> CSC da NFC-e
        </CardTitle>
        <CardDescription>
          Código de segurança do contribuinte, gerado no site da Secretaria da Fazenda do seu estado. Só é usado na
          NFC-e (venda ao consumidor). Fica guardado protegido e nunca é mostrado de novo.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!habilitado && motivoDesabilitado && <p className="text-sm text-muted-foreground">{motivoDesabilitado}</p>}

        {habilitado && configurado.isLoading && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Conferindo...</p>
        )}
        {habilitado && configurado.data === null && (
          <p className="text-sm text-muted-foreground">Não foi possível conferir se há CSC cadastrado.</p>
        )}
        {cadastrado && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
            <span className="flex items-center gap-1.5 text-sm font-medium" data-testid="csc-cadastrado">
              <BadgeCheck className="h-4 w-4 text-green-600" aria-hidden="true" /> CSC cadastrado
            </span>
            {!substituindo && (
              <Button type="button" variant="outline" size="sm" className="h-8" disabled={!habilitado}
                onClick={() => setSubstituindo(true)}>
                Substituir
              </Button>
            )}
          </div>
        )}

        {mostrarCampos && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-[140px_minmax(0,1fr)]">
              <div className="space-y-1.5">
                <Label htmlFor="fiscal-csc-id">ID do CSC</Label>
                <Input id="fiscal-csc-id" inputMode="numeric" maxLength={6} autoComplete="off" value={cscId}
                  disabled={!habilitado || salvar.isPending} onChange={(e) => setCscId(e.target.value)} />
                {erros.includes("id") && <p className="text-xs text-destructive">Só números, de 1 a 6 dígitos.</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="fiscal-csc-token">CSC (código de segurança)</Label>
                <Input id="fiscal-csc-token" type="password" autoComplete="new-password" spellCheck={false}
                  maxLength={80} value={token} disabled={!habilitado || salvar.isPending}
                  onChange={(e) => setToken(e.target.value)} />
                {erros.includes("token") && <p className="text-xs text-destructive">De 16 a 64 caracteres, sem espaços.</p>}
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {substituindo && (
                <Button type="button" variant="outline" disabled={salvar.isPending}
                  onClick={() => { setSubstituindo(false); setToken(""); setCscId(""); setErros([]); }}>
                  Cancelar
                </Button>
              )}
              <Button type="button" disabled={!habilitado || salvar.isPending} onClick={() => void enviar()}
                data-testid="csc-salvar">
                {salvar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {salvar.isPending ? "Salvando..." : substituindo ? "Salvar novo CSC" : "Salvar CSC"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
