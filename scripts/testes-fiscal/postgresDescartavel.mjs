// Postgres REAL e descartável para os testes de concorrência: servidor próprio em
// pasta temporária, só em 127.0.0.1, apagado no fim. Não aceita endereço de banco,
// então não tem como atingir o Supabase.
// PG_BIN=/caminho/postgres17/bin  PG_DIR=/pasta/com/node_modules/pg
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export function subirPostgres(porta) {
  const pg = createRequire(join(resolve(process.env.PG_DIR ?? "."), "noop.js"))("pg");
  const bin = (n) => join(process.env.PG_BIN ?? "", n);
  const pasta = mkdtempSync(join(tmpdir(), "fiscal-pg-"));
  execFileSync(bin("initdb"), ["-D", pasta, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C"], { stdio: "ignore" });
  execFileSync(bin("pg_ctl"), ["-D", pasta, "-w", "-o", `-p ${porta} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''`, "-l", join(pasta, "log"), "start"], { stdio: "ignore" });
  process.on("exit", () => {
    try { execFileSync(bin("pg_ctl"), ["-D", pasta, "-m", "immediate", "stop"], { stdio: "ignore" }); } catch { /* já parou */ }
    rmSync(pasta, { recursive: true, force: true });
  });
  return { pg, cfg: { host: "127.0.0.1", port: porta, user: "postgres", database: "postgres" } };
}
