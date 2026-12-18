// Fluxo de fiscal-nfse-emitir (fase 4, SÓ homologação). Ordem das guardas:
//   1. token + admin; corpo { ordem_servico_id }
//   2. fiscal_config da matriz em homologação
//   3. pré-requisitos da seção "NFS-e (serviço)" da tela Fiscal
//   4. OS do próprio usuário, não apagada, da matriz (empresa_id null ou = id da matriz ativa do dono)
//   5. mão de obra > 0 (só serviço; peça fica fora) e descrição não vazia
//   6. ISS possivelmente retido (tomador CNPJ do mesmo município, ou município desconhecido)
//   7. settings da empresa no emissor (lidas com a chave TITULAR; a nota usa a da empresa): ambiente = development (homologação) e
//      método = annfs (Emissor Nacional); senão bloqueia (login de prefeitura não suportado)
//   8. idempotência: NFS-e ativa da OS -> devolve a existente, sem reenviar
// Depois: confere a tentativa anterior no emissor (nunca reenviar nota autorizada),
// grava a linha "processando" ANTES de chamar o emissor e envia com
// integrationId = id da OS (a Spedy atualiza em vez de duplicar).
import {
  autenticarAdmin,
  chaveDaEmpresa,
  comTratamento,
  hojeBrasilia,
  json,
  type Linha,
  lerMatrizHomologacao,
} from "../_shared/fiscal/acesso.ts";
import {
  AMBIENTE_HOMOLOGACAO,
  type ConfigNfseEmpresa,
  corpoSemDadosPessoais,
  METODO_EMISSOR_NACIONAL,
  montarCorpoNfse,
  type NotaServicoEmissor,
  statusDaNota,
} from "../_shared/fiscal/nfse.ts";
import {
  chaveTitularParaLeitura,
  type DependenciasNfse,
  matrizIdDoDono,
  MSG_NFSE_FLUXO as MSG,
  notaPublica,
  REGIME_SPEDY,
  registrarEvento,
  uuidDoCorpo,
} from "../_shared/fiscal/nfseAcesso.ts";
import {
  descricaoDoServico,
  issPodeSerRetido,
  maoDeObraDaOS,
  osEhDaMatriz,
  pendenciasNfse,
  tomadorDoCliente,
  traduzirMotivo,
} from "../_shared/fiscal/nfseRegras.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";
import { ErroNfse } from "../_shared/fiscal/spedyNfse.ts";

export type Dependencias = DependenciasNfse;

const ATIVOS = ["processando", "autorizada"];
export const MSG_CANCELADA = "A nota desta OS foi cancelada no emissor. Ainda não é possível emitir outra pelo MecApp.";

