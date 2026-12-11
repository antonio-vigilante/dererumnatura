/**
 * Generatore pseudo-casuale a seme fisso (mulberry32), per le filigrane
 * dell'intestazione: con lo stesso seme la disposizione è identica a ogni
 * pagina e a ogni build.
 */
export function generatore(seme: number) {
  const prossimo = () => {
    seme |= 0; seme = (seme + 0x6d2b79f5) | 0;
    let t = Math.imul(seme ^ (seme >>> 15), 1 | seme);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const tra = (a: number, b: number) => a + (b - a) * prossimo();
  const scegli = <T,>(elenco: readonly T[]) => elenco[Math.floor(prossimo() * elenco.length)];
  return { prossimo, tra, scegli };
}
