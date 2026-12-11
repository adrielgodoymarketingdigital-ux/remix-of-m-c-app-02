import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import {
  PRECOS_CENTAVOS,
  type PlanoTipoPago,
} from "../_shared/planos-config.ts";
import { detectarRajadaSuspeita, marcarContaSuspeita } from "../_shared/antiRajadaCadastro.ts";
import { validarTurnstile } from "../_shared/turnstile.ts";
import { avisarAdmin } from "../_shared/pagarmeAssinatura.ts";
import { lerChaveCpfHmac } from "../_shared/cpfHmac.ts";
import { type AssinaturaAtual, type CupomBanco, processarPedidoPix } from "../_shared/descontoPix.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const PAGARME_API = "https://api.pagar.me/core/v5";

const log = (step: string, details?: unknown) => {
  const d = details ? ` - ${JSON.stringify(details)}` : "";
  console.log(`[CREATE-PIX-ORDER] ${step}${d}`);
};

const VALID_PLANS = Object.keys(PRECOS_CENTAVOS) as PlanoTipoPago[];

const sanitizeDigits = (value?: string | null) => value?.replace(/\D/g, "") ?? "";

const isValidCPF = (cpf: string) => {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(cpf[i]) * (10 - i);
  }

  let digit = (sum * 10) % 11;
  if (digit === 10) digit = 0;
  if (digit !== Number(cpf[9])) {
    return false;
  }

  sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(cpf[i]) * (11 - i);
  }

  digit = (sum * 10) % 11;
  if (digit === 10) digit = 0;

  return digit === Number(cpf[10]);
};

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // ── 1. Autenticação ──────────────────────────────────────────────
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return json({ error: "Unauthorized" }, 401);
    }

    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: userData, error: userError } =
      await supabaseClient.auth.getUser();

    if (userError || !userData?.user) {
      return json({ error: "Unauthorized" }, 401);
    }

    const userId = userData.user.id as string;
    const userEmail = userData.user.email as string;

    if (!userId || !userEmail) {
      throw new Error("Usuário não autenticado.");
    }
    log("Usuário autenticado", { userId });

    // ── 2. Validar body ──────────────────────────────────────────────
    const body = await req.json();
    const { plan_code, cpf, coupon_id, turnstile_token, simular, user_id } = body as {
      plan_code?: string;
      cpf?: string;
      coupon_id?: string | null;
      turnstile_token?: string;
      /** true = só calcula o valor e o desconto: sem Pagar.me, sem gravar nada. */
      simular?: boolean;
      /** Só com simular, e só para admin: simula para outra conta. */
      user_id?: string;
    };
    const ehSimulacao = simular === true;

    const supabaseUrlEnv = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKeyEnv = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabaseAdmin = createClient(supabaseUrlEnv, serviceRoleKeyEnv);

    // Simular não cobra nem grava: fica fora do Turnstile e do anti-rajada.
    if (!ehSimulacao) {
      // ── 2a. Turnstile (mitigação anti-carding, 2026-09-09) ────────────
      const ipCliente = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for") ?? undefined;
      if (!(await validarTurnstile(turnstile_token, ipCliente))) {
        log("Turnstile inválido", { userId });
        return json({ error: "Verificação de segurança falhou. Recarregue a página e tente novamente." }, 403);
      }

      // ── 2b. Rate limit anti-fraude (mitigação rápida, 2026-09-09) ─────
      if (await detectarRajadaSuspeita(supabaseUrlEnv, serviceRoleKeyEnv, userId)) {
        await marcarContaSuspeita(supabaseUrlEnv, serviceRoleKeyEnv, userId);
        log("Bloqueado por rate limit anti-fraude", { userId });
        return json({ error: "Não foi possível processar sua solicitação. Tente novamente mais tarde ou contate o suporte." }, 429);
      }
    }

    if (!plan_code || !VALID_PLANS.includes(plan_code as PlanoTipoPago)) {
      log("plan_code inválido", { plan_code });
      return json({ error: `plan_code inválido. Valores aceitos: ${VALID_PLANS.join(", ")}` }, 400);
    }

    // Simular para outra conta: só admin (conferido no servidor).
    let alvoId = userId;
    if (ehSimulacao && user_id && user_id !== userId) {
      const { data: ehAdmin, error: erroAdmin } = await supabaseAdmin.rpc("has_role", { _user_id: userId, _role: "admin" });
      if (erroAdmin || ehAdmin !== true) {
        log("Simulação para outra conta negada", { userId });
        return json({ error: "Sem permissão para simular para outra conta." }, 403);
      }
      alvoId = user_id;
    }

    const cpfDigits = sanitizeDigits(cpf);
    if (!ehSimulacao && !isValidCPF(cpfDigits)) {
      return json({ error: "Informe um CPF válido para gerar o PIX." }, 400);
    }

    const plano = plan_code as PlanoTipoPago;
    log("Plano validado", { plano, simular: ehSimulacao });

    // ── 3. Chave Pagar.me e dados do cliente (só no pedido real) ──────
    let pagarmeKey = "";
    let cliente: { nome: string; telefone: string } | undefined;
    if (!ehSimulacao) {
      pagarmeKey = Deno.env.get("PAGARME_SECRET_KEY") ?? "";
      if (!pagarmeKey) {
        throw new Error("PAGARME_SECRET_KEY não configurada.");
      }

      const { data: profile } = await supabaseClient
        .from("profiles")
        .select("nome, celular")
        .eq("user_id", userId)
        .maybeSingle();

      const rawPhone = sanitizeDigits(profile?.celular);
      cliente = {
        nome: profile?.nome || userEmail.split("@")[0],
        telefone: rawPhone.length >= 10 ? rawPhone : "11999999999",
      };

      log("Dados do cliente", {
        customerName: cliente.nome,
        phoneLength: rawPhone.length,
        usingFallback: rawPhone.length < 10,
        cpfProvided: true,
      });
    }
    const pagarmeAuth = btoa(`${pagarmeKey}:`);

    // ── 4. Valor (pro-rata, cupom, indicação), pedido e gravação ──────
    const resposta = await processarPedidoPix(
      {
        userId: alvoId,
        userEmail,
        plano,
        cpfDigits: ehSimulacao ? null : cpfDigits,
        couponId: coupon_id ?? null,
        simular: ehSimulacao,
        cliente,
      },
      {
        log,
        lerChave: () => lerChaveCpfHmac(),
        rpc: async (nome, args) => {
          const { data, error } = await supabaseAdmin.rpc(nome, args);
          return { data, error };
        },
        buscarAssinaturaAtual: async (id) => {
          const { data } = await supabaseAdmin
            .from("assinaturas")
            .select("plano_tipo, status, data_inicio, data_fim")
            .eq("user_id", id)
            .in("status", ["active", "trialing"])
            .limit(1)
            .maybeSingle();
          return (data as AssinaturaAtual | null) ?? null;
        },
        buscarCupom: async (id) => {
          const { data } = await supabaseAdmin
            .from("cupons")
            .select("tipo, valor")
            .eq("id", id)
            .maybeSingle();
          return (data as CupomBanco | null) ?? null;
        },
        criarPedidoPagarme: async (payload) => {
          const res = await fetch(`${PAGARME_API}/orders`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Basic ${pagarmeAuth}`,
            },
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

    return json(resposta, 200);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    log("ERRO", { message: msg });

    const status =
      msg.includes("CPF válido") ||
      msg.includes("gateway recusou") ||
      msg.includes("Não foi possível gerar o PIX")
        ? 400
        : 500;

    return json({ error: msg }, status);
  }
});
