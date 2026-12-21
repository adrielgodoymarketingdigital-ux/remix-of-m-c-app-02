// Substitui @/hooks/useFiscalVisivel no empacotamento (build.mjs): o teste liga/desliga.
export const estadoFiscal = { visivel: false };
export function useFiscalVisivel(): boolean {
  return estadoFiscal.visivel;
}
export function useFiscalVisivelStatus() {
  return { visivel: estadoFiscal.visivel, carregando: false };
}
