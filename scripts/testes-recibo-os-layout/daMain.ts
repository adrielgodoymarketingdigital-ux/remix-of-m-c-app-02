// Importa um módulo de src/ como está num commit FIXO: cópia de src/ numa pasta
// temporária (git archive), como o importarDaMain de
// scripts/testes-recibo-cor-cabecalho/apoio.ts. Precisa de deno test -A.

/**
 * Main de ANTES do recibo em uma folha (níveis 4 e 5): base de "níveis 0 a 3 iguais
 * aos de sempre". Fixo de propósito: depois do push a origin/main passa a conter o
 * próprio recibo novo, e comparar com ela deixaria de provar alguma coisa.
 */
export const COMMIT_MAIN_ANTES_DO_RECIBO = "ed01264cb67673c9e221e77b16520859b1c40023";

/**
 * Commit 2 da uma folha (nível 4 = fotos menores), já na branch publicada: base de
 * "níveis 0 a 4 iguais" para o nível 5 (zoom). Fixo: o nível 4 não pode mudar depois.
 */
export const COMMIT_NIVEL_4 = "a9ea29fdebb7a9e9f2297bf4ceb3b7932bb4ea8e";

const copias = new Map<string, Promise<string>>();
const raiz = () => new URL("../../", import.meta.url).pathname;

/** Falha (nunca pula) se o commit não estiver neste clone, dizendo como buscar. */
async function exigirCommit(ref: string): Promise<void> {
  const r = await new Deno.Command("git", { args: ["cat-file", "-e", `${ref}^{commit}`], cwd: raiz(), stderr: "null" }).output();
  if (!r.success) {
    throw new Error(
      `O commit ${ref} (base de comparação dos testes do recibo) não existe neste clone. ` +
        `Busque o histórico com "git fetch origin" (ou "git fetch --unshallow" num clone raso) e rode os testes de novo.`,
    );
  }
}

function copiaDe(ref: string): Promise<string> {
  let copia = copias.get(ref);
  if (!copia) {
    copia = (async () => {
      await exigirCommit(ref);
      const pasta = await Deno.makeTempDir({ prefix: "recibo-os-layout-" });
      const r = await new Deno.Command("sh", { args: ["-c", `git archive ${ref} src | tar -x -C "${pasta}"`], cwd: raiz() }).output();
      if (!r.success) throw new Error(`git archive ${ref} falhou: ${new TextDecoder().decode(r.stderr)}`);
      return pasta;
    })();
    copias.set(ref, copia);
  }
  return copia;
}

export async function importarDe<T>(ref: string, caminho: string): Promise<T> {
  return (await import(`file://${await copiaDe(ref)}/${caminho}`)) as T;
}

export const importarDaMain = <T>(caminho: string): Promise<T> => importarDe<T>(COMMIT_MAIN_ANTES_DO_RECIBO, caminho);
