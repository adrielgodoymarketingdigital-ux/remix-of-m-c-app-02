export const toasts = [];
const registrar = (tipo) => (titulo, opts) => toasts.push({ tipo, titulo, descricao: opts?.description });
export const toast = { error: registrar("error"), success: registrar("success"), info: registrar("info"), warning: registrar("warning") };
