import { useTranslation } from "react-i18next";

/**
 * Escolha feita NA HORA de imprimir/gerar PDF/enviar: peça separada do serviço
 * aparece somada ao serviço ("só o total") ou em linha própria ("separado").
 * Vale só para aquele documento; a configuração da loja não muda. Quem decide
 * se aparece é quem chama (osTemPecaParaJuntar). Estilos inline: também é usada
 * no modal de impressão (.print-trigger-container), que não usa os componentes da UI.
 */
export function EscolhaJuntarPecaRecibo({ juntar, onChange }: { juntar: boolean; onChange: (juntar: boolean) => void }) {
  const { t } = useTranslation("servicos");
  return (
    <fieldset data-testid="escolha-juntar-peca" style={{ border: 0, padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "0.3rem" }}>
      <legend style={{ fontSize: "0.75rem", fontWeight: 600, opacity: 0.7, marginBottom: "0.3rem", padding: 0 }}>
        {t("pecaSeparada.escolhaTitulo")}
      </legend>
      {([true, false] as const).map((valor) => (
        <label key={String(valor)} style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.8rem", cursor: "pointer" }}>
          <input
            type="radio"
            name="juntar-peca-recibo"
            value={valor ? "total" : "separado"}
            checked={juntar === valor}
            onChange={() => onChange(valor)}
          />
          {valor ? t("pecaSeparada.escolhaTotal") : t("pecaSeparada.escolhaSeparado")}
        </label>
      ))}
    </fieldset>
  );
}
