import { useReducer, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputDecimal } from "@/components/ui/input-decimal";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Caixa } from "@/types/caixa";
import { useTranslation } from "react-i18next";
import { useFormatadores } from "@/hooks/useFormatadores";
import { AvisoRelogioAparelho } from "@/components/pdv/AvisoRelogioAparelho";
import {
  estadoInicialAbertura,
  guardarModoAbertura,
  lerModoAbertura,
  reduzirAbertura,
  valorDaAbertura,
  type DetalheSaldoInicial,
  type ModoAbertura,
} from "@/lib/caixa/aberturaCaixa";
import i18n from "@/lib/i18n/instancia";

const PARTES = ["pix", "notas", "moedas"] as const;

interface DialogAberturaCaixaProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCaixaAberto: (caixa: Caixa) => void;
  abrirCaixa: (saldoInicial: number, observacoes?: string, detalhe?: DetalheSaldoInicial | null) => Promise<Caixa | null>;
}

export function DialogAberturaCaixa({ open, onOpenChange, onCaixaAberto, abrirCaixa }: DialogAberturaCaixaProps) {
  const { toast } = useToast();
  const { t } = useTranslation("pdv");
  const fmt = useFormatadores();
  // Toasts depois do await: lidos na hora (convencoes.md, item 10).
  const tAgora = (chave: string) => i18n.t(chave, { ns: "pdv" });
  // Um estado só; as regras (inclusive a troca de modo) ficam em reduzirAbertura.
  const [estado, despachar] = useReducer(reduzirAbertura, null, () => estadoInicialAbertura(lerModoAbertura()));
  const [observacoes, setObservacoes] = useState("");
  const [salvando, setSalvando] = useState(false);

  const { total, detalhe } = valorDaAbertura(estado);

  const trocarModo = (modo: ModoAbertura) => {
    despachar({ tipo: "modo", modo });
    guardarModoAbertura(modo);
  };

  const handleAbrir = async () => {
    setSalvando(true);
    try {
      const caixa = await abrirCaixa(total, observacoes || undefined, detalhe);
      if (!caixa) throw new Error(tAgora("caixa.abertura.falha"));
      toast({ title: tAgora("caixa.abertura.sucesso") });
      onCaixaAberto(caixa);
      despachar({ tipo: "limpar" });
      setObservacoes("");
    } catch (err: unknown) {
      toast({
        title: tAgora("caixa.abertura.erro"),
        description: err instanceof Error ? err.message : tAgora("caixa.erroDesconhecido"),
        variant: "destructive",
      });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("caixa.abertura.titulo")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <AvisoRelogioAparelho />
          {estado.modo === "separado" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {PARTES.map((parte) => (
                  <div key={parte} className="min-w-0 space-y-2">
                    <Label htmlFor={`abertura-${parte}`}>{t(`caixa.detalheInicial.${parte}`)}</Label>
                    <InputDecimal
                      id={`abertura-${parte}`}
                      min="0"
                      placeholder={t("caixa.abertura.valorPlaceholder")}
                      value={estado.campos[parte]}
                      onChange={(v) => despachar({ tipo: "campo", parte, valor: v })}
                    />
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between text-sm" aria-live="polite">
                <span className="text-muted-foreground">{t("caixa.abertura.total")}</span>
                <span className="font-semibold" data-total-abertura>{fmt.moeda(total)}</span>
              </div>
              <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => trocarModo("total")}>
                {t("caixa.abertura.informarTotal")}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="saldo-inicial">{t("caixa.abertura.saldoInicial", { simbolo: fmt.simboloMoeda })}</Label>
              <InputDecimal
                id="saldo-inicial"
                min="0"
                value={estado.total}
                onChange={(v) => despachar({ tipo: "total", valor: v })}
              />
              <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => trocarModo("separado")}>
                {t("caixa.abertura.informarSeparado")}
              </Button>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="obs-abertura">{t("caixa.abertura.observacoes")}</Label>
            <Input
              id="obs-abertura"
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              placeholder={t("caixa.abertura.observacoesPlaceholder")}
            />
          </div>
          <Button className="w-full" onClick={handleAbrir} disabled={salvando}>
            {salvando ? t("caixa.abertura.abrindo") : t("caixa.abertura.abrir")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
