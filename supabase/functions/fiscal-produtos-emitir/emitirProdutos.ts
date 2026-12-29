// Fluxo de fiscal-produtos-emitir (fase 5C, SÓ homologação). Ordem das guardas:
//   1. token + admin ou dono liberado (o mesmo da NFS-e); corpo { ordem_servico_id }.
//      O modelo (NFC-e × NF-e) NUNCA vem do navegador: sai do documento do cliente.
//   2. fiscal_config da matriz. Produção: recusa sempre (é a etapa 5D).
//   3. dono: limite de notas do mês e termos aceitos (admin isento, como na NFS-e)
//   4. loja conectada e certificado válido
//   5. OS do próprio usuário, não apagada, da matriz
//   6. "O que falta" (notaProdutosOS.ts, o mesmo arquivo da tela): qualquer pendência
//      bloqueia; nenhum dado fiscal tem valor padrão. Erro de leitura = recusa.
//   7. nota de produtos ativa ou tentativa anterior: confere no emissor antes de criar outra
//   8. bloco do modelo no emissor em homologação (com o CSC, na NFC-e)
// Depois grava a linha "processando" ANTES do envio (o índice único parcial barra a
// segunda emissão simultânea) e envia. Só a consulta marca "autorizada".
import { autenticarDonoLiberado, chaveDaEmpresa, comTratamento, hojeBrasilia, json, lerSegredo, type Linha } from "../_shared/fiscal/acesso.ts";
import { enviarCscAoEmissor, mesmoTokenId, temCscGuardado } from "../_shared/fiscal/cscEmissor.ts";
import { conferirLimiteNotas } from "../_shared/fiscal/limiteNotas.ts";
import { AMBIENTE_HOMOLOGACAO, AMBIENTE_PRODUCAO, corpoSemDadosPessoais, statusDaNota } from "../_shared/fiscal/nfse.ts";
import {
  ambienteDaNota,
  chaveTitularParaLeitura,
  lerMatrizNfse,
  matrizIdDoDono,
  MSG_NFSE_FLUXO,
  notaPublica,
  registrarEvento,
  uuidDoCorpo,
} from "../_shared/fiscal/nfseAcesso.ts";
import { osEhDaMatriz } from "../_shared/fiscal/nfseRegras.ts";
import { metodoPagamentoNota, type ModeloNotaProdutos } from "../_shared/fiscal/notaProdutosOS.ts";
import {
  integrationIdDaNotaProdutos,
  integrationIdProdutos,
  montarCorpoProdutos,
  type NotaProdutosEmissor,
  semDadosPessoais,
  traduzirMotivoProdutos,
} from "../_shared/fiscal/produtos.ts";
import {
  type DependenciasProdutos,
  lerDadosProdutos,
  MSG_PRODUTOS as MSG,
  termosAceitos,
  textosPendencias,
  TIPOS_PRODUTOS,
} from "../_shared/fiscal/produtosAcesso.ts";
import { ErroProvedor } from "../_shared/fiscal/provedor.ts";
import { ErroNfse } from "../_shared/fiscal/spedyNfse.ts";

export type Dependencias = DependenciasProdutos;

const ATIVOS = ["processando", "autorizada"];
const modeloDaNota = (n: Linha): ModeloNotaProdutos => (n.tipo === "nfe" ? "nfe" : "nfce");

