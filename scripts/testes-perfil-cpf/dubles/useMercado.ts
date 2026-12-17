// Dublê de @/hooks/useMercado (sem Supabase): só o que o FormularioPerfilLoja lê.
export function useMercado() {
  const temFiscal = (globalThis as { __temFiscal?: boolean }).__temFiscal ?? true;
  return { capacidades: { temFiscal }, carregando: false };
}
