import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useDispositivos } from "@/hooks/useDispositivos";
import { formatCurrency } from "@/lib/formatters";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Trash2, RotateCcw, AlertTriangle, Info, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  AVISO_LIXEIRA_VAGA,
  textoVagaNaConfirmacao,
  type ResultadoVerificacaoExclusao,
} from "@/lib/dispositivos/exclusaoPermanente";

interface DispositivoExcluido {
  id: string;
  marca: string;
  modelo: string;
  tipo: string;
  cor?: string;
  condicao: string;
  preco?: number;
  custo?: number;
  quantidade: number;
  deleted_at: string;
  created_at: string | null;
}

/** Diálogo do "Excluir": confere o histórico antes de oferecer a exclusão permanente. */
type EstadoExclusao = { estado: "verificando" } | ResultadoVerificacaoExclusao;

export function SecaoDispositivosExcluidos() {
  const [dispositivos, setDispositivos] = useState<DispositivoExcluido[]>([]);
  const [loading, setLoading] = useState(true);
  const { lojaUserId, podeSincronizarDispositivos, isFuncionario } = useFuncionarioPermissoes();
  const { restaurarDispositivo, verificarExclusaoPermanente, excluirPermanentemente } = useDispositivos();
  const [alvo, setAlvo] = useState<DispositivoExcluido | null>(null);
  // Separado do alvo: o texto continua certo durante a animação de fechar.
  const [dialogoAberto, setDialogoAberto] = useState(false);
  const [exclusao, setExclusao] = useState<EstadoExclusao>({ estado: "verificando" });
  // Aparelho do diálogo aberto agora: a conferência que voltar atrasada (diálogo fechado ou trocado) é ignorada.
  const alvoAtual = useRef<string | null>(null);
  // Sem AlertDialogTrigger (o diálogo abre depois da conferência): o foco volta à mão ao botão de origem.
  const botaoOrigem = useRef<HTMLButtonElement | null>(null);

  const carregarExcluidos = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return;

      const userId = (isFuncionario && podeSincronizarDispositivos && lojaUserId) ? lojaUserId : user.id;

      const { data, error } = await supabase
        .from("dispositivos")
        .select("id, marca, modelo, tipo, cor, condicao, preco, custo, quantidade, deleted_at, created_at")
        .eq("user_id", userId)
        .not("deleted_at", "is", null)
        .order("deleted_at", { ascending: false });

      if (error) throw error;
      setDispositivos((data || []) as DispositivoExcluido[]);
    } catch (error) {
      console.error("Erro ao carregar dispositivos excluídos:", error);
    } finally {
      setLoading(false);
    }
  }, [lojaUserId, podeSincronizarDispositivos, isFuncionario]);

  useEffect(() => {
    carregarExcluidos();
  }, [carregarExcluidos]);

  const handleRestaurar = async (id: string) => {
    await restaurarDispositivo(id);
    await carregarExcluidos();
  };

  const fecharExclusao = () => {
    alvoAtual.current = null;
    setDialogoAberto(false);
  };

  const abrirExclusao = async (d: DispositivoExcluido, botao: HTMLButtonElement) => {
    botaoOrigem.current = botao;
    alvoAtual.current = d.id;
    setAlvo(d);
    setDialogoAberto(true);
    setExclusao({ estado: "verificando" });
    const resultado = await verificarExclusaoPermanente(d.id);
    if (alvoAtual.current === d.id) setExclusao(resultado);
  };

  const handleExcluirPermanente = async (id: string) => {
    fecharExclusao();
    await excluirPermanentemente(id);
    await carregarExcluidos();
  };

  if (loading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
      </div>
    );
  }

  if (dispositivos.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <Trash2 className="h-12 w-12 mx-auto mb-4 opacity-50" />
        <p className="text-lg font-medium">Nenhum dispositivo na lixeira</p>
        <p className="text-sm">Dispositivos excluídos aparecerão aqui</p>
      </div>
    );
  }

  const condicaoLabel: Record<string, string> = {
    novo: "Novo",
    semi_novo: "Semi-novo",
    usado: "Usado",
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>{dispositivos.length} dispositivo(s) na lixeira</span>
      </div>
      <p
        data-aviso-vaga-lixeira
        className="flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground mb-2"
      >
        <Info className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          {AVISO_LIXEIRA_VAGA} Aparelhos com venda ou OS ligada ficam na lixeira para preservar o histórico.
        </span>
      </p>

      {dispositivos.map((d) => (
        <div
          key={d.id}
          data-item-lixeira={d.id}
          className="flex flex-col gap-3 p-4 border rounded-lg bg-muted/30 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 flex-1">
            <div className="font-medium break-words">{d.marca} {d.modelo}</div>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <Badge variant="outline">{d.tipo}</Badge>
              {d.cor && <Badge variant="secondary">{d.cor}</Badge>}
              <Badge variant="secondary">{condicaoLabel[d.condicao] || d.condicao}</Badge>
              <span className="text-sm text-muted-foreground">
                Qtd: {d.quantidade}
              </span>
            </div>
            <div className="flex items-center gap-x-4 gap-y-1 mt-1 flex-wrap text-sm text-muted-foreground">
              {d.preco != null && <span>Preço: {formatCurrency(d.preco)}</span>}
              <span>
                Excluído em: {format(new Date(d.deleted_at), "dd/MM/yyyy HH:mm", { locale: ptBR })}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleRestaurar(d.id)}
              className="gap-1 flex-1 h-11 sm:h-9 sm:flex-none"
            >
              <RotateCcw className="h-4 w-4" />
              Restaurar
            </Button>

            <Button
              variant="destructive"
              size="sm"
              className="gap-1 flex-1 h-11 sm:h-9 sm:flex-none"
              data-excluir-permanente={d.id}
              onClick={(e) => abrirExclusao(d, e.currentTarget)}
            >
              <Trash2 className="h-4 w-4" />
              Excluir
            </Button>
          </div>
        </div>
      ))}

      <AlertDialog open={dialogoAberto} onOpenChange={(aberto) => { if (!aberto) fecharExclusao(); }}>
        <AlertDialogContent
          data-dialogo-exclusao={exclusao.estado}
          onCloseAutoFocus={(e) => {
            const botao = botaoOrigem.current;
            if (botao?.isConnected) {
              e.preventDefault();
              botao.focus();
            }
          }}
        >
          {exclusao.estado === "verificando" ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Excluir permanentemente?</AlertDialogTitle>
                <AlertDialogDescription className="flex items-center gap-2" role="status">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Conferindo o histórico do aparelho…
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
              </AlertDialogFooter>
            </>
          ) : exclusao.estado === "liberado" ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Excluir permanentemente?</AlertDialogTitle>
                <AlertDialogDescription>
                  Esta ação não pode ser desfeita. O dispositivo <strong>{alvo?.marca} {alvo?.modelo}</strong> será removido permanentemente do sistema.{" "}
                  {textoVagaNaConfirmacao(alvo?.created_at)}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => alvo && handleExcluirPermanente(alvo.id)}
                  className="bg-destructive hover:bg-destructive/90"
                >
                  Excluir Permanentemente
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {exclusao.estado === "bloqueado" ? "Exclusão permanente bloqueada" : "Não foi possível conferir"}
                </AlertDialogTitle>
                <AlertDialogDescription>{exclusao.mensagem}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Entendi</AlertDialogCancel>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
