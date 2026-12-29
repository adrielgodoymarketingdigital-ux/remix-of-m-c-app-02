import { useState } from "react";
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
  CAMPOS_ABERTURA_VAZIOS,
  calcularAbertura,
  guardarModoAbertura,
  lerModoAbertura,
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
  const [modo, setModo] = useState<ModoAbertura>(lerModoAbertura);
  const [saldoInicial, setSaldoInicial] = useState(0);
  const [campos, setCampos] = useState(CAMPOS_ABERTURA_VAZIOS);
  const [observacoes, setObservacoes] = useState("");
  const [salvando, setSalvando] = useState(false);

  const separado = calcularAbertura(campos);

  // Do separado para o total, o valor já somado vai junto.
  const trocarModo = (novo: ModoAbertura) => {
    if (novo === "total") setSaldoInicial(separado.total);
    else setCampos(CAMPOS_ABERTURA_VAZIOS);
    setModo(novo);
    guardarModoAbertura(novo);
  };

  const handleAbrir = async () => {
    setSalvando(true);
    try {
      const caixa = modo === "separado"
        ? await abrirCaixa(separado.total, observacoes || undefined, separado.detalhe)
        : await abrirCaixa(saldoInicial, observacoes || undefined);
      if (!caixa) throw new Error(tAgora("caixa.abertura.falha"));
      toast({ title: tAgora("caixa.abertura.sucesso") });
      onCaixaAberto(caixa);
      setSaldoInicial(0);
      setCampos(CAMPOS_ABERTURA_VAZIOS);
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
          {modo === "separado" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {PARTES.map((parte) => (
                  <div key={parte} className="min-w-0 space-y-2">
                    <Label htmlFor={`abertura-${parte}`}>{t(`caixa.detalheInicial.${parte}`)}</Label>
                    <InputDecimal
                      id={`abertura-${parte}`}
                      min="0"
                      placeholder={t("caixa.abertura.valorPlaceholder")}
                      value={campos[parte]}
                      onChange={(v) => setCampos((atual) => ({ ...atual, [parte]: v }))}
                    />
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between text-sm" aria-live="polite">
                <span className="text-muted-foreground">{t("caixa.abertura.total")}</span>
                <span className="font-semibold" data-total-abertura>{fmt.moeda(separado.total)}</span>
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
                value={saldoInicial}
                onChange={(v) => setSaldoInicial(Number(v) || 0)}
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
