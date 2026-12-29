/**
 * ICMS-ST de um item da OS (fase 6): regras puras do diálogo "Informar ICMS-ST".
 * O MecApp não calcula nada: confere o formato e se o valor bate com base ×
 * alíquota. A RPC os_item_icms_st valida de novo.
 *
 * Sem imports "@/": testado com node --test (icmsStItem.test.ts).
 */
import { type IcmsStItem, icmsStConfere, lerIcmsSt } from "./notaProdutosOS.ts";

/** Textos dos campos; números com ponto decimal, como o InputDecimal entrega. */
export interface FormIcmsSt {
  modalidade: string;
  base: string;
  aliquota: string;
  valor: string;
}

export type ErroCampoSt = keyof FormIcmsSt | "divergente";

export const MODALIDADES_ST = ["0", "1", "2", "3", "4", "5", "6"] as const;

export const formDoIcmsSt = (st: IcmsStItem | null | undefined): FormIcmsSt => ({
  modalidade: st ? String(st.modalidade) : "",
  base: st ? String(st.base) : "",
  aliquota: st ? String(st.aliquota) : "",
  valor: st ? String(st.valor) : "",
});

export function validarIcmsSt(f: FormIcmsSt): { ok: true; dados: IcmsStItem } | { ok: false; erros: ErroCampoSt[] } {
  const n = (v: string): number => (v.trim() === "" ? NaN : Number(v.trim().replace(",", ".")));
  const dados: IcmsStItem = { modalidade: n(f.modalidade), base: n(f.base), aliquota: n(f.aliquota), valor: n(f.valor) };
  const erros: ErroCampoSt[] = [];
  if (!(MODALIDADES_ST as readonly string[]).includes(f.modalidade)) erros.push("modalidade");
  if (!(dados.base > 0)) erros.push("base");
  if (!(dados.aliquota > 0 && dados.aliquota <= 100)) erros.push("aliquota");
  if (!(dados.valor > 0)) erros.push("valor");
  if (erros.length > 0 || !lerIcmsSt(dados)) return { ok: false, erros };
  return icmsStConfere(dados) ? { ok: true, dados } : { ok: false, erros: ["divergente"] };
}
