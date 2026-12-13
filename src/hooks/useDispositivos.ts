import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Dispositivo } from "@/types/dispositivo";
import { useAssinatura } from "./useAssinatura";
import { useEventTracking } from "./useEventTracking";
import { useConfetti } from "./useConfetti";
import { useFuncionarioPermissoes } from "./useFuncionarioPermissoes";
import { withRetry, classifyError, shouldSuppressToast } from "@/lib/supabase-retry";
import { useResolvedUserId, useEmpresaFiltro } from "./useResolvedUserId";
import { deveIrParaOSAposCadastrarDispositivo } from "@/lib/onboarding/redirecionamentoOnboarding";
import { formatarRenovacao } from "@/lib/assinatura/limiteDispositivosPeriodo";
import {
  ehErroDeVinculo,
  MENSAGEM_BLOQUEIO_EXCLUSAO,
  resultadoVerificacao,
  type ResultadoVerificacaoExclusao,
} from "@/lib/dispositivos/exclusaoPermanente";

export interface OpcoesCriarDispositivo {
  /** false quando o cadastro está aninhado em outro formulário (ver deveIrParaOSAposCadastrarDispositivo). */
  redirecionarOnboarding?: boolean;
  /**
   * true = cadastro feito por outra tela como parte de um registro maior (ex.: a
   * cópia de aparelho vendido na compra): sem toast de sucesso, confete,
   * onboarding nem evento de "dispositivo cadastrado". Limite do plano e erros iguais.
   */
  silencioso?: boolean;
}

