// No lugar do serve() do Deno std: guarda o handler para o teste chamar.
export const serve = (h: (r: Request) => Promise<Response>) => {
  (globalThis as unknown as { handler: typeof h }).handler = h;
};
