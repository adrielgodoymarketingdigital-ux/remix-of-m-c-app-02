// Fluxo de fiscal-empresa-criar (etapa 3), com dependências injetadas para os
// testes (criarEmpresa.test.ts). index.ts só liga aos clientes reais.
//
// Ordem CRÍTICA (a chave da empresa só vem inteira na resposta da criação):
//   1. Travas: admin, matriz, homologação; idempotência (já tem spedy_company_id
//      -> devolve o estado, sem chamar o emissor).
//   2. Valida os dados da loja e a chave mestra ANTES de chamar o emissor
//      (sem chave mestra não há onde guardar a chave: nem tenta criar).
//   3. Reserva em fiscal_segredos (api_key_cifrada = "reserva:<data>"), de forma
//      atômica: duas abas ao mesmo tempo -> só uma cria a empresa.
//   4. Cria a empresa no emissor (chave da titular).
//   5. Cifra a chave e grava em fiscal_segredos no lugar da reserva — ANTES de
//      qualquer outra coisa.
//   6. Só então grava spedy_company_id em fiscal_config.
//   7. SÓ para dono de loja (nunca admin/titular): deixa a NFS-e da empresa no sandbox
//      em homologação + Emissor Nacional (configurarNfse.ts). Falhou: a conexão vale do
//      mesmo jeito, a resposta traz nfseConfigurada = false e Conectar de novo tenta outra vez.
//
// Modo titular (antes do passo 3): a loja do dono da conta no emissor já É a
// empresa titular, e criar outra com o mesmo CNPJ é recusado. Por isso, antes de
// reservar, lê a titular no emissor (id do secret SPEDY_SANDBOX_TITULAR_ID, chave
// SPEDY_SANDBOX_API_KEY). CNPJ da matriz (do banco) IGUAL ao que o emissor devolve
// -> vincula a titular (spedy_company_id = id da titular, marcador
// MARCADOR_TITULAR em fiscal_segredos), SEM chamar POST /companies. CNPJ
// diferente -> fluxo normal. Secret ausente ou consulta falhando -> falha fechada
// (nada é reservado nem criado), para nunca criar uma duplicada da titular.
// Falhas:
//   - emissor recusou com certeza (4xx): apaga a reserva; dá para tentar de novo.
//   - resultado incerto (tempo esgotado, rede, 5xx, resposta sem chave): a reserva
//     fica e novas tentativas são recusadas — a empresa pode existir no emissor.
//   - falha ao gravar a chave ou o id: erro explícito de intervenção; o log leva o
//     id da empresa (não é segredo), NUNCA a chave.
import {
  autenticarDonoLiberado,
  comTratamento,
  type DependenciasFiscais,
  estadoDaConfig,
  json,
  lerMatrizHomologacao,
  lerSegredo,
  type Linha,
  MARCADOR_TITULAR,
  MSG,
  PREFIXO_RESERVA,
} from "../_shared/fiscal/acesso.ts";
import { cifrar, ErroCifra, pareceCifrado } from "../_shared/fiscal/cifra.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";
import { vincularTitular } from "./vincularTitular.ts";
import { montarDadosEmpresa } from "./montarDados.ts";

export type Dependencias = DependenciasFiscais & {
  agora?: () => Date;
  /** Ajusta a NFS-e da empresa no sandbox. Ausente = não configura (nada muda). */
  configurarNfse?: (empresaId: string) => Promise<unknown>;
  /** Ainda cabe empresa na conta de testes do emissor? Ausente ou com erro = segue (o emissor decide). */
  vagaLivre?: () => Promise<boolean>;
};

