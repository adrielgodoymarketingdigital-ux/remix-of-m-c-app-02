import { supabase } from "@/integrations/supabase/client";
import { dataHoje } from "@/lib/formatters";
import {
  gravarContasFornecedor,
  planoContasNovaOS,
  prepararContasEdicaoOS,
  prepararContasNovaOS,
  type DestinoContas,
  type LinhaServicoFornecedor,
  type ParametrosEdicaoContas,
  type PlanoContasFornecedor,
} from "./contaFornecedorOS.core";

/** Mostrado junto do aviso de "OS salva" quando a conta do fornecedor falhou. */
export const AVISO_FALHA_CONTA_FORNECEDOR =
  "A conta a pagar do fornecedor não foi gravada. Confira em Contas.";

const novoId = () => crypto.randomUUID();

/** Ids das contas de uma OS nova, para gravar em peca_conta_id antes do insert da OS. */
export const idsContasFornecedorNovaOS = (linhas: LinhaServicoFornecedor[]) => prepararContasNovaOS(linhas, novoId);

/** Edição: decide o que fazer com cada conta (só leitura; chamar antes de gravar a OS). */
export async function planejarContasFornecedorEdicao(
  p: Omit<ParametrosEdicaoContas, "hoje" | "novoId">,
): Promise<PlanoContasFornecedor> {
  const plano = await prepararContasEdicaoOS(supabase, { ...p, hoje: dataHoje(), novoId });
  if (import.meta.env.DEV) for (const aviso of plano.avisos) console.info(`[OS] ${aviso}`);
  return plano;
}

/** Grava as contas depois que a OS foi salva. true = tudo certo. */
export async function gravarContasFornecedorOS(plano: PlanoContasFornecedor, destino: DestinoContas): Promise<boolean> {
  const erros = await gravarContasFornecedor(supabase, plano, destino);
  if (erros.length > 0) console.error(`[OS ${destino.numeroOS}] conta a pagar do fornecedor:`, erros.join("; "));
  return erros.length === 0;
}

/** OS recém-criada: uma conta por linha "A Pagar". */
export function criarContasFornecedorNovaOS(
  linhas: LinhaServicoFornecedor[],
  contaIdPorLinha: Array<string | undefined>,
  destino: DestinoContas,
): Promise<boolean> {
  return gravarContasFornecedorOS(planoContasNovaOS(linhas, contaIdPorLinha, destino.numeroOS, dataHoje()), destino);
}