export function useDispositivos() {
  const [dispositivos, setDispositivos] = useState<Dispositivo[]>([]);
  const [loading, setLoading] = useState(true);
  const { podeCadastrarDispositivo, limites, periodoDispositivos } = useAssinatura();
  const { trackDispositivoCadastrado } = useEventTracking();
  const { disparar: dispararConfetti } = useConfetti();
  const { lojaUserId, podeSincronizarDispositivos, isFuncionario } = useFuncionarioPermissoes();
  const resolvedUserIdFromContext = useResolvedUserId();
  const empresaFiltro = useEmpresaFiltro();
  const navigate = useNavigate();

  const carregarDispositivos = useCallback(async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;

      if (!user) {
        setLoading(false);
        return;
      }

      const userId = resolvedUserIdFromContext
        ?? ((isFuncionario && podeSincronizarDispositivos && lojaUserId) ? lojaUserId : user.id);

      const data = await withRetry(async () => {
        let query = supabase
          .from("dispositivos")
          .select(`
            *,
            fornecedores (nome),
            dispositivo_imeis (id, imei, vendido)
          `)
          .eq("user_id", userId)
          .eq("vendido", false)
          .is("deleted_at", null)
          .order("marca", { ascending: true })
          .order("modelo", { ascending: true });
        if (empresaFiltro) query = query.or(`empresa_id.eq.${empresaFiltro},empresa_id.is.null`);
        const { data, error } = await query;
        if (error) throw error;
        return data;
      }, 'useDispositivos.carregarDispositivos');

      const mappedData = (data || []).map((d: any) => ({
        ...d,
        imeis: (d.dispositivo_imeis || [])
          .filter((i: any) => !i.vendido)
          .map((i: any) => i.imei),
      }));
      setDispositivos(mappedData as Dispositivo[]);
    } catch (error: unknown) {
      if (!shouldSuppressToast(error)) {
        const { userMessage } = classifyError(error);
        toast({
          title: "Erro ao carregar dispositivos",
          description: userMessage,
          variant: "destructive",
        });
      }
    } finally {
      setLoading(false);
    }
  }, [lojaUserId, podeSincronizarDispositivos, isFuncionario, resolvedUserIdFromContext, empresaFiltro]);

  const criarDispositivo = async (
    dados: any,
    { redirecionarOnboarding = true, silencioso = false }: OpcoesCriarDispositivo = {},
  ): Promise<Dispositivo | null> => {
    try {
      // Obter user_id do usuário autenticado
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast({
          title: "Erro de autenticação",
          description: "Por favor, faça login novamente.",
          variant: "destructive",
        });
        return null;
      }

      // Verificar limite do plano
      const podeAdicionar = await podeCadastrarDispositivo();
      if (!podeAdicionar) {
        const limiteTexto = limites.dispositivos === -1 
          ? "ilimitado" 
          : limites.dispositivos.toString();
        toast({
          title: "Limite de dispositivos atingido",
          // Com limite por período (marca na assinatura), o texto diz quando renova.
          description: periodoDispositivos
            ? `Seu plano permite até ${limiteTexto} dispositivos por período. O limite renova em ${formatarRenovacao(periodoDispositivos)}.`
            : `Seu plano atual permite até ${limiteTexto} dispositivos. Faça upgrade para adicionar mais!`,
          variant: "destructive",
        });
        return null;
      }

      // Usar ID do dono se funcionário tem permissão
      const userId = (isFuncionario && podeSincronizarDispositivos && lojaUserId) ? lojaUserId : user.id;

      // Garantir compatibilidade entre foto_url e fotos + adicionar user_id
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { imeis: _imeis, ...dadosSemImeis } = dados;
      const dadosAjustados = {
        ...dadosSemImeis,
        foto_url: dados.foto_url || dados.fotos?.[0] || null,
        fotos: dados.fotos || (dados.foto_url ? [dados.foto_url] : []),
        fornecedor_id: dados.fornecedor_id || null,
        user_id: userId,
        codigo_barras: dados.codigo_barras || null,
      };

      const { data, error } = await supabase
        .from("dispositivos")
        .insert(dadosAjustados)
        .select(`
          *,
          fornecedores (nome)
        `)
        .single();

      if (error) throw error;

      // Salvar IMEIs individuais se informados
      if (data?.id && dados.imeis && dados.imeis.length > 0) {
        const imeisParaInserir = dados.imeis
          .filter((imei: string) => imei.trim())
          .map((imei: string) => ({ dispositivo_id: data.id, imei: imei.trim() }));
        if (imeisParaInserir.length > 0) {
          await supabase.from("dispositivo_imeis").insert(imeisParaInserir);
        }
      }

      if (!silencioso) {
        toast({
          title: "Dispositivo cadastrado",
          description: "O dispositivo foi cadastrado com sucesso.",
        });
      }

      // Tracking de evento e atualização do onboarding
      if (data?.id && !silencioso) {
        trackDispositivoCadastrado(data.id);
        // Verificar se precisa navegar para próximo passo
        const { data: onboardingData } = await supabase
          .from('user_onboarding')
          .select('step_os_criada')
          .eq('user_id', user.id)
          .maybeSingle();
        
        // Atualizar progresso do onboarding
        await supabase.rpc('update_onboarding_step', {
          _user_id: user.id,
          _step: 'dispositivo_cadastrado'
        });

        // Disparar confetti de celebração
        dispararConfetti('celebracao');

        // Navegar para próximo passo se ainda não criou OS
        if (deveIrParaOSAposCadastrarDispositivo(onboardingData?.step_os_criada, redirecionarOnboarding)) {
          setTimeout(() => navigate('/os'), 800);
        }
      }

      await carregarDispositivos();
      return data as Dispositivo;
    } catch (error: any) {
      console.error("Erro ao cadastrar dispositivo:", error);
      
      let descricao = "Não foi possível cadastrar o dispositivo.";
      if (error?.code === "42501") {
        descricao = "Erro de permissão. Por favor, faça login novamente.";
      }
      
      toast({
        title: "Erro ao cadastrar dispositivo",
        description: descricao,
        variant: "destructive",
      });
      return null;
    }
  };

  const atualizarDispositivo = async (id: string, dados: any) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      // Usar ID do dono se funcionário tem permissão
      const userId = (isFuncionario && podeSincronizarDispositivos && lojaUserId) ? lojaUserId : user.id;

      // Garantir compatibilidade entre foto_url e fotos
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { imeis: _imeis2, ...dadosSemImeis2 } = dados;
      const dadosAjustados = {
        ...dadosSemImeis2,
        foto_url: dados.foto_url || dados.fotos?.[0] || null,
        fotos: dados.fotos || (dados.foto_url ? [dados.foto_url] : []),
        fornecedor_id: dados.fornecedor_id || null,
        codigo_barras: dados.codigo_barras || null,
      };

      const { error } = await supabase
        .from("dispositivos")
        .update(dadosAjustados)
        .eq("id", id)
        .eq("user_id", userId);

      if (error) throw error;

      // Sincronizar IMEIs: apagar apenas os não-vendidos e reinserir
      if (dados.imeis !== undefined) {
        await supabase
          .from("dispositivo_imeis")
          .delete()
          .eq("dispositivo_id", id)
          .eq("vendido", false);
        const imeisParaInserir = (dados.imeis as string[])
          .filter((imei: string) => imei.trim())
          .map((imei: string) => ({ dispositivo_id: id, imei: imei.trim() }));
        if (imeisParaInserir.length > 0) {
          await supabase.from("dispositivo_imeis").insert(imeisParaInserir);
        }
      }

      toast({
        title: "Dispositivo atualizado",
        description: "O dispositivo foi atualizado com sucesso.",
      });

      await carregarDispositivos();
    } catch (error) {
      console.error("Erro ao atualizar dispositivo:", error);
      toast({
        title: "Erro ao atualizar dispositivo",
        description: "Não foi possível atualizar o dispositivo.",
        variant: "destructive",
      });
    }
  };

  const excluirDispositivo = async (id: string) => {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = (isFuncionario && podeSincronizarDispositivos && lojaUserId) ? lojaUserId : user.id;

      // Soft delete - mover para lixeira
      const { error } = await supabase
        .from("dispositivos")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id)
        .eq("user_id", userId);

      if (error) throw error;

      toast({
        title: "Dispositivo movido para lixeira",
        description: "O dispositivo foi movido para a lixeira. Você pode restaurá-lo ou excluí-lo permanentemente.",
      });

      await carregarDispositivos();
    } catch (error) {
      console.error("Erro ao excluir dispositivo:", error);
      toast({
        title: "Erro ao excluir dispositivo",
        description: "Não foi possível excluir o dispositivo.",
        variant: "destructive",
      });
    }
  };

  const restaurarDispositivo = async (id: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = (isFuncionario && podeSincronizarDispositivos && lojaUserId) ? lojaUserId : user.id;

      const { error } = await supabase
        .from("dispositivos")
        .update({ deleted_at: null })
        .eq("id", id)
        .eq("user_id", userId);

      if (error) throw error;

      toast({
        title: "Dispositivo restaurado",
        description: "O dispositivo foi restaurado com sucesso.",
      });

      await carregarDispositivos();
    } catch (error) {
      console.error("Erro ao restaurar dispositivo:", error);
      toast({
        title: "Erro ao restaurar",
        description: "Não foi possível restaurar o dispositivo.",
        variant: "destructive",
      });
    }
  };

  /**
   * Aparelho com venda, troca ou IMEI vendido ligado não é excluído
   * permanentemente (fica na lixeira). Ver src/lib/dispositivos/exclusaoPermanente.ts.
   */
  const verificarExclusaoPermanente = async (id: string): Promise<ResultadoVerificacaoExclusao> => {
    try {
      // Três consultas inline (helper genérico sobre o builder dá TS2589).
      const [vendas, trocas, imeisVendidos] = await Promise.all([
        supabase.from("vendas").select("id", { count: "exact", head: true }).eq("dispositivo_id", id),
        supabase.from("vendas_trocas").select("id", { count: "exact", head: true }).eq("dispositivo_entrada_id", id),
        supabase.from("dispositivo_imeis").select("id", { count: "exact", head: true }).eq("dispositivo_id", id).eq("vendido", true),
      ]);
      return resultadoVerificacao({ vendas, trocas, imeisVendidos });
    } catch (error) {
      return resultadoVerificacao({
        vendas: { count: null, error },
        trocas: { count: null, error },
        imeisVendidos: { count: null, error },
      });
    }
  };

  /** true quando o aparelho foi apagado. A exclusão permanente não libera vaga do plano (trigger no banco). */
  const excluirPermanentemente = async (id: string): Promise<boolean> => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const userId = (isFuncionario && podeSincronizarDispositivos && lojaUserId) ? lojaUserId : user.id;

      // Confere ANTES de apagar: a troca (SET NULL) e o IMEI (CASCADE) o banco não barra.
      const verificacao = await verificarExclusaoPermanente(id);
      if (verificacao.estado !== "liberado") {
        toast({
          title: verificacao.estado === "bloqueado" ? "Aparelho mantido na lixeira" : "Não foi possível excluir",
          description: verificacao.mensagem,
          variant: verificacao.estado === "bloqueado" ? "default" : "destructive",
        });
        return false;
      }

      const { error } = await supabase
        .from("dispositivos")
        .delete()
        .eq("id", id)
        .eq("user_id", userId);

      if (error) throw error;

      toast({
        title: "Dispositivo excluído permanentemente",
        description: "O dispositivo foi removido definitivamente.",
      });
      return true;
    } catch (error) {
      console.error("Erro ao excluir permanentemente:", error);
      // Venda criada entre a conferência e o delete: o banco barra (FK) e a mensagem é a mesma.
      if (ehErroDeVinculo(error)) {
        toast({ title: "Aparelho mantido na lixeira", description: MENSAGEM_BLOQUEIO_EXCLUSAO });
        return false;
      }
      toast({
        title: "Erro ao excluir",
        description: "Não foi possível excluir o dispositivo permanentemente.",
        variant: "destructive",
      });
      return false;
    }
  };

  useEffect(() => {
    carregarDispositivos();
  }, [carregarDispositivos]);

  return {
    dispositivos,
    loading,
    carregarDispositivos,
    criarDispositivo,
    atualizarDispositivo,
    excluirDispositivo,
    restaurarDispositivo,
    verificarExclusaoPermanente,
    excluirPermanentemente,
  };
}