export const MSG_CRIAR = {
  faltando: "Faltam dados da loja para conectar ao emissor.",
  emAndamento:
    "Já existe uma conexão em andamento ou interrompida para esta loja. Se não terminar em alguns minutos, precisa de intervenção do suporte (não tente de novo).",
  chaveSemVinculo:
    "A empresa já foi criada no emissor e a chave está salva, mas o vínculo não foi gravado. Precisa de intervenção do suporte (não tente de novo).",
  incerto:
    "Não deu para confirmar se a empresa foi criada no emissor. Não tente de novo: precisa de intervenção do suporte para conferir.",
  chaveNaoSalva:
    "A empresa foi criada no emissor, mas a chave de acesso NÃO foi salva. Precisa de intervenção do suporte (não tente de novo).",
  vinculoNaoSalvo:
    "A empresa foi criada no emissor e a chave foi salva, mas o vínculo com a loja não foi gravado. Precisa de intervenção do suporte (não tente de novo).",
  semVaga:
    "As vagas para conectar novas lojas estão cheias no momento. O suporte já foi avisado. Nada foi criado; tente de novo mais tarde.",
  titularConsultaFalhou: "Nada foi criado. Tente de novo em instantes.",
  titularCnpjMudou:
    "Esta loja estava sendo vinculada à empresa titular do emissor, mas o CNPJ do cadastro mudou. Precisa de intervenção do suporte (não tente de novo).",
} as const;

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const agora = deps.agora ?? (() => new Date());

  /** Passo 7. Nunca derruba a conexão, que já está gravada. Admin: nada é chamado e a resposta não muda. */
  const configurarNfse = async (papel: "admin" | "dono", configId: string, empresaId: string): Promise<{ nfseConfigurada?: boolean }> => {
    if (papel !== "dono" || !deps.configurarNfse) return {};
    try {
      await deps.configurarNfse(empresaId);
      return { nfseConfigurada: true };
    } catch (err) {
      log("NFS-e do sandbox não configurada", {
        configId,
        motivo: err instanceof ErroProvedor ? err.motivo : "inesperado",
        status: err instanceof ErroProvedor ? err.status : undefined,
      });
      return { nfseConfigurada: false };
    }
  };

  return comTratamento("fiscal-empresa-criar", deps, async (req) => {
    const { userId, papel } = await autenticarDonoLiberado(req, deps);
    const config = await lerMatrizHomologacao(deps, userId);
    const configId = String(config.id);

    // Idempotente: já conectada -> devolve o estado atual, sem chamar o emissor.
    if (config.spedy_company_id) {
      return json({ config: estadoDaConfig(config), jaConectada: true, ...(await configurarNfse(papel, configId, String(config.spedy_company_id))) });
    }

    const segredo = await lerSegredo(deps, configId);
    const atual = segredo?.api_key_cifrada as string | null | undefined;
    if (pareceCifrado(atual)) return json({ error: MSG_CRIAR.chaveSemVinculo }, 409);
    if (typeof atual === "string" && atual.startsWith(PREFIXO_RESERVA)) return json({ error: MSG_CRIAR.emAndamento }, 409);

    const loja = await deps.db.from("configuracoes_loja").select("*").eq("user_id", userId).is("empresa_id", null)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (loja.error) throw new Error(loja.error.message);
    const montagem = montarDadosEmpresa(config, (loja.data as Linha | null) ?? null);
    if (!montagem.ok) return json({ error: MSG_CRIAR.faltando, faltando: montagem.faltando }, 400);

    // Modo titular: SEMPRE confere a titular antes de reservar ou criar. Falha fechada.
    const titularId = deps.titularId().trim();
    if (!titularId) {
      log("SPEDY_SANDBOX_TITULAR_ID ausente; nada foi criado", { configId });
      return json({ error: MSG.titularNaoConfigurada }, 500);
    }
    let cnpjTitular: string;
    try {
      cnpjTitular = (await deps.provedor.lerEmpresaTitular(titularId)).cnpj;
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      log("consulta da empresa titular falhou; nada foi criado", { configId, motivo: err.motivo, status: err.status });
      return json({ error: `${err.message} ${MSG_CRIAR.titularConsultaFalhou}` }, 502);
    }
    // CNPJ da matriz vem do banco (montagem), o da titular vem do emissor; nada do navegador.
    if (cnpjTitular === montagem.dados.cnpj) {
      return await vincularTitular(deps, { userId, config, segredo, titularId });
    }
    if (atual === MARCADOR_TITULAR) {
      log("INTERVENCAO: marcador da titular, mas o CNPJ da loja não é mais o da titular", { configId });
      return json({ error: MSG_CRIAR.titularCnpjMudou }, 409);
    }

    // Falha fechada: sem chave mestra válida não há como guardar a chave da empresa.
    let chaveMestra: CryptoKey;
    try {
      chaveMestra = await deps.chaveMestra();
    } catch (err) {
      if (err instanceof ErroCifra) {
        log("chave mestra indisponível", { configId });
        return json({ error: MSG.cifraServidor }, 500);
      }
      throw err;
    }

    // Só para dono: sem vaga na conta de testes, para antes de reservar e de chamar o emissor.
    if (papel === "dono" && deps.vagaLivre) {
      const livre = await deps.vagaLivre().catch(() => {
        log("vagas de teste não conferidas", { configId });
        return true;
      });
      if (!livre) {
        log("sem vaga de teste; nada foi criado", { configId });
        return json({ error: MSG_CRIAR.semVaga, motivo: "sem_vaga" }, 409);
      }
    }

    // Reserva atômica.
    const reserva = `${PREFIXO_RESERVA}${agora().toISOString()}`;
    if (segredo) {
      const up = await deps.db.from("fiscal_segredos").update({ api_key_cifrada: reserva })
        .eq("config_id", configId).is("api_key_cifrada", null).select("id");
      if (up.error) throw new Error(up.error.message);
      if (!up.data || up.data.length === 0) return json({ error: MSG_CRIAR.emAndamento }, 409);
    } else {
      const ins = await deps.db.from("fiscal_segredos").insert({ config_id: configId, api_key_cifrada: reserva });
      if (ins.error) {
        if (ins.error.code === "23505") return json({ error: MSG_CRIAR.emAndamento }, 409);
        throw new Error(ins.error.message);
      }
    }
    const desfazerReserva = async () => {
      const del = await deps.db.from("fiscal_segredos").update({ api_key_cifrada: null })
        .eq("config_id", configId).eq("api_key_cifrada", reserva);
      if (del.error) log("não desfez a reserva", { configId });
    };

    let criada: { id: string; apiKey: string };
    try {
      criada = await deps.provedor.criarEmpresa(montagem.dados);
    } catch (err) {
      if (err instanceof ErroProvedor) {
        if (err.resultadoIncerto) {
          log("INTERVENCAO: criação com resultado incerto; reserva mantida", { configId, motivo: err.motivo, status: err.status });
          return json({ error: `${err.message} ${MSG_CRIAR.incerto}` }, 502);
        }
        await desfazerReserva();
        log("emissor recusou a criação", { configId, motivo: err.motivo, status: err.status });
        return json({ error: err.message }, err.motivo === "validacao" ? 400 : 502);
      }
      // Erro desconhecido durante a chamada: tratado como incerto (reserva mantida).
      log("INTERVENCAO: erro inesperado ao criar no emissor; reserva mantida", { configId });
      return json({ error: MSG_CRIAR.incerto }, 502);
    }

    // 5) Chave cifrada gravada ANTES de qualquer outra coisa.
    let gravouChave = false;
    try {
      const cifrada = await cifrar(criada.apiKey, chaveMestra, configId);
      const up = await deps.db.from("fiscal_segredos").update({ api_key_cifrada: cifrada })
        .eq("config_id", configId).eq("api_key_cifrada", reserva).select("id");
      gravouChave = !up.error && Array.isArray(up.data) && up.data.length === 1;
    } catch {
      gravouChave = false;
    }
    if (!gravouChave) {
      log("INTERVENCAO: empresa criada no emissor, mas a chave NÃO foi salva", { configId, spedyCompanyId: criada.id });
      return json({ error: MSG_CRIAR.chaveNaoSalva, spedy_company_id: criada.id }, 500);
    }

    // 6) Só agora o vínculo.
    const vinc = await deps.db.from("fiscal_config").update({ spedy_company_id: criada.id, certificado_status: "nao_enviado" })
      .eq("id", configId);
    if (vinc.error) {
      log("INTERVENCAO: chave salva, mas spedy_company_id não gravado", { configId, spedyCompanyId: criada.id });
      return json({ error: MSG_CRIAR.vinculoNaoSalvo, spedy_company_id: criada.id }, 500);
    }

    log("empresa conectada", { configId, spedyCompanyId: criada.id });
    return json({
      config: estadoDaConfig({ ...config, spedy_company_id: criada.id, certificado_status: "nao_enviado" }),
      ...(await configurarNfse(papel, configId, criada.id)),
    });
  });
}

