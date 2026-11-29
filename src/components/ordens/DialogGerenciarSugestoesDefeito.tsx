import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Pencil, Trash2, RotateCcw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import i18n from "@/lib/i18n/instancia";
import { ErroSugestaoDefeito, type useSugestoesDefeito } from "@/hooks/useSugestoesDefeito";
import {
  MAX_SUGESTOES_PROPRIAS,
  SUGESTAO_MAX,
  SUGESTAO_MIN,
  validarSugestao,
  type MotivoInvalida,
} from "@/lib/ordemServico/sugestoesDefeito";

// Toasts lidos na hora (saem depois de um await; ver docs/i18n/convencoes.md, item 10).
const tS = (chave: string, opcoes?: Record<string, unknown>) => i18n.t(chave, { ns: "servicos", ...opcoes });

type Motivo = MotivoInvalida | "salvar";

const mensagem = (motivo: Motivo) => {
  switch (motivo) {
    case "curta": return tS("sugestoesDefeito.dialog.erroCurta", { min: SUGESTAO_MIN });
    case "longa": return tS("sugestoesDefeito.dialog.erroLonga", { max: SUGESTAO_MAX });
    case "separador": return tS("sugestoesDefeito.dialog.erroSeparador");
    case "duplicada": return tS("sugestoesDefeito.dialog.erroDuplicada");
    case "limite": return tS("sugestoesDefeito.dialog.erroLimite", { max: MAX_SUGESTOES_PROPRIAS });
    default: return tS("sugestoesDefeito.dialog.erroSalvar");
  }
};

const motivoDoErro = (e: unknown): Motivo => (e instanceof ErroSugestaoDefeito ? e.motivo : "salvar");

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sugestoes: ReturnType<typeof useSugestoesDefeito>;
}

