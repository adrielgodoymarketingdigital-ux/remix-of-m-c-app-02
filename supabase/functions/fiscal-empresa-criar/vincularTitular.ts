// Modo titular de fiscal-empresa-criar: vincula a matriz à empresa TITULAR da
// conta no emissor, sem criar empresa nova (POST /companies não é chamado).
//
// SEGURANÇA (crítico): o modo titular dá à loja a chave da conta titular do
// emissor, que gerencia TODAS as empresas. Ele só pode valer quando:
//   1. quem chama é admin da plataforma (has_role admin, conferido no servidor
//      AQUI: autenticarDonoLiberado também deixa passar dono liberado, então
//      esta é a trava que impede um dono que copiou o CNPJ da titular de
//      receber a chave da titular — teste em acessoDono.test.ts);
//   2. o ambiente é homologação (lerMatrizHomologacao; ativo continua false);
//   3. o CNPJ da matriz, lido do BANCO, é igual ao CNPJ que o PRÓPRIO emissor
//      devolve para o id da titular (secret SPEDY_SANDBOX_TITULAR_ID).
// Nada vem do navegador. O CNPJ do cadastro da loja é digitado pelo usuário, então
// ele sozinho NÃO prova nada: um lojista que digitar o CNPJ da titular no cadastro
// dele NUNCA pode chegar aqui. Se esta função um dia for liberada a lojistas, o
// item 1 continua obrigatório para o modo titular (nunca remover essa trava).
//
// Gravação: marcador MARCADOR_TITULAR em fiscal_segredos (nenhuma cópia da chave
// no banco) e depois spedy_company_id = id da titular. Repetir é seguro: o
// marcador já gravado é aceito, e o vínculo grava os mesmos valores.
import { estadoDaConfig, json, lerSegredo, type Linha, MARCADOR_TITULAR, type DependenciasFiscais } from "../_shared/fiscal/acesso.ts";

export const MSG_TITULAR = {
  vinculada: "Esta é a empresa titular da sua conta no emissor. Foi vinculada sem criar uma empresa nova.",
  emAndamento:
    "Já existe uma conexão em andamento ou interrompida para esta loja. Se não terminar em alguns minutos, precisa de intervenção do suporte (não tente de novo).",
  vinculoNaoSalvo: "Não foi possível gravar o vínculo com a empresa titular. Tente de novo em instantes.",
} as const;

export async function vincularTitular(
  deps: DependenciasFiscais,
  ctx: { userId: string; config: Linha; segredo: Linha | null; titularId: string },
): Promise<Response> {
  const log = deps.log ?? (() => {});
  const configId = String(ctx.config.id);

  // Trava 1 repetida de propósito (ver SEGURANÇA acima).
  if (!(await deps.ehAdmin(ctx.userId))) {
    log("modo titular recusado: não é admin", { configId });
    return json({ error: "Acesso negado" }, 403);
  }

  // Marcador atômico: só ocupa linha vazia; se outra aba já gravou o marcador, segue.
  if (ctx.segredo?.api_key_cifrada !== MARCADOR_TITULAR) {
    let ocupou: boolean;
    if (ctx.segredo) {
      const up = await deps.db.from("fiscal_segredos").update({ api_key_cifrada: MARCADOR_TITULAR })
        .eq("config_id", configId).is("api_key_cifrada", null).select("id");
      if (up.error) throw new Error(up.error.message);
      ocupou = Array.isArray(up.data) && up.data.length === 1;
    } else {
      const ins = await deps.db.from("fiscal_segredos").insert({ config_id: configId, api_key_cifrada: MARCADOR_TITULAR });
      if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
      ocupou = !ins.error;
    }
    if (!ocupou) {
      const agora = await lerSegredo(deps, configId);
      if (agora?.api_key_cifrada !== MARCADOR_TITULAR) return json({ error: MSG_TITULAR.emAndamento }, 409);
    }
  }

  const atualizacao = { spedy_company_id: ctx.titularId, certificado_status: "nao_enviado" };
  const vinc = await deps.db.from("fiscal_config").update(atualizacao).eq("id", configId);
  if (vinc.error) {
    // Marcador fica; a próxima tentativa confere a titular de novo e completa o vínculo.
    log("vínculo da titular não gravado (marcador mantido; pode repetir)", { configId });
    return json({ error: MSG_TITULAR.vinculoNaoSalvo }, 500);
  }

  log("empresa titular vinculada, sem criar empresa", { configId, spedyCompanyId: ctx.titularId });
  return json({ config: estadoDaConfig({ ...ctx.config, ...atualizacao }), modoTitular: true, aviso: MSG_TITULAR.vinculada });
}
