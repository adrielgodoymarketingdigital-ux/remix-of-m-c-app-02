// Importa um módulo de src/ como está na origin/main: cópia de src/ numa pasta
// temporária (git archive), como o importarDaMain de
// scripts/testes-recibo-cor-cabecalho/apoio.ts. Precisa de deno test -A.
let copia: Promise<string> | null = null;

function copiaDaMain(): Promise<string> {
  copia ??= (async () => {
    const raiz = new URL("../../", import.meta.url).pathname;
    const pasta = await Deno.makeTempDir({ prefix: "recibo-os-layout-main-" });
    const r = await new Deno.Command("sh", { args: ["-c", `git archive origin/main src | tar -x -C "${pasta}"`], cwd: raiz }).output();
    if (!r.success) throw new Error(`git archive origin/main falhou: ${new TextDecoder().decode(r.stderr)}`);
    return pasta;
  })();
  return copia;
}

export async function importarDaMain<T>(caminho: string): Promise<T> {
  return (await import(`file://${await copiaDaMain()}/${caminho}`)) as T;
}
