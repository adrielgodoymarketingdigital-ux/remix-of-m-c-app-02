import { useTranslation } from "react-i18next";
import { SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator } from "@/components/ui/select";
import type { TipoOpcao } from "@/lib/ordemServico/catalogoOcultos";

interface ConteudoSelectTipoDispositivoProps {
  fixos: readonly TipoOpcao[];
  custom: readonly { id: string; nome: string }[];
  /** values exibidos que estão ocultos: ganham "(oculto)". */
  ocultos?: readonly string[];
}

/**
 * Itens do Select de "Tipo" do aparelho — o mesmo nas telas de OS (aparelho 1,
 * aparelhos adicionais, OS simplificada) e no diálogo do catálogo: tipos fixos
 * e, num grupo à parte, os personalizados da loja.
 */
export function ConteudoSelectTipoDispositivo({ fixos, custom, ocultos = [] }: ConteudoSelectTipoDispositivoProps) {
  const { t } = useTranslation("servicos");
  const sufixo = (value: string) =>
    ocultos.includes(value) ? <span className="text-muted-foreground"> {t("catalogoDispositivos.ocultar.sufixo")}</span> : null;
  return (
    <SelectContent>
      <SelectGroup>
        {custom.length > 0 && <SelectLabel>{t("catalogoDispositivos.cadastrados")}</SelectLabel>}
        {fixos.map((tp) => (
          <SelectItem key={tp.value} value={tp.value}>
            {tp.label}
            {sufixo(tp.value)}
          </SelectItem>
        ))}
      </SelectGroup>
      {custom.length > 0 && (
        <>
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>{t("catalogoDispositivos.minhas")}</SelectLabel>
            {custom.map((tp) => (
              <SelectItem key={tp.id} value={tp.nome}>
                {tp.nome}
                {sufixo(tp.nome)}
              </SelectItem>
            ))}
          </SelectGroup>
        </>
      )}
    </SelectContent>
  );
}
