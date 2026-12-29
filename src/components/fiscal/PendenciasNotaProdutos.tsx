import { useTranslation } from "react-i18next";
import { CircleAlert } from "lucide-react";
import type { SituacaoNotaProdutos } from "@/lib/fiscal/notaProdutosOS";

/** "O que falta" da nota de produtos, em português simples: motivo, itens e o que fazer. */
export function PendenciasNotaProdutos({ situacao, origem = "os" }: { situacao: SituacaoNotaProdutos; origem?: "os" | "venda" }) {
  const { t } = useTranslation("configuracoes");
  const textos = origem === "venda" ? "nfse.venda.pendencias" : "nfse.os.produtos.pendencias";
  return (
    <ul className="space-y-2" data-testid="nota-produtos-pendencias">
      {situacao.pendencias.map((p) => (
        <li
          key={p.codigo}
          className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
          data-codigo={p.codigo}
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">
            <span className="block font-medium">{t(`${textos}.${p.codigo}.motivo`)}</span>
            {p.itens && p.itens.length > 0 && !p.faltas && <span className="block">{p.itens.join(", ")}</span>}
            {p.faltas && p.itens?.map((nome, i) => (
              <span key={nome} className="block" data-testid="nota-produtos-perfil-falta">
                {nome}{p.faltas![i].length > 0 && `: ${p.faltas![i].map((f) => t(`perfisFiscais.faltas.${f}`)).join(", ")}`}
              </span>
            ))}
            <span className="block">{t(`${textos}.${p.codigo}.acao`, { modelo: situacao.modelo === "nfe" ? "NF-e" : "NFC-e" })}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
