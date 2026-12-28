// Fluxo de fiscal-nfse-emitir (homologação e PRODUÇÃO CONTROLADA). Ordem das guardas:
//   1. token + admin ou dono liberado (autenticarDonoLiberado); corpo { ordem_servico_id, confirmarNotaReal? }
//   2. fiscal_config da matriz em homologação ou produção. Produção (antes de qualquer
//      outra coisa): user_id em FISCAL_PRODUCAO_USER_IDS (senão 409 producao_nao_liberada),
//      corpo com confirmarNotaReal === true (senão 409 confirmacao_nota_real) e os
//      secrets SPEDY_PROD_* presentes (senão 500). Em produção tudo abaixo usa a URL
//      e as chaves de produção; em homologação, as do sandbox (comportamento de antes).
//      Dono de loja (D3): no lugar da lista, as travas de producaoLoja.ts, nesta ordem: freio,
//      liberação, termos, empresa real ativa, certificado, CNPJ; depois a confirmação e o
//      limite (2b). A chave é a da empresa REAL da loja, nunca a da titular.
//   2b. Parte D (D6): dono liberado com o limite de notas do mês atingido -> 429
//      limite_notas (uso ilegível -> 503), sem chamar o emissor. Admin nunca é bloqueado.
//   3. pré-requisitos da seção "NFS-e (serviço)" da tela Fiscal; ME/EPP sem atividade do
//      Simples Nacional a partir de 25/12/2026 (Brasília) -> 422 atividade_simples
//   4. OS do próprio usuário, não apagada, da matriz (empresa_id null ou = id da matriz ativa do dono)
//   5. mão de obra > 0 (só serviço; peça fica fora) e descrição não vazia
//   6. a partir de 01/01/2027 (Brasília), sem tomador válido (nome + CPF/CNPJ) -> 422
//      tomador_obrigatorio (sem gravar linha nem chamar o emissor). Antes disso, documento
//      inválido (dígito verificador errado) não vai ao emissor: a nota sai sem tomador.
//      Depois, ISS possivelmente retido (tomador CNPJ do mesmo município, ou município desconhecido)
//   7. settings da empresa no emissor (lidas com a chave TITULAR; a nota usa a da empresa): ambiente = development
//      (homologação) ou production (produção), conforme o passo 2, e método = annfs (Emissor Nacional);
//      senão bloqueia (login de prefeitura não suportado)
//   8. idempotência: NFS-e ativa da OS -> devolve a existente, sem reenviar
// Depois: confere a tentativa anterior no emissor (nunca reenviar nota autorizada),
// grava a linha "processando" ANTES de chamar o emissor e envia com o integrationId
// (integrationIdNfse): id da OS na 1ª tentativa; "Tentar de novo" de rejeitada/erro
// reaproveita o da tentativa anterior (a Spedy atualiza em vez de duplicar); depois de
// CANCELADA, nova tentativa com integrationId novo (a Spedy não altera nota cancelada).
// Nota que o emissor diz cancelada e o banco ainda tem ativa é gravada 'cancelada' antes.
import {
  autenticarDonoLiberado,
  comTratamento,
  hojeBrasilia,
  json,
  type Linha,
} from "../_shared/fiscal/acesso.ts";
import {
  AMBIENTE_EMISSOR_ESPERADO,
  type ConfigNfseEmpresa,
  corpoSemDadosPessoais,
  integrationIdDaNota,
  integrationIdNfse,
  METODO_EMISSOR_NACIONAL,
  montarCorpoNfse,
  type NotaServicoEmissor,
  statusDaNota,
} from "../_shared/fiscal/nfse.ts";
import {
  ambienteDaNota,
  autorizarProducao,
  chaveDaEmpresaNoAmbiente,
  chaveTitularParaLeitura,
  type DependenciasNfse,
  depsDoAmbiente,
  lerMatrizNfse,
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
import { configComEmpresaProducao, type EmpresaProducao } from "../_shared/fiscal/producaoLoja.ts";
import { decidirLimiteNotas } from "../_shared/fiscal/limiteNotas.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";
import { decidirAtividadeSimples, MSG_REFORMA, tomadorFaltando } from "../_shared/fiscal/reformaTributaria.ts";
import { ErroNfse } from "../_shared/fiscal/spedyNfse.ts";

export type Dependencias = DependenciasNfse;

const ATIVOS = ["processando", "autorizada"];

const MSG_MAO_DE_OBRA = {
  sem_mao_de_obra: MSG.semMaoDeObra,
  peca_embutida: MSG.pecaEmbutida,
  desconto: MSG.desconto,
} as const;

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const hoje = deps.hoje ?? hojeBrasilia;
  const agora = deps.agora ?? (() => new Date().toISOString());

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
  const mensagemMetodo = async (amb: Dependencias, config: Linha, empresa: ConfigNfseEmpresa): Promise<{ msg: string; portal: boolean }> => {
    try {
      const m = await amb.nfse.lerMunicipio(String(config.codigo_ibge_municipio ?? ""));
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
    const acesso = await autenticarDonoLiberado(req, deps);
    const userId = acesso.userId;
    const corpoReq = await req.clone().json().catch(() => null) as Record<string, unknown> | null;
    const osId = await uuidDoCorpo(req, "ordem_servico_id");
    if (!osId) return json({ error: MSG.corpo }, 400);

    // 2
    const { config: configDaMatriz, ambiente } = await lerMatrizNfse(deps, userId);
    const configId = String(configDaMatriz.id);
    // Só para dono em produção: a empresa REAL da loja. Admin/titular e homologação: null.
    let loja: EmpresaProducao | null = null;
    if (ambiente === "producao") {
      loja = await autorizarProducao(deps, acesso, "emitir", { configId, hoje, contexto: { ordem_servico_id: osId } });
      if (corpoReq?.confirmarNotaReal !== true) {
        await registrarEvento(deps, null, "nfse.bloqueio", { motivo: "confirmacao_nota_real", ordem_servico_id: osId });
        return json({ error: MSG.confirmacaoNotaReal, motivo: "confirmacao_nota_real" }, 409);
      }
    }
    const config = loja ? configComEmpresaProducao(configDaMatriz, loja) : configDaMatriz;
    // Parte D (D6): limite de notas do mês. Dono liberado a 100%: 429 antes de
    // qualquer chamada ao emissor. Admin do MecApp: nem consulta (emite como antes).
    if (acesso.papel !== "admin") {
      let uso: { usadas: number; limite: number } | null = null;
      try {
        uso = await deps.usoNotasMes(userId);
      } catch {
        uso = null;
      }
      const limite = decidirLimiteNotas(acesso.papel, uso);
      if (!limite.ok) {
        await registrarEvento(deps, null, "nfse.bloqueio", { motivo: limite.motivo, ordem_servico_id: osId });
        return json({ error: limite.error, motivo: limite.motivo }, limite.status);
      }
    }

    // Homologação: as próprias deps (sandbox). Produção: URL e chaves de produção (ou 500 sem secrets).
    const amb = await depsDoAmbiente(deps, ambiente, { ordem_servico_id: osId });
    const ambienteEsperado = AMBIENTE_EMISSOR_ESPERADO[ambiente];
    const msgAmbienteInesperado = ambiente === "producao" ? MSG.ambienteInesperadoProducao : MSG.ambienteInesperado;

    // 3
    // "hoje" lido UMA vez: todas as datas de corte usam o mesmo dia de Brasília.
    const dia = hoje();
    const faltando = pendenciasNfse(config, dia);
    if (faltando.length > 0) return json({ error: MSG.faltaDados, faltando }, 400);
    // Reforma tributária: atividade do Simples (ME/EPP). Bloqueia antes de qualquer chamada ao emissor.
    const atividade = decidirAtividadeSimples(config.regime_tributario, config.nfse_atividade_simples, dia);
    if (!atividade.ok) {
      await registrarEvento(deps, null, "nfse.bloqueio", { motivo: "atividade_simples", ordem_servico_id: osId });
      return json({ error: MSG_REFORMA.atividadeSimples, motivo: "atividade_simples" }, 422);
    }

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
    // A partir de 01/01/2027 o tomador é obrigatório. Evento sem nome nem documento.
    if (tomadorFaltando(tomador, dia)) {
      await registrarEvento(deps, null, "nfse.bloqueio", { motivo: "tomador_obrigatorio", ordem_servico_id: osId });
      return json({ error: MSG_REFORMA.tomadorObrigatorio, motivo: "tomador_obrigatorio" }, 422);
    }
    if (tomador?.tipo === "cnpj") {
      const rl = await deps.db.from("configuracoes_loja").select("cidade,estado,created_at")
        .eq("user_id", userId).is("empresa_id", null).order("created_at", { ascending: true }).limit(1);
      if (rl.error) throw new Error(rl.error.message);
      const cadastro = ((rl.data as Linha[] | null) ?? [])[0] ?? null;
      if (issPodeSerRetido(tomador, cliente, cadastro)) {
        await registrarEvento(deps, null, "nfse.bloqueio", { motivo: "iss_retido", ordem_servico_id: osId });
        return json({ error: MSG.issRetido, motivo: "iss_retido" }, 422);
      }
    }

    // 7
    const chave = await chaveDaEmpresaNoAmbiente(amb, config, ambiente, loja);
    const chaveLeitura = chaveTitularParaLeitura(amb);
    let empresa: ConfigNfseEmpresa;
    try {
      empresa = await amb.nfse.lerConfigNfse(String(config.spedy_company_id), chaveLeitura);
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      log("leitura das configurações falhou", { configId, motivo: err.motivo, status: err.status });
      return json({ error: err.message }, 502);
    }
    if (empresa.ambiente !== ambienteEsperado) {
      await registrarEvento(deps, null, "nfse.bloqueio", { motivo: "ambiente_empresa", ambiente: empresa.ambiente, ordem_servico_id: osId });
      return json({ error: ambiente === "producao" ? MSG.ambienteEmpresaProducao : MSG.ambienteEmpresa, motivo: "ambiente_empresa" }, 409);
    }
    if (empresa.metodoEmissao !== METODO_EMISSOR_NACIONAL) {
      const { msg, portal } = await mensagemMetodo(amb, config, empresa);
      await registrarEvento(deps, null, "nfse.bloqueio", {
        motivo: portal ? "login_prefeitura" : "metodo_emissao",
        metodo: empresa.metodoEmissao,
        ordem_servico_id: osId,
      });
      return json({ error: msg, motivo: portal ? "login_prefeitura" : "metodo_emissao" }, 409);
    }

    // 8 (nota ativa de OUTRO ambiente nunca é devolvida como se fosse deste)
    const existente = (n: Linha) =>
      (ambienteDaNota(n) === ambiente)
        ? json({ nota: notaPublica(n), existente: true })
        : json({ error: MSG.notaOutroAmbiente, motivo: "nota_outro_ambiente" }, 409);
    /** Cancelada no emissor (pelo MecApp ou por fora): grava antes de nova tentativa, sem inventar motivo. */
    const marcarCancelada = async (n: Linha, spedyStatus: string) => {
      const campos = { status: "cancelada", spedy_status: spedyStatus, cancelada_em: n.cancelada_em ?? agora(), motivo_erro: null };
      await atualizar(n.id, campos);
      Object.assign(n, campos);
      await registrarEvento(deps, String(n.id), "nfse.cancelada", { spedy_status: spedyStatus, origem: "emissao" });
    };
    let ativa = await notaAtiva(osId);
    // Nota ativa deste ambiente só deixa de valer se o EMISSOR disser que foi cancelada
    // (senão ficaria presa no índice único parcial). Falha na conferência: devolve a existente.
    if (ativa && ambienteDaNota(ativa) === ambiente && ativa.spedy_id) {
      try {
        const remotaAtiva = await amb.nfse.consultar(chave, String(ativa.spedy_id));
        if (statusDaNota(remotaAtiva.status) === "cancelada") {
          await marcarCancelada(ativa, remotaAtiva.status);
          ativa = null;
        }
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        log("conferência da nota ativa falhou", { configId, motivo: err.motivo, status: err.status });
      }
    }
    if (ativa) return existente(ativa);

    // Tentativa anterior: se o emissor já autorizou (ou ainda processa), NÃO reenviar.
    const rUlt = await deps.db.from("notas_fiscais").select("*")
      .eq("origem_id", osId).eq("tipo", "nfse").eq("origem", "os").eq("user_id", userId)
      .order("tentativa", { ascending: false }).limit(1);
    if (rUlt.error) throw new Error(rUlt.error.message);
    const ultima = ((rUlt.data as Linha[] | null) ?? [])[0] ?? null;
    // Só confere no emissor a tentativa do MESMO ambiente (o id de uma nota de teste não existe na produção).
    // Em produção, se a última for de teste, confere a última de PRODUÇÃO (nunca duplicar nota real).
    let conferir: Linha | null = ultima && ambienteDaNota(ultima) === ambiente ? ultima : null;
    if (!conferir && ultima && ambiente === "producao") {
      const rProd = await deps.db.from("notas_fiscais").select("*")
        .eq("origem_id", osId).eq("tipo", "nfse").eq("origem", "os").eq("user_id", userId).eq("ambiente", "producao")
        .order("tentativa", { ascending: false }).limit(1);
      if (rProd.error) throw new Error(rProd.error.message);
      conferir = ((rProd.data as Linha[] | null) ?? [])[0] ?? null;
    }
    // Já cancelada no banco: estado final, não precisa perguntar ao emissor.
    if (conferir?.spedy_id && conferir.status !== "cancelada") {
      let anterior: NotaServicoEmissor;
      try {
        anterior = await amb.nfse.consultar(chave, String(conferir.spedy_id));
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        log("conferência da tentativa anterior falhou", { configId, motivo: err.motivo, status: err.status });
        return json({ error: MSG.conferirAntes }, 502);
      }
      const st = statusDaNota(anterior.status);
      if (st === "cancelada") await marcarCancelada(conferir, anterior.status);
      else if (st === "autorizada" || st === "processando") {
        if (anterior.ambiente !== ambienteEsperado) return json({ error: msgAmbienteInesperado }, 409);
        // Reativa a linha anterior; a consulta (fiscal-nfse-consultar) baixa XML/PDF.
        const up = await deps.db.from("notas_fiscais")
          .update({ status: "processando", spedy_status: anterior.status, motivo_erro: null }).eq("id", conferir.id);
        if (up.error) {
          if (up.error.code !== "23505") throw new Error(up.error.message);
          const corrida = await notaAtiva(osId);
          if (corrida) return existente(corrida);
          throw new Error(up.error.message);
        }
        await registrarEvento(deps, String(conferir.id), "nfse.reativada", { spedy_status: anterior.status });
        return json({ nota: notaPublica({ ...conferir, status: "processando", spedy_status: anterior.status, motivo_erro: null }), existente: true });
      }
    }

    const tentativa = Number(ultima?.tentativa ?? 0) + 1;
    // Tentar de novo (anterior rejeitada/erro): MESMO integrationId daquela tentativa.
    // Primeira emissão ou anterior cancelada: integrationId da nova tentativa.
    const base = conferir ?? ultima;
    const integrationId = base && base.status !== "cancelada" ? await integrationIdDaNota(base) : await integrationIdNfse(osId, tentativa);
    const aliquota = config.regime_tributario === "simples_nacional" ? Number(config.nfse_aliquota_simples) : null;
    const corpo = montarCorpoNfse({
      integrationId,
      descricao,
      valor: mo.valor,
      codigoTributacaoNacional: String(config.nfse_codigo_tributacao_nacional),
      codigoServicoMunicipal: (config.nfse_codigo_servico_municipal as string | null) ?? null,
      codigoNbs: (config.nfse_codigo_nbs as string | null) ?? null,
      itemListaServico: (config.nfse_item_lista_servico as string | null) ?? null,
      aliquotaSimples: aliquota !== null && aliquota > 0 ? aliquota : null,
      atividadeSimples: atividade.atividade,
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
      ambiente,
      tentativa,
      valor_total: mo.valor,
      payload_enviado: corpoSemDadosPessoais(corpo),
      emitida_por: userId,
    }).select("*").maybeSingle();
    if (ins.error) {
      if (ins.error.code !== "23505") throw new Error(ins.error.message);
      const corrida = await notaAtiva(osId);
      if (corrida) return existente(corrida);
      throw new Error(ins.error.message);
    }
    const nota = ins.data as Linha;
    const notaId = String(nota.id);
    await registrarEvento(deps, notaId, "nfse.enviando", { tentativa, com_tomador: !!tomador });

    let remota: NotaServicoEmissor;
    try {
      remota = await amb.nfse.emitir(chave, corpo);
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
    if (remota.ambiente !== ambienteEsperado) {
      Object.assign(campos, { status: "erro", motivo_erro: msgAmbienteInesperado });
      await atualizar(notaId, campos);
      await registrarEvento(deps, notaId, "nfse.ambiente_inesperado", { ambiente: remota.ambiente, spedy_status: remota.status });
      log("ambiente inesperado na nota", { configId, notaId, ambiente: remota.ambiente });
      return json({ error: msgAmbienteInesperado, nota: notaPublica({ ...nota, ...campos }) }, 502);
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
