/**
 * Fotos de um dispositivo como o cartão de Dispositivos as mostra (miniatura,
 * contador e "Ver fotos"). Sem dependências (testado com Deno em
 * scripts/testes-dispositivo-ver-fotos/).
 *
 * Mesma regra do formulário de edição (DialogCadastroDispositivo): vale a
 * lista `fotos`; se ela não tiver nenhuma foto válida, vale a `foto_url`
 * (cadastro antigo). Itens vazios/null são ignorados e a mesma URL não entra
 * duas vezes. As URLs são as das fotos PRINCIPAIS (as salvas no banco).
 */

export interface FotosDoDispositivo {
  fotos?: (string | null | undefined)[] | null;
  foto_url?: string | null;
}

const valida = (url: string | null | undefined): url is string => typeof url === "string" && url.trim() !== "";

export function fotosDoCartao(dispositivo: FotosDoDispositivo): string[] {
  const lista: string[] = [];
  for (const url of dispositivo.fotos ?? []) {
    if (valida(url) && !lista.includes(url)) lista.push(url);
  }
  if (lista.length === 0 && valida(dispositivo.foto_url)) lista.push(dispositivo.foto_url);
  return lista;
}

/** Texto do item do menu: "Ver fotos (3)". Só é usado quando há ao menos 1 foto. */
export function textoVerFotos(quantidade: number): string {
  return `Ver fotos (${quantidade})`;
}

/** Posição anunciada ao leitor de tela: "Foto 2 de 5". */
export function textoPosicaoFoto(indice: number, total: number): string {
  return `Foto ${indice + 1} de ${total}`;
}

/** Arrasto horizontal que troca de foto: -1 anterior, 1 próxima, 0 nada. */
export function direcaoDoArrasto(dx: number, dy: number, minimo = 50): -1 | 0 | 1 {
  if (Math.abs(dx) < minimo || Math.abs(dx) <= Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}
