import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { lerRefPendente, limparRefPendente, respostaEncerraRef } from "@/lib/indicacao/refPendente";

// Usuários já tentados nesta abertura do app. O auth-js dispara SIGNED_IN a
// cada volta de foco da aba; sem isto cada foco gastaria uma das 10 tentativas
// que a RPC aceita por conta.
const tentados = new Set<string>();

async function tentarVincular(userId: string): Promise<void> {
  if (tentados.has(userId)) return;
  const ref = lerRefPendente();
  if (!ref) return;
  tentados.add(userId);

  const { data, error } = await supabase.rpc("indicacao_vincular", { p_codigo: ref.codigo });
  if (error) {
    // Falha de rede/servidor: o ref fica guardado para a próxima abertura.
    console.warn("[indicacao] vínculo não concluído:", error.message);
    return;
  }
  if (respostaEncerraRef(data)) limparRefPendente();
}

/**
 * Sem tela. Com sessão e um ?ref= guardado (lib/indicacao/refPendente),
 * vincula a conta a quem indicou — uma vez. Cobre todos os cadastros (Auth,
 * CadastroTrial, CadastroPlano, CompletarCadastro, ?intl=1), porque roda no
 * primeiro login depois do cadastro. Quem decide se vale (conta nova,
 * auto-indicação, funcionário...) é a RPC indicacao_vincular.
 */
export function VincularIndicacaoPendente() {
  useEffect(() => {
    let ativo = true;
    supabase.auth.getSession().then(({ data }) => {
      const id = data.session?.user?.id;
      if (ativo && id) void tentarVincular(id);
    });
    const { data: inscricao } = supabase.auth.onAuthStateChange((evento, sessao) => {
      if ((evento === "SIGNED_IN" || evento === "INITIAL_SESSION") && sessao?.user?.id) {
        void tentarVincular(sessao.user.id);
      }
    });
    return () => {
      ativo = false;
      inscricao.subscription.unsubscribe();
    };
  }, []);

  return null;
}
