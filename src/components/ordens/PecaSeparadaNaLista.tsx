import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type LinhaServicoDoc, nomeServicoDaPecaSeparada } from "@/lib/ordemServico/juntarPecaSeparadaRecibo";
import { NOME_PECA_MAX, normalizarNomePeca } from "@/lib/ordemServico/separarPecaOS";

/**
 * Peça separada do serviço ("Separar a peça") na lista "Produtos/Peças
 * Selecionados" da OS: etiqueta de origem sob o nome e nome editável. Só
 * apresentação e estado do formulário; a OS grava o nome ao ser salva.
 */

type LinhaEtiqueta = LinhaServicoDoc & { nome?: string | null };

/**
 * Linhas de serviço do FORMULÁRIO no formato da regra indiceDaLinha
 * (linha_id mora em linha_os no formulário; peca_valor no topo).
 */
export function linhasFormParaEtiqueta(servicos: readonly object[] | undefined): LinhaEtiqueta[] {
  return (servicos ?? []).map((bruto) => {
    const s = bruto as { nome?: unknown; peca_valor?: unknown; linha_os?: { linha_id?: unknown } | null };
    const linhaId = s.linha_os?.linha_id;
    return {
      nome: typeof s.nome === "string" ? s.nome : null,
      peca_valor: typeof s.peca_valor === "number" || typeof s.peca_valor === "string" ? s.peca_valor : null,
      linha_id: typeof linhaId === "string" && linhaId !== "" ? linhaId : null,
    };
  });
}

/** "Peça separada do serviço: <nome>" (ou "de um serviço", se a linha não for achada). */
export function EtiquetaOrigemPecaSeparada({ chave, servicos }: { chave: string; servicos: LinhaEtiqueta[] }) {
  const { t } = useTranslation("servicos");
  const servico = nomeServicoDaPecaSeparada(servicos, chave);
  return (
    <p className="text-xs text-muted-foreground" data-testid="etiqueta-peca-separada">
      {servico ? t("pecaSeparada.origem", { servico }) : t("pecaSeparada.origemSemServico")}
    </p>
  );
}

/**
 * Nome com lápis -> campo (máx. 80) -> confirmar/cancelar. Confirmar vazio
 * volta ao nome anterior. `onRenomear` devolve false se recusou (fica editando).
 */
export function NomePecaSeparadaEditavel({ nome, onRenomear }: { nome: string; onRenomear: (novo: string) => boolean }) {
  const { t } = useTranslation("servicos");
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(nome);

  const abrir = () => {
    setTexto(nome);
    setEditando(true);
  };
  const cancelar = () => {
    setTexto(nome);
    setEditando(false);
  };
  const confirmar = () => {
    const novo = normalizarNomePeca(texto);
    if (novo && novo !== nome && !onRenomear(novo)) return;
    setEditando(false);
  };

  if (!editando) {
    return (
      <span className="flex min-w-0 items-center gap-1">
        <span className="font-medium truncate" data-testid="nome-peca-separada">{nome}</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          onClick={abrir}
          aria-label={t("pecaSeparada.renomear")}
          title={t("pecaSeparada.renomear")}
          data-testid="renomear-peca-separada"
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </span>
    );
  }

  return (
    <span className="flex min-w-0 flex-1 items-center gap-1">
      <Input
        value={texto}
        onChange={(e) => setTexto(e.target.value.replace(/[\r\n]+/g, " "))}
        onKeyDown={(e) => {
          // Enter não pode enviar o formulário da OS.
          if (e.key === "Enter") {
            e.preventDefault();
            confirmar();
          }
        }}
        maxLength={NOME_PECA_MAX}
        aria-label={t("pecaSeparada.nomeCampo")}
        className="h-8 min-w-0 flex-1"
        autoFocus
        data-testid="campo-nome-peca-separada"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        onClick={confirmar}
        aria-label={t("pecaSeparada.nomeConfirmar")}
        data-testid="confirmar-nome-peca-separada"
      >
        <Check className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8 shrink-0"
        onClick={cancelar}
        aria-label={t("pecaSeparada.nomeCancelar")}
        data-testid="cancelar-nome-peca-separada"
      >
        <X className="h-4 w-4" />
      </Button>
    </span>
  );
}
