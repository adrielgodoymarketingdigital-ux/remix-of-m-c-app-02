import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import {
  PRECOS_CENTAVOS,
  type PlanoTipoPago,
} from "../_shared/planos-config.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { avisarAdmin } from "../_shared/pagarmeAssinatura.ts";
import { lerChaveCpfHmac } from "../_shared/cpfHmac.ts";
import { processarPedidoPixRenovacao } from "../_shared/descontoPixRenovacao.ts";

// URL do n8n para notificações
const N8N_WEBHOOK_RENOVACAO = "https://n8n.appmec.in/webhook/renovacao-pix";

const PAGARME_API = "https://api.pagar.me/core/v5";

const log = (step: string, details?: unknown) => {
  const d = details ? ` - ${JSON.stringify(details)}` : "";
  console.log(`[PIX-RENOVACAO] ${step}${d}`);
};

const sanitizeDigits = (value?: string | null) => value?.replace(/\D/g, "") ?? "";

const isValidCPF = (cpf: string) => {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(cpf[i]) * (10 - i);
  let digit = (sum * 10) % 11;
  if (digit === 10) digit = 0;
  if (digit !== Number(cpf[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(cpf[i]) * (11 - i);
  digit = (sum * 10) % 11;
  if (digit === 10) digit = 0;
  return digit === Number(cpf[10]);
};

const VALID_PLANS = Object.keys(PRECOS_CENTAVOS) as PlanoTipoPago[];

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { user_id, email, plan_code, cpf } = body as {
      user_id?: string;
      email?: string;
      plan_code?: string;
      cpf?: string;
    };

    if (!user_id || !email || !plan_code || !cpf) {
      return new Response(
        JSON.stringify({ error: "Parâmetros obrigatórios: user_id, email, plan_code, cpf." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!VALID_PLANS.includes(plan_code as PlanoTipoPago)) {
      return new Response(
        JSON.stringify({ error: `plan_code inválido. Valores aceitos: ${VALID_PLANS.join(", ")}` }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const cpfDigits = sanitizeDigits(cpf);
    if (!isValidCPF(cpfDigits)) {
      return new Response(
        JSON.stringify({ error: "Informe um CPF válido para gerar o PIX." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const plano = plan_code as PlanoTipoPago;

    const pagarmeKey = Deno.env.get("PAGARME_SECRET_KEY");
    if (!pagarmeKey) throw new Error("PAGARME_SECRET_KEY não configurada.");

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } }
    );

    // Checagem de consistência (não é autenticação real): confirma que o user_id
    // recebido de fato corresponde ao email informado, buscando em auth.users pelo
    // próprio user_id — não aceitamos o par às cegas. Isso barra o caso simples de
    // alguém enviar um user_id obtido de outra forma sem saber o email verdadeiro
    // associado a ele, mas não impede quem já conhece os dois valores de terceiros.
    const authLookupRes = await fetch(
      `${Deno.env.get("SUPABASE_URL")}/auth/v1/admin/users/${encodeURIComponent(user_id)}`,
      {
        headers: {
          "apikey": Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
          "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""}`,
        },
      }
    );

    if (!authLookupRes.ok) {
      return new Response(
        JSON.stringify({ error: "Usuário não encontrado." }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const authLookupData = await authLookupRes.json();
    const userEmail = authLookupData?.email ?? null;

    if (!userEmail || userEmail.toLowerCase() !== email.trim().toLowerCase()) {
      log("Email não corresponde ao user_id informado", { user_id });
      return new Response(
        JSON.stringify({ error: "Dados não conferem. Verifique seu email e tente novamente." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Buscar dados complementares do usuário
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("nome, celular")
      .eq("user_id", user_id)
      .maybeSingle();

    const customerName = profile?.nome || (userEmail?.split("@")[0] ?? "Cliente");
    const rawPhone = sanitizeDigits(profile?.celular);
    const customerPhone = rawPhone.length >= 10 ? rawPhone : "11999999999";

    // Valor (indicação), pedido, gravação e registro do CPF: _shared/descontoPixRenovacao.ts.
    // Rota pública: a resposta não revela nada da indicação (só valor original e final).
    const pagarmeAuth = btoa(`${pagarmeKey}:`);
    const { corpo, orderId, valorFinalCentavos } = await processarPedidoPixRenovacao(
      {
        userId: user_id,
        userEmail,
        plano,
        cpfDigits,
        cupom: null, // a renovação não recebe cupom
        cliente: { nome: customerName, telefone: customerPhone },
      },
      {
        log,
        lerChave: () => lerChaveCpfHmac(),
        rpc: async (nome, args) => {
          const { data, error } = await supabaseAdmin.rpc(nome, args);
          return { data, error };
        },
        criarPedidoPagarme: async (payload) => {
          const res = await fetch(`${PAGARME_API}/orders`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Basic ${pagarmeAuth}` },
            body: JSON.stringify(payload),
          });
          return { ok: res.ok, status: res.status, data: await res.json() };
        },
        cancelarCobrancaPagarme: async (chargeId) => {
          try {
            const res = await fetch(`${PAGARME_API}/charges/${encodeURIComponent(chargeId)}`, {
              method: "DELETE",
              headers: { Authorization: `Basic ${pagarmeAuth}` },
            });
            log("Cancelamento da cobrança sem registro", { chargeId, status: res.status });
            return res.ok;
          } catch (err) {
            log("Cancelamento da cobrança sem registro falhou", { chargeId, erro: String(err) });
            return false;
          }
        },
        inserirPagamento: async (linha) => {
          const { error } = await supabaseAdmin.from("pagamentos_pix").insert(linha);
          return { error };
        },
        avisarAdmin: (aviso) => avisarAdmin(supabaseAdmin, aviso),
      },
    );

    // Notificar n8n (fire-and-forget)
    fetch(N8N_WEBHOOK_RENOVACAO, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id,
        email: userEmail ?? "",
        nome: profile?.nome ?? "",
        telefone: profile?.celular ?? "",
        valor: valorFinalCentavos / 100,
        plano_tipo: plano,
        pagarme_order_id: orderId,
      }),
    }).catch((err) => log("⚠️ Erro ao notificar n8n (não crítico)", { error: String(err) }));

    return new Response(
      JSON.stringify(corpo),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    log("ERRO", { message: msg });
    return new Response(
      JSON.stringify({ error: msg }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
