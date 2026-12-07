// React mínimo para rodar o hook fora do navegador: cada render() chama o hook
// de novo com as mesmas células (useState/useRef), como o React faria.
let celulas = [];
let indice = 0;
export const estado = { renders: 0 };
export function reiniciar() { celulas = []; indice = 0; estado.renders = 0; }
export function render(hook) { indice = 0; estado.renders++; return hook(); }
export function useState(inicial) {
  const i = indice++;
  if (!(i in celulas)) celulas[i] = typeof inicial === "function" ? inicial() : inicial;
  return [celulas[i], (v) => { celulas[i] = typeof v === "function" ? v(celulas[i]) : v; }];
}
export function useRef(inicial) {
  const i = indice++;
  if (!(i in celulas)) celulas[i] = { current: inicial };
  return celulas[i];
}
export const useCallback = (fn) => fn;
export const useMemo = (fn) => fn();
export function useEffect() {}
export default { useState, useRef, useCallback, useMemo, useEffect };