const MSG_MAO_DE_OBRA = {
  sem_mao_de_obra: MSG.semMaoDeObra,
  peca_embutida: MSG.pecaEmbutida,
  desconto: MSG.desconto,
} as const;

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const hoje = deps.hoje ?? hojeBrasilia;

  const notaAtiva = async (osId: string): Promise<Linha | null> => {
    const r = await deps.db.from("notas_fiscais").select("*")
      .eq("origem_id", osId).eq("tipo", "nfse").eq("origem", "os").in("status", ATIVOS).maybeSingle();
    if (r.error) throw new Error(r.error.message);
    return (r.data as Linha | null) ?? null;
  };

  const atualizar = async (id: unknown, campos: Linha) => {
    const r = await deps.db.from("notas_fiscais").update(campos).eq("id", id);
    if (r.error) throw new Error(r.error.message);
  };

  /** Por que o método não é annfs: a consulta do município só escolhe a MENSAGEM, não libera nada. */
  const mensagemMetodo = async (config: Linha, empresa: ConfigNfseEmpresa): Promise<{ msg: string; portal: boolean }> => {
    try {
      const m = await deps.nfse.lerMunicipio(String(config.codigo_ibge_municipio ?? ""));
      const regime = REGIME_SPEDY[String(config.regime_tributario)] ?? "";
      const doRegime = (m?.provedores ?? []).filter((p) => p.regimes.includes(regime));
      const p = doRegime.find((x) => x.metodoEmissao === empresa.metodoEmissao) ?? doRegime[0];
      if (p && (p.autenticacao === "userName" || p.autenticacao === "token")) return { msg: MSG.portal, portal: true };
    } catch {
      // informativo: sem a consulta, fica a mensagem geral
    }
    return { msg: MSG.soNacional, portal: false };
  };

  return comTratamento("fiscal-nfse-emitir", deps, async (req) => {
    // 1
    const userId = await autenticarAdmin(req, deps);
    const osId = await uuidDoCorpo(req, "ordem_servico_id");
    if (!osId) return json({ error: MSG.corpo }, 400);

    // 2
    const config = await lerMatrizHomologacao(deps, userId);
    const configId = String(config.id);

    // 3
    const faltando = pendenciasNfse(config, hoje());
    if (faltando.length > 0) return json({ error: MSG.faltaDados, faltando }, 400);

    // 4 (isolamento: a OS precisa ser do usuário do token)
    const rOs = await deps.db.from("ordens_servico")
      .select("id,user_id,empresa_id,numero_os,avarias,cliente_id,deleted_at")
      .eq("id", osId).eq("user_id", userId).maybeSingle();
    if (rOs.error) throw new Error(rOs.error.message);
    const os = rOs.data as Linha | null;
    if (!os || os.deleted_at) return json({ error: MSG.osNaoEncontrada }, 404);
    // OS da matriz: empresa_id null ou o id da matriz do dono; filial (ou matriz não identificada) bloqueia.
    if (os.empresa_id !== null && os.empresa_id !== undefined) {
      const matrizId = await matrizIdDoDono(deps, userId);
      if (!osEhDaMatriz(os.empresa_id, matrizId)) return json({ error: MSG.filial }, 409);
    }

    // 5
    const mo = maoDeObraDaOS(os.avarias);
    if (!mo.ok) return json({ error: MSG_MAO_DE_OBRA[mo.motivo], motivo: mo.motivo }, 422);
    // Descrição é obrigatória na NFS-e: sem ela, nada é gravado nem enviado.
    const descricao = descricaoDoServico(os.numero_os, mo.linhas, deps.descricaoPadrao);
    if (!descricao.trim()) return json({ error: MSG.descricaoVazia, motivo: "descricao_vazia" }, 422);

    // 6
    let cliente: Linha | null = null;
    if (os.cliente_id) {
      const rc = await deps.db.from("clientes").select("id,nome,cpf,cnpj,cidade,estado")
        .eq("id", os.cliente_id).eq("user_id", userId).maybeSingle();
      if (rc.error) throw new Error(rc.error.message);
      cliente = (rc.data as Linha | null) ?? null;
    }
    const tomador = tomadorDoCliente(cliente);
    if (tomador?.tipo === "cnpj") {
      const rl = await deps.db.from("configuracoes_loja").select("cidade,estado,created_at")
        .eq("user_id", userId).is("empresa_id", null).order("created_at", { ascending: true }).limit(1);
      if (rl.error) throw new Error(rl.error.message);
      const loja = ((rl.data as Linha[] | null) ?? [])[0] ?? null;
      if (issPodeSerRetido(tomador, cliente, loja)) {
        await registrarEvento(deps, null, "nfse.bloqueio", { motivo: "iss_retido", ordem_servico_id: osId });
        return json({ error: MSG.issRetido, motivo: "iss_retido" }, 422);
      }
    }

    // 7
    const chave = await chaveDaEmpresa(deps, config);
    const chaveLeitura = chaveTitularParaLeitura(deps);
    let empresa: ConfigNfseEmpresa;
    try {
      empresa = await deps.nfse.lerConfigNfse(String(config.spedy_company_id), chaveLeitura);
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      log("leitura das configurações falhou", { configId, motivo: err.motivo, status: err.status });
      return json({ error: err.message }, 502);
    }
    if (empresa.ambiente !== AMBIENTE_HOMOLOGACAO) {
      await registrarEvento(deps, null, "nfse.bloqueio", { motivo: "ambiente_empresa", ambiente: empresa.ambiente, ordem_servico_id: osId });
      return json({ error: MSG.ambienteEmpresa, motivo: "ambiente_empresa" }, 409);
    }
    if (empresa.metodoEmissao !== METODO_EMISSOR_NACIONAL) {
      const { msg, portal } = await mensagemMetodo(config, empresa);
      await registrarEvento(deps, null, "nfse.bloqueio", {
        motivo: portal ? "login_prefeitura" : "metodo_emissao",
        metodo: empresa.metodoEmissao,
        ordem_servico_id: osId,
      });
      return json({ error: msg, motivo: portal ? "login_prefeitura" : "metodo_emissao" }, 409);
    }

    // 8
    const ativa = await notaAtiva(osId);
    if (ativa) return json({ nota: notaPublica(ativa), existente: true });

    // Tentativa anterior: se o emissor já autorizou (ou ainda processa), NÃO reenviar.
    const rUlt = await deps.db.from("notas_fiscais").select("*")
      .eq("origem_id", osId).eq("tipo", "nfse").eq("origem", "os").eq("user_id", userId)
      .order("tentativa", { ascending: false }).limit(1);
    if (rUlt.error) throw new Error(rUlt.error.message);
    const ultima = ((rUlt.data as Linha[] | null) ?? [])[0] ?? null;
    if (ultima?.spedy_id) {
      let anterior: NotaServicoEmissor;
      try {
        anterior = await deps.nfse.consultar(chave, String(ultima.spedy_id));
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        log("conferência da tentativa anterior falhou", { configId, motivo: err.motivo, status: err.status });
        return json({ error: MSG.conferirAntes }, 502);
      }
      const st = statusDaNota(anterior.status);
      if (st === "cancelada") return json({ error: MSG_CANCELADA }, 409);
      if (st === "autorizada" || st === "processando") {
        if (anterior.ambiente !== AMBIENTE_HOMOLOGACAO) return json({ error: MSG.ambienteInesperado }, 409);
        // Reativa a linha anterior; a consulta (fiscal-nfse-consultar) baixa XML/PDF.
        const up = await deps.db.from("notas_fiscais")
          .update({ status: "processando", spedy_status: anterior.status, motivo_erro: null }).eq("id", ultima.id);
        if (up.error) {
          if (up.error.code !== "23505") throw new Error(up.error.message);
          const corrida = await notaAtiva(osId);
          if (corrida) return json({ nota: notaPublica(corrida), existente: true });
          throw new Error(up.error.message);
        }
        await registrarEvento(deps, String(ultima.id), "nfse.reativada", { spedy_status: anterior.status });
        return json({ nota: notaPublica({ ...ultima, status: "processando", spedy_status: anterior.status, motivo_erro: null }), existente: true });
      }
    }

    const tentativa = Number(ultima?.tentativa ?? 0) + 1;
    const aliquota = config.regime_tributario === "simples_nacional" ? Number(config.nfse_aliquota_simples) : null;
    const corpo = montarCorpoNfse({
      integrationId: osId,
      descricao,
      valor: mo.valor,
      codigoTributacaoNacional: String(config.nfse_codigo_tributacao_nacional),
      codigoServicoMunicipal: (config.nfse_codigo_servico_municipal as string | null) ?? null,
      codigoNbs: (config.nfse_codigo_nbs as string | null) ?? null,
      itemListaServico: (config.nfse_item_lista_servico as string | null) ?? null,
      aliquotaSimples: aliquota !== null && aliquota > 0 ? aliquota : null,
      tomador: tomador ? { nome: tomador.nome, documento: tomador.documento } : null,
    });

    // Linha ANTES do envio: o índice único parcial barra a segunda emissão simultânea.
    const ins = await deps.db.from("notas_fiscais").insert({
      user_id: userId,
      empresa_id: null,
      tipo: "nfse",
      origem: "os",
      origem_id: osId,
      referencia: `nfse-os-${osId}-${tentativa}`,
      status: "processando",
      ambiente: "homologacao",
      tentativa,
      valor_total: mo.valor,
      payload_enviado: corpoSemDadosPessoais(corpo),
      emitida_por: userId,
    }).select("*").maybeSingle();
    if (ins.error) {
      if (ins.error.code !== "23505") throw new Error(ins.error.message);
      const corrida = await notaAtiva(osId);
      if (corrida) return json({ nota: notaPublica(corrida), existente: true });
      throw new Error(ins.error.message);
    }
    const nota = ins.data as Linha;
    const notaId = String(nota.id);
    await registrarEvento(deps, notaId, "nfse.enviando", { tentativa, com_tomador: !!tomador });

    let remota: NotaServicoEmissor;
    try {
      remota = await deps.nfse.emitir(chave, corpo);
    } catch (err) {
      const incerto = !(err instanceof ErroProvedor) || err.resultadoIncerto;
      if (incerto) {
        // Pode ter chegado ao emissor: mantém "processando" para conferência; nunca reenvia sozinho.
        const campos = { incerto: true, motivo_erro: MSG.incerto };
        await atualizar(notaId, campos);
        await registrarEvento(deps, notaId, "nfse.incerto", {
          motivo: err instanceof ErroProvedor ? err.motivo : "inesperado",
          status: err instanceof ErroProvedor ? err.status ?? null : null,
        });
        log("envio com resultado incerto", { configId, notaId });
        return json({ nota: notaPublica({ ...nota, ...campos }), aviso: MSG.incerto }, 202);
      }
      const e = err as ErroProvedor;
      const detalhe = err instanceof ErroNfse ? err.detalhe ?? null : null;
      const motivo = e.motivo === "validacao" ? traduzirMotivo({ mensagem: detalhe, semTomador: !tomador }) : e.message;
      const campos = { status: "erro", motivo_erro: motivo };
      await atualizar(notaId, campos);
      await registrarEvento(deps, notaId, "nfse.recusada_no_envio", { status_http: e.status ?? null, motivo: e.motivo, motivo_bruto: detalhe });
      log("emissor recusou o envio", { configId, notaId, motivo: e.motivo, status: e.status });
      return json({ error: motivo, nota: notaPublica({ ...nota, ...campos }) }, 502);
    }

    const campos: Linha = {
      spedy_id: remota.id,
      spedy_status: remota.status,
      ambiente_emissor: remota.ambiente,
      incerto: false,
    };
    if (remota.ambiente !== AMBIENTE_HOMOLOGACAO) {
      Object.assign(campos, { status: "erro", motivo_erro: MSG.ambienteInesperado });
      await atualizar(notaId, campos);
      await registrarEvento(deps, notaId, "nfse.ambiente_inesperado", { ambiente: remota.ambiente, spedy_status: remota.status });
      log("ambiente inesperado na nota", { configId, notaId, ambiente: remota.ambiente });
      return json({ error: MSG.ambienteInesperado, nota: notaPublica({ ...nota, ...campos }) }, 502);
    }
    const st = statusDaNota(remota.status);
    if (st === "rejeitada" || st === "cancelada" || st === "erro") {
      campos.status = st;
      campos.motivo_erro = traduzirMotivo({ codigo: remota.codigoProcessamento, mensagem: remota.mensagemProcessamento, semTomador: !tomador });
      await registrarEvento(deps, notaId, "nfse.rejeitada", {
        spedy_status: remota.status,
        codigo: remota.codigoProcessamento,
        motivo_bruto: remota.mensagemProcessamento,
      });
    } else {
      // Autorizada já na resposta continua "processando" até a consulta guardar XML/PDF.
      await registrarEvento(deps, notaId, "nfse.aceita", { spedy_status: remota.status });
    }
    await atualizar(notaId, campos);
    log("nota enviada", { configId, notaId, spedy_status: remota.status });
    return json({ nota: notaPublica({ ...nota, ...campos }) });
  });
}
