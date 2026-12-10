// Importa um módulo de src/ como está na origin/main (ou noutro commit): cópia de
// src/ numa pasta temporária (git archive), como o importarDaMain de
// scripts/testes-recibo-cor-cabecalho/apoio.ts. Precisa de deno test -A.
const copias = new Map<string, Promise<string>>();

function copiaDe(ref: string): Promise<string> {
  let copia = copias.get(ref);
  if (!copia) {
    copia = (async () => {
      const raiz = new URL("../../", import.meta.url).pathname;
      const pasta = await Deno.makeTempDir({ prefix: "recibo-os-layout-" });
      const r = await new Deno.Command("sh", { args: ["-c", `git archive ${ref} src | tar -x -C "${pasta}"`], cwd: raiz }).output();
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

export const importarDaMain = <T>(caminho: string): Promise<T> => importarDe<T>("origin/main", caminho);

/** Commit 2 da uma folha (nível 4 = fotos menores): base de comparação do nível 5 (zoom). */
export const COMMIT_NIVEL_4 = "b71e693";
