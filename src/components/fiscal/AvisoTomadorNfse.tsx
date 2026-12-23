import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { documentoTomadorComErro, mascaraDocumentoTomador } from "@/lib/fiscal/documentoTomador";
import { dataCorteTomadorBR, documentoTomadorValido, type SituacaoTomadorNfse } from "@/lib/fiscal/reformaTributaria";

export interface AvisoTomadorNfseProps {
  situacao: Extract<SituacaoTomadorNfse, { tipo: "pedir" }>;
  /** Grava no cadastro do cliente da OS; resolve true quando salvou. Sem ele, o campo não aparece. */
  onSalvarDocumento?: (documento: string) => Promise<boolean>;
  salvando?: boolean;
}

/**
 * Tomador da NFS-e (obrigatório a partir de 01/01/2027): aviso amarelo e o campo
 * para preencher o CPF/CNPJ ali mesmo. Antes da data só avisa; depois, a caixa
 * trava o Emitir até salvar um documento válido. OS sem cliente: explica que
 * precisa vincular ou cadastrar o cliente (não há onde gravar o documento).
 */
export function AvisoTomadorNfse({ situacao, onSalvarDocumento, salvando = false }: AvisoTomadorNfseProps) {
  const { t } = useTranslation("configuracoes");
  const id = useId();
  const [valor, setValor] = useState("");
  const [tocado, setTocado] = useState(false);
  const valido = documentoTomadorValido(valor);
  const erro = documentoTomadorComErro(valor, tocado);
  const chave = `${situacao.semCliente ? "semCliente" : "aviso"}${situacao.bloqueia ? "Bloqueio" : "Antes"}`;

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setTocado(true);
    if (!valido || !onSalvarDocumento || salvando) return;
    if (await onSalvarDocumento(valor)) {
      setValor("");
      setTocado(false);
    }
  };

  return (
    <div
      className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
      data-testid="nfse-os-tomador"
      data-bloqueia={situacao.bloqueia ? "sim" : "nao"}
    >
      <p className="flex items-start gap-1.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{t(`nfse.os.tomador.${chave}`, { data: dataCorteTomadorBR() })}</span>
      </p>
      {!situacao.semCliente && onSalvarDocumento && (
        <form className="space-y-1" onSubmit={(e) => void salvar(e)} noValidate>
          <label htmlFor={id} className="text-xs font-medium">{t("nfse.os.tomador.campo")}</label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={id}
              value={valor}
              inputMode="numeric"
              autoComplete="off"
              maxLength={18}
              placeholder={t("nfse.os.tomador.placeholder")}
              aria-invalid={erro}
              className="h-9 max-w-[14rem] bg-background text-foreground"
              onChange={(e) => setValor(mascaraDocumentoTomador(e.target.value))}
              onBlur={() => setTocado(true)}
              data-testid="nfse-os-tomador-documento"
            />
            <Button type="submit" size="sm" variant="outline" className="h-9 bg-background" disabled={!valido || salvando}
              data-testid="nfse-os-tomador-salvar">
              {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {salvando ? t("nfse.os.tomador.salvando") : t("nfse.os.tomador.salvar")}
            </Button>
          </div>
          {erro && <p className="text-xs text-destructive" role="alert" data-testid="nfse-os-tomador-erro">{t("nfse.os.tomador.invalido")}</p>}
        </form>
      )}
    </div>
  );
}
