// Conta com exatamente este e-mail. O filtro da API do Auth é parcial e só
// reduz a lista; quem decide é a comparação aqui.

const POR_PAGINA = 200;
const MAX_PAGINAS = 10;

export interface ContaAuth {
  id: string;
  email?: string | null;
}

export const normalizarEmail = (email: string) => email.trim().toLowerCase();

export async function contaPorEmailExato(
  email: string,
  { supabaseUrl, serviceKey, buscar = fetch }: { supabaseUrl: string; serviceKey: string; buscar?: typeof fetch },
): Promise<ContaAuth | null> {
  const alvo = normalizarEmail(email);
  if (!/^[^\s@]+@[^\s@]+$/.test(alvo)) return null;

  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const res = await buscar(
      `${supabaseUrl}/auth/v1/admin/users?filter=${encodeURIComponent(alvo)}&page=${pagina}&per_page=${POR_PAGINA}`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } },
    );
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error("Erro ao buscar a conta. Tente novamente.");
    }
    const contas: ContaAuth[] = (await res.json())?.users ?? [];
    const achada = contas.find((c) => normalizarEmail(c.email ?? "") === alvo);
    if (achada) return achada;
    if (contas.length < POR_PAGINA) return null;
  }
  return null;
}