/** Gerenciar as sugestões de defeito da loja (só o dono abre). */
export function DialogGerenciarSugestoesDefeito({ open, onOpenChange, sugestoes }: Props) {
  const { t } = useTranslation("servicos");
  const { proprias, padroes, salvando } = sugestoes;
  const [nova, setNova] = useState("");
  const [erroNova, setErroNova] = useState<Motivo | null>(null);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [textoEdicao, setTextoEdicao] = useState("");
  const [erroEdicao, setErroEdicao] = useState<Motivo | null>(null);

  const todosOsTextos = (semId?: string) => [
    ...padroes.map((p) => p.texto),
    ...proprias.filter((p) => p.id !== semId).map((p) => p.texto),
  ];

  const adicionar = async (e: FormEvent) => {
    e.preventDefault();
    const v = validarSugestao(nova, todosOsTextos(), proprias.length);
    if ("motivo" in v) return setErroNova(v.motivo);
    try {
      await sugestoes.adicionar(v.texto);
      setNova("");
      setErroNova(null);
      toast.success(tS("sugestoesDefeito.dialog.adicionada"));
    } catch (erro) {
      setErroNova(motivoDoErro(erro));
    }
  };

  const salvarEdicao = async (id: string) => {
    const v = validarSugestao(textoEdicao, todosOsTextos(id), proprias.length, true);
    if ("motivo" in v) return setErroEdicao(v.motivo);
    try {
      await sugestoes.editar({ id, texto: v.texto });
      setEditandoId(null);
      setErroEdicao(null);
      toast.success(tS("sugestoesDefeito.dialog.atualizada"));
    } catch (erro) {
      setErroEdicao(motivoDoErro(erro));
    }
  };

  const acao = async (fn: () => Promise<void>, sucesso?: string) => {
    try {
      await fn();
      if (sucesso) toast.success(sucesso);
    } catch (erro) {
      toast.error(mensagem(motivoDoErro(erro)));
    }
  };

  const algumaOculta = padroes.some((p) => p.oculta);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto rounded-2xl p-4 sm:p-6">
        <DialogHeader className="text-left">
          <DialogTitle>{t("sugestoesDefeito.dialog.titulo")}</DialogTitle>
          <DialogDescription>{t("sugestoesDefeito.dialog.descricao")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={adicionar} className="space-y-1.5" noValidate>
          <Label htmlFor="nova-sugestao-defeito">{t("sugestoesDefeito.dialog.novaRotulo")}</Label>
          <div className="flex gap-2">
            <Input
              id="nova-sugestao-defeito"
              value={nova}
              maxLength={SUGESTAO_MAX}
              onChange={(e) => {
                setNova(e.target.value);
                setErroNova(null);
              }}
              placeholder={t("sugestoesDefeito.dialog.novaPlaceholder")}
              aria-invalid={erroNova !== null}
              aria-describedby={erroNova ? "nova-sugestao-defeito-erro" : undefined}
              className="h-11 md:h-10 min-w-0 flex-1 rounded-xl"
            />
            <Button type="submit" disabled={salvando} className="h-11 md:h-10 shrink-0 rounded-xl">
              {t("sugestoesDefeito.dialog.adicionar")}
            </Button>
          </div>
          {erroNova && (
            <p id="nova-sugestao-defeito-erro" role="alert" className="text-xs text-destructive">
              {mensagem(erroNova)}
            </p>
          )}
        </form>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold">
            {t("sugestoesDefeito.dialog.proprias", { total: proprias.length, max: MAX_SUGESTOES_PROPRIAS })}
          </h3>
          {proprias.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("sugestoesDefeito.dialog.nenhumaPropria")}</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {proprias.map((p) =>
                editandoId === p.id ? (
                  <li key={p.id} className="space-y-1.5 p-2">
                    <div className="flex flex-wrap gap-2">
                      <Input
                        value={textoEdicao}
                        maxLength={SUGESTAO_MAX}
                        autoFocus
                        aria-label={t("sugestoesDefeito.dialog.editar", { texto: p.texto })}
                        aria-invalid={erroEdicao !== null}
                        onChange={(e) => {
                          setTextoEdicao(e.target.value);
                          setErroEdicao(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void salvarEdicao(p.id);
                          }
                        }}
                        className="h-11 md:h-9 min-w-0 flex-1 basis-40 rounded-lg"
                      />
                      <div className="flex gap-2">
                        <Button type="button" size="sm" className="h-11 md:h-9" disabled={salvando} onClick={() => void salvarEdicao(p.id)}>
                          {t("sugestoesDefeito.dialog.salvar")}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" className="h-11 md:h-9" onClick={() => setEditandoId(null)}>
                          {t("sugestoesDefeito.dialog.cancelar")}
                        </Button>
                      </div>
                    </div>
                    {erroEdicao && <p role="alert" className="text-xs text-destructive">{mensagem(erroEdicao)}</p>}
                  </li>
                ) : (
                  <li key={p.id} className="flex items-center gap-1 py-1 pl-3 pr-1">
                    <span className="min-w-0 flex-1 break-words text-sm">{p.texto}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 md:h-9 md:w-9 shrink-0"
                      aria-label={t("sugestoesDefeito.dialog.editar", { texto: p.texto })}
                      onClick={() => {
                        setEditandoId(p.id);
                        setTextoEdicao(p.texto);
                        setErroEdicao(null);
                      }}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 md:h-9 md:w-9 shrink-0 text-destructive hover:text-destructive"
                      aria-label={t("sugestoesDefeito.dialog.excluir", { texto: p.texto })}
                      disabled={salvando}
                      onClick={() => void acao(() => sugestoes.excluir(p.id), tS("sugestoesDefeito.dialog.excluida"))}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </li>
                ),
              )}
            </ul>
          )}
        </section>

        <section className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">{t("sugestoesDefeito.dialog.padraoTitulo")}</h3>
              <p className="text-xs text-muted-foreground">{t("sugestoesDefeito.dialog.padraoDescricao")}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 md:h-8 shrink-0 gap-1.5 rounded-lg"
              disabled={!algumaOculta || salvando}
              onClick={() => void acao(() => sugestoes.restaurarPadrao(), tS("sugestoesDefeito.dialog.restaurada"))}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {t("sugestoesDefeito.dialog.restaurar")}
            </Button>
          </div>
          <ul className="divide-y rounded-xl border">
            {padroes.map((p) => (
              <li key={p.chave} className="flex items-center gap-3 pr-3">
                <label
                  htmlFor={`padrao-defeito-${p.chave}`}
                  className={`flex min-h-11 min-w-0 flex-1 cursor-pointer items-center break-words py-1.5 pl-3 text-sm ${p.oculta ? "text-muted-foreground line-through" : ""}`}
                >
                  {p.texto}
                </label>
                <Switch
                  id={`padrao-defeito-${p.chave}`}
                  checked={!p.oculta}
                  disabled={salvando}
                  aria-label={t("sugestoesDefeito.dialog.mostrarPadrao", { texto: p.texto })}
                  onCheckedChange={(mostrar) => void acao(() => sugestoes.alternarPadrao({ chave: p.chave, ocultar: !mostrar }))}
                />
              </li>
            ))}
          </ul>
        </section>

        <DialogFooter>
          <Button type="button" variant="outline" className="h-11 md:h-10 w-full sm:w-auto" onClick={() => onOpenChange(false)}>
            {t("sugestoesDefeito.dialog.fechar")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
