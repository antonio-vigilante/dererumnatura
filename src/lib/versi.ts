/**
 * Numerazione dei versi, condivisa da ColonnaVersi.astro e dall'Indice dei
 * nomi e dei luoghi, così che le ancore e i numeri mostrati coincidano.
 *
 * Non fanno avanzare il conteggio:
 * - i versi aggiuntivi, con marcatore numero+lettera (es. "{43a}");
 * - le righe di lacuna, "⟨...⟩".
 *
 * "{=N}" fissa il numero del verso a N: serve quando la numerazione
 * tradizionale salta (es. "{=1102}" dopo una lacuna di otto versi).
 */
const reMarcatore = /^\{([^}]+)\}([\s\S]*)$/;
const reVersoAggiuntivo = /^\d+[a-zA-Z]$/;
const reSalto = /^=(\d+)$/;
const reLacuna = /^⟨(\.{3}|…)⟩$/;

export interface VersoNumerato {
  /** Testo del verso senza il marcatore iniziale {…}. */
  testo: string;
  /** Etichetta da mostrare a margine, se il verso ha un marcatore. */
  marcatore: string | null;
  n: number;
  /** Identificatore per l'ancora; null per le lacune, che non sono versi. */
  ancora: string | null;
}

export function numeraVersi(versi: string[], versoIniziale = 1): VersoNumerato[] {
  let n = versoIniziale - 1;
  return versi.map((riga) => {
    const match = riga.match(reMarcatore);
    const testo = match ? match[2].trimStart() : riga;
    let marcatore = match ? match[1].trim() : null;

    if (reLacuna.test(testo.trim())) return { testo, marcatore, n, ancora: null };
    if (marcatore !== null && reVersoAggiuntivo.test(marcatore)) {
      return { testo, marcatore, n, ancora: marcatore };
    }
    const salto = marcatore?.match(reSalto);
    if (salto) {
      marcatore = salto[1];
      n = Number(salto[1]);
    } else {
      n += 1;
    }
    return { testo, marcatore, n, ancora: String(n) };
  });
}