export function criarHandler(deps: Dependencias) {
  const log = deps.log ?? (() => {});
  const hoje = deps.hoje ?? hojeBrasilia;
  const agora = deps.agora ?? (() => new Date().toISOString());

  const notaAtiva = async (osId: string): Promise<Linha | null> => {
    const r = await deps.db.from("notas_fiscais").select("*")
      .eq("origem_id", osId).eq("origem", "os").in("tipo", TIPOS_PRODUTOS).in("status", ATIVOS).maybeSingle();
    if (r.error) throw new Error(r.error.message);
    return (r.data as Linha | null) ?? null;
  };
  const atualizar = async (id: unknown, campos: Linha) => {
    const r = await deps.db.from("notas_fiscais").update(campos).eq("id", id);
    if (r.error) throw new Error(r.error.message);
  };

  return comTratamento("fiscal-produtos-emitir", deps, async (req) => {
    // 1
    const acesso = await autenticarDonoLiberado(req, deps);
    const userId = acesso.userId;
    const osId = await uuidDoCorpo(req, "ordem_servico_id");
    if (!osId) return json({ error: MSG_NFSE_FLUXO.corpo }, 400);
    const bloqueio = async (motivo: string, error: string, status: number, extra: Linha = {}) => {
      await registrarEvento(deps, null, "produtos.bloqueio", { motivo, ordem_servico_id: osId });
      return json({ error, motivo, ...extra }, status);
    };

    // 2
    const { config, ambiente } = await lerMatrizNfse(deps, userId);
    const configId = String(config.id);
    if (ambiente !== "homologacao") return await bloqueio("producao_nao_liberada", MSG.producao, 409);

    // 3
    if (acesso.papel !== "admin") {
      const limite = await conferirLimiteNotas(acesso.papel, userId, deps);
      if (!limite.ok) return await bloqueio(limite.motivo, limite.error, limite.status);
      let aceitos: boolean;
      try {
        aceitos = await termosAceitos(deps, userId);
      } catch {
        return await bloqueio("termos_indisponivel", MSG.termosIndisponivel, 503);
      }
      if (!aceitos) return await bloqueio("termos_pendentes", MSG.termos, 409);
    }

    // 4
    const dia = hoje();
    const faltando: string[] = [];
    const validade = String(config.certificado_validade ?? "").trim();
    if (!config.spedy_company_id) faltando.push("Conectar a loja ao emissor");
    if (config.certificado_status !== "valido" || !validade || validade < dia) faltando.push("Certificado digital válido");
    if (faltando.length > 0) return json({ error: MSG.faltaConexao, faltando }, 400);
    const empresaId = String(config.spedy_company_id);

    // 5
    const rOs = await deps.db.from("ordens_servico")
      .select("id,user_id,empresa_id,avarias,cliente_id,deleted_at,forma_pagamento,segunda_forma_pagamento,valor_segunda_forma")
      .eq("id", osId).eq("user_id", userId).maybeSingle();
    if (rOs.error) throw new Error(rOs.error.message);
    const os = rOs.data as Linha | null;
    if (!os || os.deleted_at) return json({ error: MSG_NFSE_FLUXO.osNaoEncontrada }, 404);
    if (os.empresa_id !== null && os.empresa_id !== undefined && !osEhDaMatriz(os.empresa_id, await matrizIdDoDono(deps, userId))) {
      return json({ error: MSG.filial }, 409);
    }

    // 7a. Nota ativa: devolve a existente (a menos que o EMISSOR diga que foi cancelada).
    const existente = (n: Linha) => json({ nota: notaPublica(n), existente: true });
    const chave = await chaveDaEmpresa(deps, config);
    const marcarCancelada = async (n: Linha, spedyStatus: string) => {
      const campos = { status: "cancelada", spedy_status: spedyStatus, cancelada_em: n.cancelada_em ?? agora(), motivo_erro: null };
      await atualizar(n.id, campos);
      Object.assign(n, campos);
      await registrarEvento(deps, String(n.id), "produtos.cancelada", { spedy_status: spedyStatus, origem: "emissao" });
    };
    let ativa = await notaAtiva(osId);
    if (ativa?.spedy_id && ambienteDaNota(ativa) === "homologacao") {
      try {
        const r = await deps.produtos.consultar(modeloDaNota(ativa), chave, String(ativa.spedy_id));
        if (statusDaNota(r.status) === "cancelada") {
          await marcarCancelada(ativa, r.status);
          ativa = null;
        }
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        log("conferência da nota ativa falhou", { configId, motivo: err.motivo, status: err.status });
      }
    }
    if (ativa) return existente(ativa);

    // 6
    const segredo = await lerSegredo(deps, configId);
    const { situacao, cliente, perfis } = await lerDadosProdutos(deps, { userId, os, config, cscGuardado: temCscGuardado(segredo) });
    const metodoPagamento = metodoPagamentoNota(os.avarias, os);
    if (situacao.pendencias.length > 0 || !metodoPagamento) {
      return await bloqueio("pendencias", MSG.pendencias, 422, {
        faltando: textosPendencias(situacao),
        pendencias: situacao.pendencias.map((p) => p.codigo),
      });
    }
    const modelo = situacao.modelo;

    // 7b. Tentativa anterior: se o emissor já autorizou (ou ainda processa), NÃO reenviar.
    const rUlt = await deps.db.from("notas_fiscais").select("*")
      .eq("origem_id", osId).eq("origem", "os").eq("user_id", userId).in("tipo", TIPOS_PRODUTOS)
      .order("tentativa", { ascending: false }).limit(1);
    if (rUlt.error) throw new Error(rUlt.error.message);
    const ultima = ((rUlt.data as Linha[] | null) ?? [])[0] ?? null;
    let denegada = false;
    if (ultima && ultima.status !== "cancelada") {
      const doModelo = modeloDaNota(ultima);
      let anterior: NotaProdutosEmissor | null;
      try {
        // Sem spedy_id (envio que não respondeu ou foi recusado): procura pela chave que ela usou.
        anterior = ultima.spedy_id
          ? await deps.produtos.consultar(doModelo, chave, String(ultima.spedy_id))
          : await deps.produtos.buscarPorIntegracao(doModelo, chave, await integrationIdDaNotaProdutos(ultima));
      } catch (err) {
        if (!(err instanceof ErroProvedor)) throw err;
        log("conferência da tentativa anterior falhou", { configId, motivo: err.motivo, status: err.status });
        return json({ error: MSG_NFSE_FLUXO.conferirAntes }, 502);
      }
      const st = anterior ? statusDaNota(anterior.status) : null;
      denegada = anterior?.status === "denied";
      if (anterior && st === "cancelada") await marcarCancelada(ultima, anterior.status);
      else if (anterior && (st === "autorizada" || st === "processando")) {
        if (anterior.ambiente !== AMBIENTE_HOMOLOGACAO) return json({ error: MSG.ambienteInesperado }, 409);
        const campos = { status: "processando", spedy_id: anterior.id, spedy_status: anterior.status, ambiente_emissor: anterior.ambiente, incerto: false, motivo_erro: null };
        const up = await deps.db.from("notas_fiscais").update(campos).eq("id", ultima.id);
        if (up.error) {
          const corrida = up.error.code === "23505" ? await notaAtiva(osId) : null;
          if (corrida) return existente(corrida);
          throw new Error(up.error.message);
        }
        await registrarEvento(deps, String(ultima.id), "produtos.reativada", { spedy_status: anterior.status });
        return existente({ ...ultima, ...campos });
      }
    }

    // 8
    const chaveTitular = chaveTitularParaLeitura(deps);
    try {
      const remota = await deps.produtos.lerConfig(modelo, empresaId, chaveTitular);
      if (remota.ambiente === AMBIENTE_PRODUCAO) return await bloqueio("ambiente_empresa", MSG.empresaProducao, 409);
      const cscPendente = modelo === "nfce" &&
        (!segredo?.csc_enviado_em || !remota.temCsc || !mesmoTokenId(remota.tokenId, segredo?.csc_id));
      if (cscPendente || remota.ambiente !== AMBIENTE_HOMOLOGACAO || !remota.serie) {
        const r = modelo === "nfce"
          ? await enviarCscAoEmissor(deps, config, segredo as Linha)
          : await deps.produtos.configurar("nfe", empresaId, chaveTitular, { serie: String(config.serie_nfe).trim() });
        if (r === "producao") return await bloqueio("ambiente_empresa", MSG.empresaProducao, 409);
        // Confere o que ficou gravado: só segue com homologação confirmada pelo emissor.
        const depois = await deps.produtos.lerConfig(modelo, empresaId, chaveTitular);
        if (depois.ambiente !== AMBIENTE_HOMOLOGACAO) return await bloqueio("ambiente_empresa", MSG.empresaNaoHomologacao, 409);
      }
    } catch (err) {
      if (!(err instanceof ErroProvedor)) throw err;
      log("preparo da empresa no emissor falhou", { configId, modelo, motivo: err.motivo });
      return json({ error: MSG.configurar, motivo: "configurar_emissor" }, 502);
    }

    const tentativa = Number(ultima?.tentativa ?? 0) + 1;
    // Rejeitada/erro do MESMO modelo: mesma chave (o emissor atualiza em vez de duplicar).
    const reaproveita = ultima && ultima.status !== "cancelada" && !denegada && ultima.tipo === modelo;
    const corpo = montarCorpoProdutos({
      integrationId: reaproveita ? await integrationIdDaNotaProdutos(ultima) : await integrationIdProdutos(modelo, osId, tentativa),
      modelo,
      emitidaEm: agora(),
      dia,
      cliente,
      itens: situacao.itens,
      fiscais: situacao.fiscais,
      perfis,
      metodoPagamento,
      valor: situacao.valor,
    });

    const ins = await deps.db.from("notas_fiscais").insert({
      user_id: userId,
      empresa_id: null,
      tipo: modelo,
      origem: "os",
      origem_id: osId,
      referencia: `produtos-os-${osId}-${tentativa}`,
      status: "processando",
      ambiente,
      tentativa,
      valor_total: situacao.valor,
      payload_enviado: corpoSemDadosPessoais(corpo),
      emitida_por: userId,
    }).select("*").maybeSingle();
    if (ins.error) {
      const corrida = ins.error.code === "23505" ? await notaAtiva(osId) : null;
      if (corrida) return existente(corrida);
      throw new Error(ins.error.message);
    }
    const nota = ins.data as Linha;
    const notaId = String(nota.id);
    const ocultar = [cliente?.nome, cliente?.cpf, cliente?.cnpj];
    await registrarEvento(deps, notaId, "produtos.enviando", { tentativa, modelo, itens: situacao.itens.length });

    let remota: NotaProdutosEmissor;
    try {
      remota = await deps.produtos.emitir(modelo, chave, corpo);
    } catch (err) {
      if (!(err instanceof ErroProvedor) || err.resultadoIncerto) {
        // Pode ter chegado ao emissor: fica "processando" para conferência; nunca reenvia sozinho.
        const campos = { incerto: true, motivo_erro: MSG.incerto };
        await atualizar(notaId, campos);
        await registrarEvento(deps, notaId, "produtos.incerto", { motivo: err instanceof ErroProvedor ? err.motivo : "inesperado" });
        log("envio com resultado incerto", { configId, notaId });
        return json({ nota: notaPublica({ ...nota, ...campos }), aviso: MSG.incerto }, 202);
      }
      const detalhe = err instanceof ErroNfse ? err.detalhe ?? null : null;
      const motivo = err.motivo === "validacao" ? traduzirMotivoProdutos({ mensagem: detalhe }) : err.message;
      const campos = { status: "erro", motivo_erro: motivo };
      await atualizar(notaId, campos);
      await registrarEvento(deps, notaId, "produtos.recusada_no_envio", {
        status_http: err.status ?? null,
        motivo: err.motivo,
        motivo_bruto: semDadosPessoais(detalhe, ocultar),
      });
      log("emissor recusou o envio", { configId, notaId, motivo: err.motivo, status: err.status });
      return json({ error: motivo, nota: notaPublica({ ...nota, ...campos }) }, 502);
    }

    const campos: Linha = { spedy_id: remota.id, spedy_status: remota.status, ambiente_emissor: remota.ambiente, incerto: false };
    if (remota.ambiente !== AMBIENTE_HOMOLOGACAO) {
      Object.assign(campos, { status: "erro", motivo_erro: MSG.ambienteInesperado });
      await atualizar(notaId, campos);
      await registrarEvento(deps, notaId, "produtos.ambiente_inesperado", { ambiente: remota.ambiente, spedy_status: remota.status });
      log("ambiente inesperado na nota", { configId, notaId, ambiente: remota.ambiente });
      return json({ error: MSG.ambienteInesperado, nota: notaPublica({ ...nota, ...campos }) }, 502);
    }
    const st = statusDaNota(remota.status);
    if (st === "rejeitada" || st === "cancelada" || st === "erro") {
      campos.status = st;
      campos.motivo_erro = traduzirMotivoProdutos({ codigo: remota.codigoProcessamento, mensagem: remota.mensagemProcessamento });
      await registrarEvento(deps, notaId, "produtos.rejeitada", {
        spedy_status: remota.status,
        codigo: remota.codigoProcessamento,
        motivo_bruto: semDadosPessoais(remota.mensagemProcessamento, ocultar),
      });
    } else {
      // Autorizada já na resposta continua "processando" até a consulta guardar XML/PDF.
      await registrarEvento(deps, notaId, "produtos.aceita", { spedy_status: remota.status });
    }
    await atualizar(notaId, campos);
    log("nota de produtos enviada", { configId, notaId, modelo, spedy_status: remota.status });
    return json({ nota: notaPublica({ ...nota, ...campos }) });
  });
}
