"use client"; // Obbligatorio in Next.js per Three.js!

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { KeyboardControls, PointerLockControls, useKeyboardControls } from "@react-three/drei";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";

// =====================================================================
// 1. DIMENSIONI DEL MONDO
// =====================================================================

// Il mondo è infinito come in Minecraft: viene generato a "chunk" 16x16 mentre cammini,
// fino al bordo del mondo di Minecraft a ±30.000.000 blocchi.
const CHUNK = 16;
const ALTEZZA = 128; // altezza massima di costruzione
const LIMITE_MONDO = 30_000_000;
const LIVELLO_MARE = 62; // come in Minecraft
const QUOTA_ROCCIA = 88; // sopra questa quota le montagne sono di pietra
const QUOTA_NEVE = 100; // ...e sopra questa sono innevate
const BUDGET_MS = 6; // tempo massimo per frame dedicato a costruire nuovi chunk

// Curvatura del pianeta: il terreno lontano scende sotto l'orizzonte come sulla Terra
const RAGGIO_PIANETA = 500;
const CURVATURA = 1 / (2 * RAGGIO_PIANETA);

const COLORE_CIELO = "#9fd0ff";
const COLORE_SOTT_ACQUA = "#1f4fa8";

// Ciclo giorno/notte: un giorno intero dura 20 minuti, come in Minecraft.
// tempo 0 = alba (06:00), 0.25 = mezzogiorno, 0.5 = tramonto, 0.75 = mezzanotte
const DURATA_GIORNO = 20 * 60; // secondi
const NEBBIA_VICINA = 50;
// La nebbia nasconde il bordo dei chunk caricati: dipende dalla distanza di vista scelta
const nebbiaLontana = (vista: number) => vista * CHUNK - 8;

// =====================================================================
// IMPOSTAZIONI E MENU INIZIALE
// =====================================================================

// Impostazioni del giocatore (valgono per ogni partita e si salvano nel browser)
type Impostazioni = {
  nome: string;
  vista: number; // distanza di rendering in chunk
  fov: number; // campo visivo in gradi
  sensibilita: number; // moltiplicatore della velocità del mouse
  coordinate: boolean; // mostra coordinate e ora
};
const IMPOSTAZIONI_PREDEFINITE: Impostazioni = { nome: "Giocatore", vista: 8, fov: 72, sensibilita: 1, coordinate: true };
const LIMITI = { vista: [4, 12], fov: [60, 110], sensibilita: [0.3, 2] } as const;

// Come inizia una nuova partita
type OraInizio = "alba" | "mezzogiorno" | "tramonto" | "mezzanotte";
type Luogo = "prato" | "spiaggia" | "montagna";
type Modalita = "creativa" | "sopravvivenza";
type OpzioniMondo = { seme: string; ora: OraInizio; luogo: Luogo; modalita: Modalita };
const OPZIONI_PREDEFINITE: OpzioniMondo = { seme: "", ora: "alba", luogo: "prato", modalita: "creativa" };

const MODALITA: Record<Modalita, { nome: string; descrizione: string }> = {
  creativa: {
    nome: "Creativa",
    descrizione: "Blocchi infiniti, puoi volare e rompere tutto all'istante. Nessun pericolo.",
  },
  sopravvivenza: {
    nome: "Sopravvivenza",
    descrizione: "Parti a mani vuote: raccogli risorse, fabbrica picconi e difenditi da zombie e creeper.",
  },
};

const ORE: Record<OraInizio, { nome: string; tempo: number }> = {
  alba: { nome: "Alba", tempo: 0.03 },
  mezzogiorno: { nome: "Mezzogiorno", tempo: 0.25 },
  tramonto: { nome: "Tramonto", tempo: 0.46 },
  mezzanotte: { nome: "Mezzanotte", tempo: 0.75 },
};
const LUOGHI: Record<Luogo, string> = {
  prato: "In un prato",
  spiaggia: "Su una spiaggia",
  montagna: "Su una montagna",
};

const limita = (v: unknown, [min, max]: readonly [number, number], predefinito: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : predefinito;

// Seme scritto dal giocatore: un numero resta tale, un testo diventa un numero (come in Minecraft);
// vuoto = mondo casuale
function semeDaTesto(testo: string): number {
  const t = testo.trim();
  if (t === "") return Math.floor(Math.random() * 1_000_000_000);
  if (/^-?\d{1,9}$/.test(t)) return Number(t);
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) | 0;
  return h;
}

// =====================================================================
// MULTIGIOCATORE (il server è in server/multiplayer.mjs: npm run server)
// =====================================================================

type GiocatoreRete = { id: number; nome: string; x: number; y: number; z: number; ry: number; rx: number };
type Benvenuto = {
  id: number;
  seme: number;
  tempo: number; // ora del giorno del server (0-1)
  giocatori: GiocatoreRete[]; // chi c'è già
  modifiche: number[]; // blocchi cambiati finora: x, y, z, tipo, x, y, z, tipo...
};
type MessaggioRete =
  | { t: "entrato"; id: number; nome: string }
  | { t: "uscito"; id: number; nome: string }
  | { t: "pos"; id: number; x: number; y: number; z: number; ry: number; rx: number }
  | { t: "blocchi"; l: number[] };

const numeroValido = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const eMessaggio = (v: unknown): v is { t: string } =>
  typeof v === "object" && v !== null && typeof (v as { t?: unknown }).t === "string";

// Connessione al server. I messaggi arrivati prima che la partita sia pronta restano in coda.
class Connessione {
  private coda: MessaggioRete[] = [];
  private gestore: ((m: MessaggioRete) => void) | null = null;
  private volontaria = false;
  onChiusa: (() => void) | null = null;

  constructor(
    private ws: WebSocket,
    public id: number,
    public nome: string
  ) {
    ws.onmessage = (e) => {
      let m: unknown;
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (!eMessaggio(m)) return;
      if (this.gestore) this.gestore(m as MessaggioRete);
      else this.coda.push(m as MessaggioRete);
    };
    ws.onclose = () => {
      if (!this.volontaria) this.onChiusa?.();
    };
  }

  // Chiama "f" se la connessione cade (non quando la chiudi tu); restituisce la funzione per smettere
  quandoChiusa(f: () => void) {
    this.onChiusa = f;
    return () => {
      this.onChiusa = null;
    };
  }

  ascolta(g: ((m: MessaggioRete) => void) | null) {
    this.gestore = g;
    if (!g) return;
    const arretrati = this.coda;
    this.coda = [];
    for (const m of arretrati) g(m);
  }

  invia(m: object) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  chiudi() {
    this.volontaria = true;
    this.ws.close();
  }
}

// Si collega al server e aspetta il "benvenuto" con il mondo (seme, blocchi cambiati, giocatori)
function connetti(
  indirizzo: string,
  nome: string,
  seme: number,
  tempo: number
): Promise<{ rete: Connessione; benvenuto: Benvenuto }> {
  return new Promise((risolvi, rifiuta) => {
    if (!/^wss?:\/\/.+/i.test(indirizzo)) {
      rifiuta(new Error("L'indirizzo deve iniziare con ws:// (o wss://)"));
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(indirizzo);
    } catch {
      rifiuta(new Error("Indirizzo non valido"));
      return;
    }
    let finito = false;
    const fallisci = (messaggio: string) => {
      if (finito) return;
      finito = true;
      clearTimeout(timeout);
      ws.onmessage = ws.onclose = ws.onerror = null;
      ws.close();
      rifiuta(new Error(messaggio));
    };
    const timeout = setTimeout(() => fallisci("Il server non risponde"), 8000);

    ws.onopen = () => ws.send(JSON.stringify({ t: "entra", nome, seme, tempo }));
    ws.onerror = () => fallisci(`Impossibile collegarsi a ${indirizzo}. Il server è acceso?`);
    ws.onclose = () => fallisci("Il server ha chiuso la connessione");
    ws.onmessage = (e) => {
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (m.t === "errore") return fallisci(typeof m.messaggio === "string" ? m.messaggio : "Accesso rifiutato");
      if (m.t !== "benvenuto") return;
      if (!numeroValido(m.id) || !numeroValido(m.seme) || !numeroValido(m.tempo) || !Array.isArray(m.giocatori) || !Array.isArray(m.modifiche))
        return fallisci("Risposta del server non valida");
      if (finito) return;
      finito = true;
      clearTimeout(timeout);
      const benvenuto: Benvenuto = {
        id: m.id,
        seme: m.seme,
        tempo: m.tempo,
        giocatori: (m.giocatori as GiocatoreRete[]).filter(
          (g) => numeroValido(g?.id) && typeof g.nome === "string" && numeroValido(g.x) && numeroValido(g.y) && numeroValido(g.z)
        ),
        modifiche: (m.modifiche as unknown[]).filter(numeroValido),
      };
      risolvi({ rete: new Connessione(ws, benvenuto.id, nome), benvenuto });
    };
  });
}

// Come inizia una partita: scelte fatte nel menu
type Avvio = {
  chiave: number; // cambia a ogni partita, per ricreare il mondo
  seme: number;
  tempo: number;
  luogo: Luogo;
  modalita: Modalita;
  impostazioni: Impostazioni;
  rete: Connessione | null; // null = giocatore singolo
  benvenuto: Benvenuto | null;
};

// =====================================================================
// 2. TIPI DI BLOCCO E TEXTURE
// =====================================================================

const ARIA = 0;
const ERBA = 1;
const TERRA = 2;
const PIETRA = 3;
const PIETRISCO = 4;
const TRONCO = 5;
const ASSI = 6;
const FOGLIE = 7;
const VETRO = 8;
const MATTONI = 9;
const SABBIA = 10;
const CARBONE = 11;
const DIAMANTE = 12;
const BEDROCK = 13;
const ACQUA = 14;
const NEVE = 15;
const TORCIA = 16;
const TAVOLO = 17;
const LIBRERIA = 18;
const PIETRA_LUMINOSA = 19;
const MATTONI_PIETRA = 20;
const OSSIDIANA = 21;
const ORO = 22;
const LANA_BIANCA = 23;
const LANA_ROSSA = 24;
const LANA_BLU = 25;
const LANA_GIALLA = 26;
const LANA_VERDE = 27;
const FIORE_ROSSO = 28;
const FIORE_GIALLO = 29;
const ERBA_ALTA = 30;
// Blocchi orientati: 4 id consecutivi, uno per direzione (0 = +Z, 1 = -X, 2 = -Z, 3 = +X)
const FORNACE = 32; // 32..35
const ZUCCA = 36; // 36..39
// Porta: 16 id = direzione * 4 + aperta * 2 + metà superiore
const PORTA = 40; // 40..55
// Oggetti (non si piazzano nel mondo)
const BASTONE = 56;
const PICCONE_LEGNO = 57;
const PICCONE_PIETRA = 58;
const PICCONE_DIAMANTE = 59;
const CARBONE_PEZZO = 60;
const DIAMANTE_GEMMA = 61;
const CARNE_MARCIA = 62; // lasciata dai mostri: si mangia per recuperare salute
// Altri blocchi
const LETTO = 63;
const FERRO_MINERALE = 64;
const GHIAIA = 65;
// Altri oggetti
const LINGOTTO_FERRO = 66;
const FILO = 67; // lasciato dai ragni
const PICCONE_FERRO = 68;
const PALA_LEGNO = 69;
const PALA_PIETRA = 70;
const PALA_FERRO = 71;
const PALA_DIAMANTE = 72;
const ASCIA_LEGNO = 73;
const ASCIA_PIETRA = 74;
const ASCIA_FERRO = 75;
const ASCIA_DIAMANTE = 76;
const SPADA_LEGNO = 77;
const SPADA_PIETRA = 78;
const SPADA_FERRO = 79;
const SPADA_DIAMANTE = 80;

const idPorta = (dir: number, aperta: number, sopra: number) => PORTA + dir * 4 + aperta * 2 + sopra;
const ePorta = (t: number) => t >= PORTA && t < PORTA + 16;
const infoPorta = (t: number) => ({ dir: (t - PORTA) >> 2, aperta: ((t - PORTA) >> 1) & 1, sopra: (t - PORTA) & 1 });

// Posizione di ogni texture 16x16 nell'atlante (una striscia orizzontale)
const T = {
  ERBA_SOPRA: 0,
  ERBA_LATO: 1,
  TERRA: 2,
  PIETRA: 3,
  PIETRISCO: 4,
  TRONCO_LATO: 5,
  TRONCO_SOPRA: 6,
  ASSI: 7,
  FOGLIE: 8,
  VETRO: 9,
  MATTONI: 10,
  SABBIA: 11,
  CARBONE: 12,
  DIAMANTE: 13,
  BEDROCK: 14,
  ACQUA: 15,
  NEVE: 16,
  TORCIA: 17,
  PORTA_SOTTO: 18,
  PORTA_SOPRA: 19,
  TAVOLO_SOPRA: 20,
  TAVOLO_LATO: 21,
  LIBRERIA: 22,
  PIETRA_LUMINOSA: 23,
  MATTONI_PIETRA: 24,
  OSSIDIANA: 25,
  ORO: 26,
  LANA_BIANCA: 27,
  LANA_ROSSA: 28,
  LANA_BLU: 29,
  LANA_GIALLA: 30,
  LANA_VERDE: 31,
  FIORE_ROSSO: 32,
  FIORE_GIALLO: 33,
  ERBA_ALTA: 34,
  FORNACE_LATO: 35,
  FORNACE_FRONTE: 36,
  FORNACE_SOPRA: 37,
  ZUCCA_SOPRA: 38,
  ZUCCA_LATO: 39,
  ZUCCA_FACCIA: 40,
  BASTONE: 41,
  PICCONE_LEGNO: 42,
  PICCONE_PIETRA: 43,
  PICCONE_DIAMANTE: 44,
  CARBONE_PEZZO: 45,
  DIAMANTE_GEMMA: 46,
  CARNE_MARCIA: 47,
  LETTO_SOPRA: 48,
  LETTO_LATO: 49,
  FERRO_MINERALE: 50,
  GHIAIA: 51,
  LINGOTTO_FERRO: 52,
  FILO: 53,
  PICCONE_FERRO: 54,
  PALA_LEGNO: 55,
  PALA_PIETRA: 56,
  PALA_FERRO: 57,
  PALA_DIAMANTE: 58,
  ASCIA_LEGNO: 59,
  ASCIA_PIETRA: 60,
  ASCIA_FERRO: 61,
  ASCIA_DIAMANTE: 62,
  SPADA_LEGNO: 63,
  SPADA_PIETRA: 64,
  SPADA_FERRO: 65,
  SPADA_DIAMANTE: 66,
} as const;
const NUM_TILE = 67;

type DefBlocco = {
  nome: string;
  sopra: number;
  lato: number;
  sotto: number;
  trasparente?: boolean;
  indistruttibile?: boolean;
  forma?: "torcia" | "porta" | "croce" | "letto"; // forme diverse dal cubo
  luce?: number; // luce emessa (0-15), come in Minecraft
  passabile?: boolean; // ci si cammina attraverso
  appoggio?: boolean; // si rompe se togli il blocco sotto
  sostituibile?: boolean; // piazzandoci sopra un blocco, sparisce (erba alta)
  fronte?: number; // texture della faccia anteriore (blocchi orientati)
  dir?: number;
  base?: number; // id "principale" per le varianti (direzioni, porta aperta...)
  icona?: number; // texture per la hotbar
  oggetto?: boolean; // si tiene in mano o nello zaino ma non si piazza nel mondo (bastoni, picconi...)
  // Attrezzi: livello 1 legno, 2 pietra, 3 ferro, 4 diamante
  piccone?: number; // roccia e minerali
  pala?: number; // terra, sabbia, ghiaia, neve
  ascia?: number; // legno
  spada?: number; // fa più danno ai mostri
  cibo?: number; // punti di salute che ridà mangiandolo (click destro)
};

const uguale = (nome: string, tile: number, extra: Partial<DefBlocco> = {}): DefBlocco => ({
  nome,
  sopra: tile,
  lato: tile,
  sotto: tile,
  ...extra,
});

const BLOCCHI: Record<number, DefBlocco> = {
  [ERBA]: { nome: "Erba", sopra: T.ERBA_SOPRA, lato: T.ERBA_LATO, sotto: T.TERRA },
  [TERRA]: uguale("Terra", T.TERRA),
  [PIETRA]: uguale("Pietra", T.PIETRA),
  [PIETRISCO]: uguale("Pietrisco", T.PIETRISCO),
  [TRONCO]: { nome: "Tronco", sopra: T.TRONCO_SOPRA, lato: T.TRONCO_LATO, sotto: T.TRONCO_SOPRA },
  [ASSI]: uguale("Assi di legno", T.ASSI),
  [FOGLIE]: uguale("Foglie", T.FOGLIE, { trasparente: true }),
  [VETRO]: uguale("Vetro", T.VETRO, { trasparente: true }),
  [MATTONI]: uguale("Mattoni", T.MATTONI),
  [SABBIA]: uguale("Sabbia", T.SABBIA),
  [CARBONE]: uguale("Minerale di carbone", T.CARBONE),
  [DIAMANTE]: uguale("Minerale di diamante", T.DIAMANTE),
  [BEDROCK]: uguale("Bedrock", T.BEDROCK, { indistruttibile: true }),
  [ACQUA]: uguale("Acqua", T.ACQUA, { trasparente: true }),
  [NEVE]: uguale("Neve", T.NEVE),
  [TORCIA]: uguale("Torcia", T.TORCIA, { forma: "torcia", trasparente: true, passabile: true, luce: 14 }),
  [TAVOLO]: { nome: "Banco da lavoro", sopra: T.TAVOLO_SOPRA, lato: T.TAVOLO_LATO, sotto: T.ASSI },
  [LIBRERIA]: { nome: "Libreria", sopra: T.ASSI, lato: T.LIBRERIA, sotto: T.ASSI },
  [PIETRA_LUMINOSA]: uguale("Pietra luminosa", T.PIETRA_LUMINOSA, { luce: 15 }),
  [MATTONI_PIETRA]: uguale("Mattoni di pietra", T.MATTONI_PIETRA),
  [OSSIDIANA]: uguale("Ossidiana", T.OSSIDIANA),
  [ORO]: uguale("Blocco d'oro", T.ORO),
  [LANA_BIANCA]: uguale("Lana bianca", T.LANA_BIANCA),
  [LANA_ROSSA]: uguale("Lana rossa", T.LANA_ROSSA),
  [LANA_BLU]: uguale("Lana blu", T.LANA_BLU),
  [LANA_GIALLA]: uguale("Lana gialla", T.LANA_GIALLA),
  [LANA_VERDE]: uguale("Lana verde", T.LANA_VERDE),
  [FIORE_ROSSO]: uguale("Papavero", T.FIORE_ROSSO, { forma: "croce", trasparente: true, passabile: true, appoggio: true }),
  [FIORE_GIALLO]: uguale("Dente di leone", T.FIORE_GIALLO, { forma: "croce", trasparente: true, passabile: true, appoggio: true }),
  [ERBA_ALTA]: uguale("Erba alta", T.ERBA_ALTA, {
    forma: "croce",
    trasparente: true,
    passabile: true,
    appoggio: true,
    sostituibile: true,
  }),
  [BASTONE]: uguale("Bastone", T.BASTONE, { oggetto: true }),
  [PICCONE_LEGNO]: uguale("Piccone di legno", T.PICCONE_LEGNO, { oggetto: true, piccone: 1 }),
  [PICCONE_PIETRA]: uguale("Piccone di pietra", T.PICCONE_PIETRA, { oggetto: true, piccone: 2 }),
  [PICCONE_FERRO]: uguale("Piccone di ferro", T.PICCONE_FERRO, { oggetto: true, piccone: 3 }),
  [PICCONE_DIAMANTE]: uguale("Piccone di diamante", T.PICCONE_DIAMANTE, { oggetto: true, piccone: 4 }),
  [PALA_LEGNO]: uguale("Pala di legno", T.PALA_LEGNO, { oggetto: true, pala: 1 }),
  [PALA_PIETRA]: uguale("Pala di pietra", T.PALA_PIETRA, { oggetto: true, pala: 2 }),
  [PALA_FERRO]: uguale("Pala di ferro", T.PALA_FERRO, { oggetto: true, pala: 3 }),
  [PALA_DIAMANTE]: uguale("Pala di diamante", T.PALA_DIAMANTE, { oggetto: true, pala: 4 }),
  [ASCIA_LEGNO]: uguale("Ascia di legno", T.ASCIA_LEGNO, { oggetto: true, ascia: 1 }),
  [ASCIA_PIETRA]: uguale("Ascia di pietra", T.ASCIA_PIETRA, { oggetto: true, ascia: 2 }),
  [ASCIA_FERRO]: uguale("Ascia di ferro", T.ASCIA_FERRO, { oggetto: true, ascia: 3 }),
  [ASCIA_DIAMANTE]: uguale("Ascia di diamante", T.ASCIA_DIAMANTE, { oggetto: true, ascia: 4 }),
  [SPADA_LEGNO]: uguale("Spada di legno", T.SPADA_LEGNO, { oggetto: true, spada: 1 }),
  [SPADA_PIETRA]: uguale("Spada di pietra", T.SPADA_PIETRA, { oggetto: true, spada: 2 }),
  [SPADA_FERRO]: uguale("Spada di ferro", T.SPADA_FERRO, { oggetto: true, spada: 3 }),
  [SPADA_DIAMANTE]: uguale("Spada di diamante", T.SPADA_DIAMANTE, { oggetto: true, spada: 4 }),
  [LINGOTTO_FERRO]: uguale("Lingotto di ferro", T.LINGOTTO_FERRO, { oggetto: true }),
  [FILO]: uguale("Filo", T.FILO, { oggetto: true }),
  [LETTO]: {
    nome: "Letto",
    sopra: T.LETTO_SOPRA,
    lato: T.LETTO_LATO,
    sotto: T.ASSI,
    forma: "letto",
    trasparente: true,
    icona: T.LETTO_SOPRA,
  },
  [FERRO_MINERALE]: uguale("Minerale di ferro", T.FERRO_MINERALE),
  [GHIAIA]: uguale("Ghiaia", T.GHIAIA),
  [CARBONE_PEZZO]: uguale("Carbone", T.CARBONE_PEZZO, { oggetto: true }),
  [DIAMANTE_GEMMA]: uguale("Diamante", T.DIAMANTE_GEMMA, { oggetto: true }),
  [CARNE_MARCIA]: uguale("Carne marcia", T.CARNE_MARCIA, { oggetto: true, cibo: 4 }),
};

for (let dir = 0; dir < 4; dir++) {
  BLOCCHI[FORNACE + dir] = {
    nome: "Fornace",
    sopra: T.FORNACE_SOPRA,
    lato: T.FORNACE_LATO,
    sotto: T.FORNACE_SOPRA,
    fronte: T.FORNACE_FRONTE,
    dir,
    base: FORNACE,
    icona: T.FORNACE_FRONTE,
  };
  BLOCCHI[ZUCCA + dir] = {
    nome: "Lanterna di zucca",
    sopra: T.ZUCCA_SOPRA,
    lato: T.ZUCCA_LATO,
    sotto: T.ZUCCA_SOPRA,
    fronte: T.ZUCCA_FACCIA,
    dir,
    base: ZUCCA,
    icona: T.ZUCCA_FACCIA,
    luce: 15,
  };
  for (let aperta = 0; aperta < 2; aperta++) {
    for (let sopra = 0; sopra < 2; sopra++) {
      BLOCCHI[idPorta(dir, aperta, sopra)] = uguale("Porta di legno", sopra ? T.PORTA_SOPRA : T.PORTA_SOTTO, {
        forma: "porta",
        trasparente: true,
        passabile: aperta === 1,
        appoggio: sopra === 0,
        base: PORTA,
        icona: T.PORTA_SOPRA,
      });
    }
  }
}

const baseDi = (t: number) => BLOCCHI[t]?.base ?? t;

// Tutti gli oggetti che si possono scegliere dall'inventario (tasto Q)
const INVENTARIO = [
  ERBA, TERRA, PIETRA, PIETRISCO, SABBIA, NEVE, TRONCO, ASSI, FOGLIE, VETRO,
  MATTONI, MATTONI_PIETRA, OSSIDIANA, CARBONE, DIAMANTE, ORO, ACQUA, TORCIA,
  PORTA, TAVOLO, FORNACE, LIBRERIA, PIETRA_LUMINOSA, ZUCCA, LANA_BIANCA, LANA_ROSSA,
  LANA_BLU, LANA_GIALLA, LANA_VERDE, FIORE_ROSSO, FIORE_GIALLO, ERBA_ALTA,
  LETTO, GHIAIA, FERRO_MINERALE,
  BASTONE, CARBONE_PEZZO, LINGOTTO_FERRO, DIAMANTE_GEMMA, FILO, CARNE_MARCIA,
  PICCONE_LEGNO, PICCONE_PIETRA, PICCONE_FERRO, PICCONE_DIAMANTE,
  PALA_LEGNO, PALA_PIETRA, PALA_FERRO, PALA_DIAMANTE,
  ASCIA_LEGNO, ASCIA_PIETRA, ASCIA_FERRO, ASCIA_DIAMANTE,
  SPADA_LEGNO, SPADA_PIETRA, SPADA_FERRO, SPADA_DIAMANTE,
];

// Le foglie si possono prendere dagli alberi con il click centrale; tutto il resto con il tasto Q
const HOTBAR_INIZIALE = [ERBA, PIETRA, ASSI, VETRO, TORCIA, PORTA, TAVOLO, LIBRERIA, PIETRA_LUMINOSA];

// ---------------------------------------------------------------------
// SOPRAVVIVENZA: scavo con i picconi, oggetti raccolti, ricette e salute
// ---------------------------------------------------------------------

const nomeOggetto = (tipo: number) => (tipo ? BLOCCHI[tipo].nome : "Vuoto");
const eOggetto = (tipo: number) => !!BLOCCHI[tipo]?.oggetto;

// Blocchi a mani nude: secondi per romperli
const DUREZZA_MANO: Record<number, number> = {
  [ERBA]: 0.9, [TERRA]: 0.75, [SABBIA]: 0.75, [NEVE]: 0.3, [FOGLIE]: 0.3, [VETRO]: 0.45,
  [TRONCO]: 3, [ASSI]: 3, [TAVOLO]: 3.75, [LIBRERIA]: 2.25, [PORTA]: 4.5, [ZUCCA]: 1.5,
  [PIETRA_LUMINOSA]: 0.45, [GHIAIA]: 0.9, [LETTO]: 0.3,
  [LANA_BIANCA]: 1.2, [LANA_ROSSA]: 1.2, [LANA_BLU]: 1.2, [LANA_GIALLA]: 1.2, [LANA_VERDE]: 1.2,
  [TORCIA]: 0, [FIORE_ROSSO]: 0, [FIORE_GIALLO]: 0, [ERBA_ALTA]: 0,
};

// Blocchi di roccia: servono i picconi. [durezza come in Minecraft, livello di piccone necessario]
// Livelli: 1 legno, 2 pietra, 3 ferro, 4 diamante (come in Minecraft)
const ROCCIA: Record<number, [number, number]> = {
  [PIETRA]: [1.5, 1],
  [PIETRISCO]: [2, 1],
  [MATTONI]: [2, 1],
  [MATTONI_PIETRA]: [1.5, 1],
  [CARBONE]: [3, 1],
  [FORNACE]: [3.5, 1],
  [FERRO_MINERALE]: [3, 2],
  [ORO]: [3, 3],
  [DIAMANTE]: [3, 3],
  [OSSIDIANA]: [50, 4],
};
// Blocchi che la pala e l'ascia rompono più in fretta
const DA_PALA = new Set([ERBA, TERRA, SABBIA, GHIAIA, NEVE]);
const DA_ASCIA = new Set([TRONCO, ASSI, TAVOLO, LIBRERIA, PORTA]);
const VELOCITA_ATTREZZO = [1, 2, 4, 6, 8]; // mano, legno, pietra, ferro, diamante

const livelloPiccone = (attrezzo: number) => BLOCCHI[attrezzo]?.piccone ?? 0;

// Con l'attrezzo giusto il blocco lascia qualcosa? (la roccia a mani nude o con un piccone troppo debole no)
function puoiRaccogliere(tipo: number, attrezzo: number) {
  const r = ROCCIA[baseDi(tipo)];
  return !r || livelloPiccone(attrezzo) >= r[1];
}

// Secondi per rompere un blocco con l'oggetto in mano (stesse formule di Minecraft)
function tempoScavo(tipo: number, attrezzo: number): number {
  if (tipo === ARIA || BLOCCHI[tipo]?.indistruttibile) return Infinity;
  const b = baseDi(tipo);
  const r = ROCCIA[b];
  if (r) {
    const velocita = VELOCITA_ATTREZZO[livelloPiccone(attrezzo)];
    return ((puoiRaccogliere(b, attrezzo) ? 1.5 : 5) * r[0]) / velocita;
  }
  const base = DUREZZA_MANO[b] ?? 1;
  const def = BLOCCHI[attrezzo];
  if (DA_PALA.has(b)) return base / VELOCITA_ATTREZZO[def?.pala ?? 0];
  if (DA_ASCIA.has(b)) return base / VELOCITA_ATTREZZO[def?.ascia ?? 0];
  return base;
}

// Cosa finisce nello zaino quando rompi un blocco (0 = niente)
function oggettoDrop(tipo: number, attrezzo: number): number {
  const b = baseDi(tipo);
  if (b === ARIA || b === ACQUA || b === FOGLIE || b === ERBA_ALTA || b === BEDROCK) return 0;
  if (!puoiRaccogliere(b, attrezzo)) return 0;
  if (b === ERBA) return TERRA; // come in Minecraft: l'erba dà terra
  if (b === PIETRA) return PIETRISCO;
  if (b === CARBONE) return CARBONE_PEZZO;
  if (b === DIAMANTE) return DIAMANTE_GEMMA;
  return b; // il minerale di ferro si scioglie in lingotti nella fabbricazione
}

// Le ricette degli attrezzi: stessa forma per legno, pietra, ferro e diamante
const MATERIALI_ATTREZZI: [number, number[]][] = [
  [ASSI, [PICCONE_LEGNO, PALA_LEGNO, ASCIA_LEGNO, SPADA_LEGNO]],
  [PIETRISCO, [PICCONE_PIETRA, PALA_PIETRA, ASCIA_PIETRA, SPADA_PIETRA]],
  [LINGOTTO_FERRO, [PICCONE_FERRO, PALA_FERRO, ASCIA_FERRO, SPADA_FERRO]],
  [DIAMANTE_GEMMA, [PICCONE_DIAMANTE, PALA_DIAMANTE, ASCIA_DIAMANTE, SPADA_DIAMANTE]],
];
// [quanto materiale, quanti bastoni] per piccone, pala, ascia, spada
const DOSI_ATTREZZI: [number, number][] = [
  [3, 2],
  [1, 2],
  [3, 2],
  [2, 1],
];

type Ricetta = { risultato: number; quantita: number; ingredienti: [number, number][] };
const RICETTE: Ricetta[] = [
  { risultato: ASSI, quantita: 4, ingredienti: [[TRONCO, 1]] },
  { risultato: BASTONE, quantita: 4, ingredienti: [[ASSI, 2]] },
  ...MATERIALI_ATTREZZI.flatMap(([materiale, attrezzi]) =>
    attrezzi.map((a, i): Ricetta => ({
      risultato: a,
      quantita: 1,
      ingredienti: [
        [materiale, DOSI_ATTREZZI[i][0]],
        [BASTONE, DOSI_ATTREZZI[i][1]],
      ],
    }))
  ),
  // Fondere il ferro (semplificato: serve un pezzo di carbone come combustibile)
  { risultato: LINGOTTO_FERRO, quantita: 1, ingredienti: [[FERRO_MINERALE, 1], [CARBONE_PEZZO, 1]] },
  { risultato: LETTO, quantita: 1, ingredienti: [[FILO, 3], [ASSI, 3]] },
  { risultato: TORCIA, quantita: 4, ingredienti: [[CARBONE_PEZZO, 1], [BASTONE, 1]] },
  { risultato: TAVOLO, quantita: 1, ingredienti: [[ASSI, 4]] },
  { risultato: PORTA, quantita: 1, ingredienti: [[ASSI, 6]] },
  { risultato: LIBRERIA, quantita: 1, ingredienti: [[ASSI, 6]] },
  { risultato: FORNACE, quantita: 1, ingredienti: [[PIETRISCO, 8]] },
  { risultato: PIETRA, quantita: 1, ingredienti: [[PIETRISCO, 1]] },
  { risultato: MATTONI_PIETRA, quantita: 4, ingredienti: [[PIETRA, 4]] },
  { risultato: VETRO, quantita: 1, ingredienti: [[SABBIA, 2]] },
];
type Scorte = Record<number, number>;
const puoiFabbricare = (s: Scorte, r: Ricetta) => r.ingredienti.every(([t, n]) => (s[t] ?? 0) >= n);

// Lo zaino come lo vede il giocatore in gioco: raccoglie e consuma un oggetto alla volta
type Zaino = { raccogli: (tipo: number) => void; consuma: (tipo: number) => boolean };

// Salute: 20 punti = 10 cuori. Tutta la logica è qui, senza React, così si può provare da sola.
const VITA_MAX = 20;
const ARIA_SEC = 10; // secondi di fiato sott'acqua
const CADUTA_SICURA = 3; // blocchi di caduta senza danni
const PAUSA_DANNO_MS = 500; // dopo un colpo non ne arrivano altri per mezzo secondo
const ATTESA_RIGENERAZIONE_MS = 5000;
const PASSO_RIGENERAZIONE_MS = 1500;

type StatoSalute = {
  vita: number;
  aria: number; // secondi di fiato rimasti
  yMax: number; // quota più alta raggiunta da quando hai lasciato il suolo
  ultimoDanno: number;
  ultimaRigenerazione: number;
  ultimoAffogamento: number;
};
const nuovaSalute = (y: number): StatoSalute => ({
  vita: VITA_MAX,
  aria: ARIA_SEC,
  yMax: y,
  ultimoDanno: -1e9,
  ultimaRigenerazione: -1e9,
  ultimoAffogamento: -1e9,
});

type InputSalute = {
  y: number; // quota dei piedi
  aTerra: boolean;
  inAcqua: boolean; // il corpo è in acqua
  testaSottAcqua: boolean; // gli occhi sono sott'acqua
  ora: number; // millisecondi
  dt: number; // secondi dall'ultimo passo
};

// Toglie "punti" di vita, salvo che il giocatore sia appena stato colpito. Restituisce true se il colpo è andato a segno.
function danneggia(s: StatoSalute, punti: number, ora: number, ignoraPausa = false): boolean {
  if (punti <= 0 || s.vita <= 0) return false;
  if (!ignoraPausa && ora - s.ultimoDanno < PAUSA_DANNO_MS) return false;
  s.ultimoDanno = ora;
  s.vita = Math.max(0, s.vita - punti);
  return true;
}

// Un passo di gioco. Restituisce il motivo della morte se il giocatore muore in questo passo.
function aggiornaSalute(s: StatoSalute, i: InputSalute): string | null {
  if (s.vita <= 0) return null;
  let morte: string | null = null;
  const colpisci = (punti: number, motivo: string, ignoraPausa = false) => {
    if (danneggia(s, punti, i.ora, ignoraPausa) && s.vita <= 0) morte = motivo;
  };

  // Cadute: contano i blocchi percorsi in aria fino a toccare terra (l'acqua attutisce tutto)
  if (i.inAcqua || i.testaSottAcqua) s.yMax = i.y;
  else if (i.aTerra) {
    colpisci(Math.floor(s.yMax - i.y - CADUTA_SICURA), "Sei caduto da troppo in alto");
    s.yMax = i.y;
  } else s.yMax = Math.max(s.yMax, i.y);

  // Fiato: dopo 10 secondi sott'acqua si perdono 2 punti (1 cuore) al secondo
  if (i.testaSottAcqua) {
    s.aria = Math.max(0, s.aria - i.dt);
    if (s.aria <= 0 && i.ora - s.ultimoAffogamento >= 1000) {
      s.ultimoAffogamento = i.ora;
      colpisci(2, "Sei annegato");
    }
  } else s.aria = Math.min(ARIA_SEC, s.aria + i.dt * 4);

  if (i.y < -10) colpisci(VITA_MAX * 2, "Sei caduto nel vuoto", true);

  // Rigenerazione lenta se non vieni colpito per un po'
  if (
    s.vita > 0 &&
    s.vita < VITA_MAX &&
    i.ora - s.ultimoDanno > ATTESA_RIGENERAZIONE_MS &&
    i.ora - s.ultimaRigenerazione >= PASSO_RIGENERAZIONE_MS
  ) {
    s.vita += 1;
    s.ultimaRigenerazione = i.ora;
  }
  return morte;
}

// Numeri casuali ripetibili (stesso seme = stesso mondo e stesse texture)
function mulberry32(seme: number) {
  return () => {
    seme = (seme + 0x6d2b79f5) | 0;
    let t = Math.imul(seme ^ (seme >>> 15), 1 | seme);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type RGB = [number, number, number];

// Disegna tutte le texture pixel-art 16x16 su un unico canvas (nessun file immagine)
function disegnaAtlante(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 16 * NUM_TILE;
  canvas.height = 16;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(canvas.width, canvas.height);
  const r = mulberry32(1337);

  const px = (tile: number, x: number, y: number, c: RGB, a = 255) => {
    const i = (y * canvas.width + tile * 16 + x) * 4;
    img.data[i] = c[0];
    img.data[i + 1] = c[1];
    img.data[i + 2] = c[2];
    img.data[i + 3] = a;
  };
  const varia = (c: RGB, q: number): RGB => {
    const f = 1 + (r() - 0.5) * q;
    return [c[0] * f, c[1] * f, c[2] * f];
  };
  const perOgniPixel = (fn: (x: number, y: number) => void) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) fn(x, y);
  };
  const riempi = (tile: number, base: RGB, q: number) => perOgniPixel((x, y) => px(tile, x, y, varia(base, q)));

  const VERDE: RGB = [95, 159, 53];
  const MARRONE: RGB = [134, 96, 67];
  const GRIGIO: RGB = [128, 128, 128];

  riempi(T.ERBA_SOPRA, VERDE, 0.3);
  riempi(T.TERRA, MARRONE, 0.35);

  // Lato dell'erba: terra con il bordo verde irregolare in alto
  riempi(T.ERBA_LATO, MARRONE, 0.35);
  for (let x = 0; x < 16; x++) {
    const h = 3 + Math.floor(r() * 3);
    for (let y = 0; y < h; y++) px(T.ERBA_LATO, x, y, varia(VERDE, 0.3));
  }

  riempi(T.PIETRA, GRIGIO, 0.22);

  perOgniPixel((x, y) => {
    const banda = Math.floor(y / 4);
    const bordo = y % 4 === 0 || (x + banda * 3) % 6 === 0;
    px(T.PIETRISCO, x, y, bordo ? varia([70, 70, 70], 0.2) : varia([120, 120, 120], 0.35));
  });

  // Corteccia: striature verticali
  for (let x = 0; x < 16; x++) {
    const k = 0.8 + r() * 0.35;
    for (let y = 0; y < 16; y++) px(T.TRONCO_LATO, x, y, varia([102 * k, 81 * k, 51 * k], 0.12));
  }

  // Sezione del tronco: anelli concentrici
  perOgniPixel((x, y) => {
    const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
    const c: RGB = d > 6.5 ? [102, 81, 51] : Math.floor(d) % 2 === 0 ? [176, 142, 90] : [150, 118, 72];
    px(T.TRONCO_SOPRA, x, y, varia(c, 0.1));
  });

  perOgniPixel((x, y) => {
    const riga = Math.floor(y / 4);
    const giunto = y % 4 === 3 || (x + riga * 5) % 16 === 0;
    px(T.ASSI, x, y, giunto ? varia([110, 86, 50], 0.1) : varia([162, 130, 78], 0.15));
  });

  // Foglie con dei "buchi" trasparenti
  perOgniPixel((x, y) => {
    if (r() < 0.18) px(T.FOGLIE, x, y, [0, 0, 0], 0);
    else px(T.FOGLIE, x, y, varia([58, 125, 38], 0.45));
  });

  // Vetro: solo cornice e riflessi, il resto è trasparente
  perOgniPixel((x, y) => {
    const bordo = x === 0 || y === 0 || x === 15 || y === 15;
    const riflesso = (x + y === 9 && x > 2 && x < 7) || (x + y === 12 && x > 4 && x < 8);
    if (bordo) px(T.VETRO, x, y, [210, 235, 245]);
    else if (riflesso) px(T.VETRO, x, y, [240, 250, 255]);
    else px(T.VETRO, x, y, [0, 0, 0], 0);
  });

  perOgniPixel((x, y) => {
    const riga = Math.floor(y / 4);
    const malta = y % 4 === 3 || (x + (riga % 2) * 4) % 8 === 7;
    px(T.MATTONI, x, y, malta ? varia([170, 160, 150], 0.1) : varia([150, 68, 52], 0.2));
  });

  riempi(T.SABBIA, [219, 207, 163], 0.12);

  const minerale = (tile: number, c1: RGB, c2: RGB) => {
    riempi(tile, GRIGIO, 0.22);
    for (let k = 0; k < 6; k++) {
      const cx = 1 + Math.floor(r() * 13);
      const cy = 1 + Math.floor(r() * 13);
      px(tile, cx, cy, c1);
      px(tile, cx + 1, cy, c2);
      px(tile, cx, cy + 1, c2);
      if (r() < 0.6) px(tile, cx + 1, cy + 1, c1);
    }
  };
  minerale(T.CARBONE, [35, 35, 35], [60, 60, 60]);
  minerale(T.DIAMANTE, [100, 230, 225], [40, 160, 170]);

  perOgniPixel((x, y) => {
    const v = r();
    px(T.BEDROCK, x, y, v < 0.3 ? [40, 40, 40] : v < 0.7 ? [85, 85, 85] : [130, 130, 130]);
  });

  // Acqua: blu con qualche increspatura più chiara
  perOgniPixel((x, y) => {
    const onda = y % 4 === 1 && (x + Math.floor(y / 4) * 5) % 8 < 3;
    px(T.ACQUA, x, y, onda ? varia([90, 140, 235], 0.08) : varia([47, 95, 210], 0.12));
  });

  riempi(T.NEVE, [240, 246, 252], 0.06);

  const trasparente = (tile: number) => perOgniPixel((x, y) => px(tile, x, y, [0, 0, 0], 0));
  const ASSI_COL: RGB = [162, 130, 78];

  // Torcia: bastoncino di legno (colonne 7-8) con la fiamma in cima (righe 6-8)
  trasparente(T.TORCIA);
  for (let y = 9; y < 16; y++) for (const x of [7, 8]) px(T.TORCIA, x, y, varia([110, 80, 45], 0.15));
  for (const x of [7, 8]) {
    px(T.TORCIA, x, 6, [255, 250, 200]);
    px(T.TORCIA, x, 7, [255, 215, 90]);
    px(T.TORCIA, x, 8, [255, 160, 40]);
  }

  // Porta di legno: assi verticali con cornice; in alto due finestrelle trasparenti
  const porta = (tile: number, finestre: boolean) =>
    perOgniPixel((x, y) => {
      if (finestre && y >= 3 && y <= 9 && ((x >= 3 && x <= 6) || (x >= 9 && x <= 12))) {
        px(tile, x, y, [0, 0, 0], 0);
        return;
      }
      const cornice = x <= 1 || x >= 14 || (finestre ? y <= 1 : y >= 14);
      const giunto = x % 4 === 0;
      px(tile, x, y, cornice ? varia([120, 88, 50], 0.1) : giunto ? varia([135, 100, 58], 0.1) : varia(ASSI_COL, 0.12));
    });
  porta(T.PORTA_SOTTO, false);
  porta(T.PORTA_SOPRA, true);
  // Maniglia
  px(T.PORTA_SOTTO, 12, 1, [50, 50, 50]);
  px(T.PORTA_SOTTO, 12, 2, [50, 50, 50]);

  // Banco da lavoro: griglia sul piano, attrezzi sul lato
  perOgniPixel((x, y) => {
    const bordo = x === 0 || y === 0 || x === 15 || y === 15;
    const griglia = (x === 5 || x === 10 || y === 5 || y === 10) && !bordo;
    px(T.TAVOLO_SOPRA, x, y, bordo ? varia([95, 65, 35], 0.1) : griglia ? varia([120, 85, 45], 0.1) : varia([175, 135, 80], 0.12));
  });
  perOgniPixel((x, y) => {
    let c: RGB = y <= 2 ? [110, 75, 40] : varia(ASSI_COL, 0.12);
    if (y > 4 && y < 12 && (x === 4 || x === 11)) c = [70, 70, 70]; // manici degli attrezzi
    if (y === 5 && x >= 2 && x <= 6) c = [140, 140, 150]; // lama della sega
    if (y === 5 && x >= 10 && x <= 13) c = [140, 140, 150]; // testa del martello
    px(T.TAVOLO_LATO, x, y, c);
  });

  // Libreria: due ripiani di libri colorati
  const coloriLibri: RGB[] = [[150, 40, 40], [40, 70, 140], [50, 120, 50], [170, 140, 50], [110, 60, 120]];
  for (let x = 0; x < 16; x++) {
    const libroA = coloriLibri[Math.floor(r() * coloriLibri.length)];
    const libroB = coloriLibri[Math.floor(r() * coloriLibri.length)];
    for (let y = 0; y < 16; y++) {
      const legno = y <= 1 || y === 7 || y === 8 || y >= 14;
      const c = legno ? varia(ASSI_COL, 0.1) : x % 3 === 2 ? [60, 40, 25] as RGB : varia(y < 7 ? libroA : libroB, 0.1);
      px(T.LIBRERIA, x, y, c);
    }
  }

  perOgniPixel((x, y) => {
    const v = r();
    px(T.PIETRA_LUMINOSA, x, y, v < 0.25 ? [255, 235, 170] : v < 0.7 ? varia([230, 185, 95], 0.15) : [170, 120, 60]);
  });

  perOgniPixel((x, y) => {
    const malta = y === 7 || y === 15 || (y < 7 ? x === 15 : x === 7);
    px(T.MATTONI_PIETRA, x, y, malta ? varia([80, 80, 80], 0.1) : varia([125, 125, 125], 0.15));
  });

  perOgniPixel((x, y) => {
    px(T.OSSIDIANA, x, y, r() < 0.12 ? varia([80, 50, 120], 0.2) : varia([22, 14, 36], 0.4));
  });

  perOgniPixel((x, y) => {
    const luce = x + y < 4 ? 1.15 : x + y > 26 ? 0.8 : 1;
    const c = varia([245, 205, 60], 0.08);
    px(T.ORO, x, y, [c[0] * luce, c[1] * luce, c[2] * luce]);
  });

  riempi(T.LANA_BIANCA, [235, 235, 235], 0.1);
  riempi(T.LANA_ROSSA, [170, 40, 40], 0.12);
  riempi(T.LANA_BLU, [50, 60, 165], 0.12);
  riempi(T.LANA_GIALLA, [240, 200, 50], 0.1);
  riempi(T.LANA_VERDE, [90, 140, 40], 0.12);

  // Fiori: stelo verde e petali
  const fiore = (tile: number, petali: RGB, centro: RGB, grande: boolean) => {
    trasparente(tile);
    for (let y = 8; y < 16; y++) px(tile, 7, y, varia([60, 130, 40], 0.15));
    px(tile, 6, 12, [60, 130, 40]);
    px(tile, 8, 11, [60, 130, 40]);
    const raggio = grande ? 2 : 1.5;
    for (let y = 2; y <= 8; y++)
      for (let x = 4; x <= 10; x++) if (Math.hypot(x - 7, y - 5) <= raggio + 0.5) px(tile, x, y, varia(petali, 0.12));
    px(tile, 7, 5, centro);
  };
  fiore(T.FIORE_ROSSO, [200, 30, 30], [40, 30, 20], true);
  fiore(T.FIORE_GIALLO, [245, 215, 40], [220, 160, 20], false);

  // Erba alta: fili d'erba di altezza casuale
  trasparente(T.ERBA_ALTA);
  for (let x = 1; x < 15; x++) {
    if (r() < 0.35) continue;
    const altezza = 5 + Math.floor(r() * 10);
    for (let y = 16 - altezza; y < 16; y++) px(T.ERBA_ALTA, x, y, varia([80, 150, 45], 0.3));
  }

  perOgniPixel((x, y) => {
    const banda = Math.floor(y / 4);
    const bordo = y % 4 === 0 || (x + banda * 3) % 6 === 0;
    const c = bordo ? varia([85, 85, 85], 0.15) : varia([135, 135, 135], 0.25);
    px(T.FORNACE_LATO, x, y, c);
    // Fronte: stesso pietrisco con l'apertura scura e un po' di brace
    const apertura = x >= 4 && x <= 11 && y >= 8 && y <= 13;
    px(T.FORNACE_FRONTE, x, y, apertura ? (y === 13 ? varia([200, 90, 30], 0.2) : [30, 30, 30]) : y === 4 && x > 2 && x < 13 ? [70, 70, 70] : c);
  });
  riempi(T.FORNACE_SOPRA, [145, 145, 145], 0.1);

  // Lanterna di zucca
  const ARANCIO: RGB = [220, 125, 25];
  perOgniPixel((x, y) => {
    const solco = x % 4 === 0;
    const c = varia(solco ? [185, 100, 20] : ARANCIO, 0.1);
    px(T.ZUCCA_LATO, x, y, c);
    const occhio = y >= 4 && y <= 6 && ((x >= 3 && x <= 5 && x - 3 <= y - 4 + 1) || (x >= 10 && x <= 12 && 12 - x <= y - 4 + 1));
    const bocca = (y === 10 && x >= 3 && x <= 12) || (y === 11 && x >= 4 && x <= 11 && x % 3 !== 0);
    px(T.ZUCCA_FACCIA, x, y, occhio || bocca ? varia([255, 225, 90], 0.08) : c);
    const gambo = x >= 7 && x <= 8 && y >= 6 && y <= 9;
    px(T.ZUCCA_SOPRA, x, y, gambo ? [90, 70, 30] : varia(Math.hypot(x - 7.5, y - 7.5) > 6 ? [185, 100, 20] : ARANCIO, 0.1));
  });

  // ---- Oggetti (sfondo trasparente) ----
  const MANICO: RGB = [125, 88, 48];
  const MANICO_OMBRA: RGB = [78, 54, 28];

  // Bastone: diagonale dal basso a sinistra all'alto a destra
  trasparente(T.BASTONE);
  for (let i = 0; i < 10; i++) {
    px(T.BASTONE, 3 + i, 12 - i, varia(MANICO, 0.08));
    px(T.BASTONE, 4 + i, 12 - i, MANICO_OMBRA);
  }

  // Piccone: manico in diagonale e testa ad arco nell'angolo in alto a destra, come in Minecraft.
  // H = bordo della testa, h = testa, S = manico
  const FORMA_PICCONE = [
    "................",
    "...HHHHHH.......",
    "..HhhhhhhHH.....",
    "...HHHHHhhhH....",
    "........HHhhH...",
    "........SHHhhH..",
    ".......S..HHhH..",
    "......S....HhhH.",
    ".....S.....HHhH.",
    "....S.......HhH.",
    "...S........HhH.",
    "..S..........HH.",
    ".S..............",
    "................",
    "................",
    "................",
  ];
  // Pala: manico in diagonale e paletta in alto a destra
  const FORMA_PALA = [
    "................",
    "...........HHH..",
    "..........HhhhH.",
    "..........HhhhH.",
    ".........HhhhH..",
    "..........HHH...",
    ".........S......",
    "........S.......",
    ".......S........",
    "......S.........",
    ".....S..........",
    "....S...........",
    "...S............",
    "..S.............",
    "................",
    "................",
  ];
  // Ascia: manico in diagonale e lama larga in alto
  const FORMA_ASCIA = [
    "................",
    "......HHH.......",
    ".....HhhhHH.....",
    ".....HhhhhhH....",
    "......HhhhhH....",
    ".......HHhhS....",
    ".........HS.....",
    "........S.......",
    ".......S........",
    "......S.........",
    ".....S..........",
    "....S...........",
    "...S............",
    "..S.............",
    "................",
    "................",
  ];
  // Spada: lama lunga in diagonale, elsa (E) e impugnatura (S) in basso a sinistra
  const FORMA_SPADA = [
    "................",
    ".............HH.",
    "............HhH.",
    "...........HhH..",
    "..........HhH...",
    ".........HhH....",
    "........HhH.....",
    ".......HhH......",
    "......HhH.......",
    "..E..HhH........",
    "...EHhH.........",
    "....EH..........",
    "...SEE..........",
    "..S...E.........",
    ".S..............",
    "................",
  ];
  const ELSA: RGB = [70, 50, 30];
  const attrezzo = (tile: number, forma: string[], testa: RGB, bordo: RGB) => {
    trasparente(tile);
    forma.forEach((riga, y) => {
      [...riga].forEach((c, x) => {
        if (c === "h") px(tile, x, y, varia(testa, 0.1));
        else if (c === "H") px(tile, x, y, bordo);
        else if (c === "E") px(tile, x, y, ELSA);
        else if (c === "S") {
          px(tile, x, y, varia(MANICO, 0.08));
          if (forma[y][x + 1] === ".") px(tile, x + 1, y, MANICO_OMBRA); // spessore del manico
        }
      });
    });
  };
  // Colori dei 4 materiali: [testa, bordo]
  const MATERIALI: [RGB, RGB][] = [
    [[165, 128, 78], [92, 66, 36]], // legno
    [[140, 140, 140], [72, 72, 72]], // pietra
    [[225, 225, 225], [120, 120, 120]], // ferro
    [[95, 232, 225], [26, 128, 128]], // diamante
  ];
  const TESSERE_ATTREZZI: [string[], number[]][] = [
    [FORMA_PICCONE, [T.PICCONE_LEGNO, T.PICCONE_PIETRA, T.PICCONE_FERRO, T.PICCONE_DIAMANTE]],
    [FORMA_PALA, [T.PALA_LEGNO, T.PALA_PIETRA, T.PALA_FERRO, T.PALA_DIAMANTE]],
    [FORMA_ASCIA, [T.ASCIA_LEGNO, T.ASCIA_PIETRA, T.ASCIA_FERRO, T.ASCIA_DIAMANTE]],
    [FORMA_SPADA, [T.SPADA_LEGNO, T.SPADA_PIETRA, T.SPADA_FERRO, T.SPADA_DIAMANTE]],
  ];
  for (const [forma, tessere] of TESSERE_ATTREZZI) tessere.forEach((t, i) => attrezzo(t, forma, MATERIALI[i][0], MATERIALI[i][1]));

  // Lingotto di ferro: un parallelepipedo chiaro con riflesso
  trasparente(T.LINGOTTO_FERRO);
  perOgniPixel((x, y) => {
    const dentro = y >= 5 && y <= 11 && x >= 2 + (11 - y) * 0.4 && x <= 13 - (y - 5) * 0.4;
    if (!dentro) return;
    const bordo = y === 5 || y === 11;
    px(T.LINGOTTO_FERRO, x, y, bordo ? [120, 120, 120] : y < 8 ? [240, 240, 240] : varia([200, 200, 200], 0.06));
  });

  // Filo: un gomitolo di fili chiari
  trasparente(T.FILO);
  for (let i = 0; i < 60; i++) {
    const a = i * 0.7;
    const rr = 2 + (i % 5);
    const x = Math.round(7.5 + Math.cos(a) * rr * 0.9);
    const y = Math.round(7.5 + Math.sin(a * 1.3) * rr * 0.8);
    if (x >= 0 && x < 16 && y >= 0 && y < 16) px(T.FILO, x, y, varia([230, 230, 225], 0.06));
  }

  // Minerale di ferro: pietra con macchie color ruggine
  minerale(T.FERRO_MINERALE, [216, 175, 147], [175, 130, 100]);

  // Ghiaia: sassi di grigi diversi
  perOgniPixel((x, y) => {
    const v = r();
    px(T.GHIAIA, x, y, v < 0.3 ? varia([95, 90, 88], 0.2) : v < 0.65 ? varia([135, 128, 124], 0.2) : varia([165, 160, 155], 0.15));
  });

  // Letto: coperta rossa con cuscino bianco (sopra), lato di legno e stoffa
  perOgniPixel((x, y) => {
    const cuscino = y <= 5 && x >= 2 && x <= 13;
    const bordo = x === 0 || x === 15;
    px(T.LETTO_SOPRA, x, y, cuscino ? varia([235, 235, 235], 0.05) : bordo ? [130, 25, 25] : varia([180, 35, 35], 0.1));
    // il letto è alto 9/16: si vedono solo le righe da 7 in giù
    if (y < 7) px(T.LETTO_LATO, x, y, [0, 0, 0], 0);
    else px(T.LETTO_LATO, x, y, y < 11 ? varia([170, 30, 30], 0.1) : varia(ASSI_COL, 0.12));
  });

  // Carbone: un pezzo scuro e irregolare
  trasparente(T.CARBONE_PEZZO);
  perOgniPixel((x, y) => {
    const d = Math.hypot((x - 7.5) * 1.1, y - 8);
    if (d > 5.4) return;
    px(T.CARBONE_PEZZO, x, y, d > 4.6 ? [15, 15, 15] : r() < 0.25 ? [72, 72, 78] : varia([38, 38, 42], 0.3));
  });

  // Diamante: gemma a rombo con un riflesso chiaro
  trasparente(T.DIAMANTE_GEMMA);
  perOgniPixel((x, y) => {
    const d = Math.abs(x - 7.5) + Math.abs(y - 7.5) * 1.15;
    if (d > 6.2) return;
    const riflesso = x < 8 && y < 7 && d < 4;
    px(T.DIAMANTE_GEMMA, x, y, d > 5.2 ? [20, 110, 115] : riflesso ? [210, 255, 252] : varia([80, 225, 220], 0.1));
  });

  // Carne marcia: un pezzo di carne bruno-rossastro con chiazze verdastre
  trasparente(T.CARNE_MARCIA);
  perOgniPixel((x, y) => {
    const d = Math.hypot((x - 7.5) * 0.85, (y - 8) * 1.15 + (x - 7.5) * 0.35);
    if (d > 6) return;
    const bordo = d > 5;
    const chiazza = r() < 0.18;
    px(T.CARNE_MARCIA, x, y, bordo ? [70, 30, 22] : chiazza ? varia([110, 120, 55], 0.15) : varia([150, 70, 52], 0.2));
  });

  ctx.putImageData(img, 0, 0);
  return canvas;
}

// =====================================================================
// 3. IL MONDO (dati dei blocchi + generazione del terreno)
// =====================================================================

// Hash intero veloce: stesso input = stesso numero tra 0 e 1 (rende il mondo ripetibile)
function hashInt(x: number, y: number, z: number, s: number) {
  let h =
    Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177) ^ Math.imul(s | 0, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Rumore "value noise" per colline morbide
function rumore(x: number, z: number, seme: number) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = THREE.MathUtils.lerp(hashInt(x0, 0, z0, seme), hashInt(x0 + 1, 0, z0, seme), sx);
  const b = THREE.MathUtils.lerp(hashInt(x0, 0, z0 + 1, seme), hashInt(x0 + 1, 0, z0 + 1, seme), sx);
  return THREE.MathUtils.lerp(a, b, sz);
}
function fbm(x: number, z: number, seme: number) {
  let totale = 0;
  let ampiezza = 1;
  let frequenza = 1;
  let norma = 0;
  for (let i = 0; i < 4; i++) {
    totale += rumore(x * frequenza, z * frequenza, seme + i * 17) * ampiezza;
    norma += ampiezza;
    ampiezza *= 0.5;
    frequenza *= 2;
  }
  return totale / norma;
}

// Rumore 3D (per le grotte)
function rumore3(x: number, y: number, z: number, s: number) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fy = y - y0;
  const fz = z - z0;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const L = THREE.MathUtils.lerp;
  const a = L(L(hashInt(x0, y0, z0, s), hashInt(x0 + 1, y0, z0, s), ux), L(hashInt(x0, y0 + 1, z0, s), hashInt(x0 + 1, y0 + 1, z0, s), ux), uy);
  const b = L(
    L(hashInt(x0, y0, z0 + 1, s), hashInt(x0 + 1, y0, z0 + 1, s), ux),
    L(hashInt(x0, y0 + 1, z0 + 1, s), hashInt(x0 + 1, y0 + 1, z0 + 1, s), ux),
    uy
  );
  return L(a, b, uz);
}

// ---------- GROTTE ----------
// Come Minecraft, il rumore 3D si calcola su una griglia ogni 4 blocchi e poi si
// interpola: è molto più veloce che calcolarlo per ogni blocco.
const PASSO_GROTTE = 4;
const NG_XZ = CHUNK / PASSO_GROTTE + 1;
const NG_Y = ALTEZZA / PASSO_GROTTE + 1;
const QUOTA_MIN_GROTTE = 5; // sotto restano bedrock e roccia
const QUOTA_MAX_CAVERNE = 45; // le grandi caverne stanno in profondità
const RAGGIO_GALLERIE = 0.085;
const SOGLIA_CAVERNE = 0.72;

type GriglieGrotte = { a: Float32Array; b: Float32Array; c: Float32Array };

function griglieGrotte(seme: number, x0: number, z0: number): GriglieGrotte {
  const n = NG_XZ * NG_XZ * NG_Y;
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  const c = new Float32Array(n);
  for (let gy = 0; gy < NG_Y; gy++) {
    for (let gz = 0; gz < NG_XZ; gz++) {
      for (let gx = 0; gx < NG_XZ; gx++) {
        const X = x0 + gx * PASSO_GROTTE;
        const Y = gy * PASSO_GROTTE;
        const Z = z0 + gz * PASSO_GROTTE;
        const i = gx + NG_XZ * (gz + NG_XZ * gy);
        // Gallerie: dove due rumori valgono entrambi ~0.5 si forma un tubo che serpeggia
        a[i] = rumore3(X / 32, Y / 18, Z / 32, seme + 400);
        b[i] = rumore3(X / 32, Y / 18, Z / 32, seme + 500);
        // Caverne: grandi stanze dove questo rumore è alto
        c[i] = Y <= QUOTA_MAX_CAVERNE + PASSO_GROTTE ? rumore3(X / 36, Y / 20, Z / 36, seme + 600) : 0;
      }
    }
  }
  return { a, b, c };
}

// Interpolazione trilineare della griglia per il blocco (lx, y, lz)
function campiona(g: Float32Array, lx: number, y: number, lz: number) {
  const gx = lx >> 2;
  const gy = y >> 2;
  const gz = lz >> 2;
  const fx = (lx & 3) / PASSO_GROTTE;
  const fy = (y & 3) / PASSO_GROTTE;
  const fz = (lz & 3) / PASSO_GROTTE;
  const sz = NG_XZ;
  const sy = NG_XZ * NG_XZ;
  const i = gx + sz * gz + sy * gy;
  const L = THREE.MathUtils.lerp;
  const v0 = L(L(g[i], g[i + 1], fx), L(g[i + sz], g[i + sz + 1], fx), fz);
  const v1 = L(L(g[i + sy], g[i + sy + 1], fx), L(g[i + sy + sz], g[i + sy + sz + 1], fx), fz);
  return L(v0, v1, fy);
}

function eGrotta(g: GriglieGrotte, lx: number, y: number, lz: number, vicinoSuperficie: boolean) {
  const a = campiona(g.a, lx, y, lz) - 0.5;
  const b = campiona(g.b, lx, y, lz) - 0.5;
  // Vicino alla superficie le gallerie si stringono: poche entrate, come in Minecraft
  const r = vicinoSuperficie ? RAGGIO_GALLERIE * 0.8 : RAGGIO_GALLERIE;
  if (a * a + b * b < r * r) return true;
  return y <= QUOTA_MAX_CAVERNE && campiona(g.c, lx, y, lz) > SOGLIA_CAVERNE;
}

// Altezza del terreno in ogni punto: continenti e oceani, colline e montagne
function altezzaTerreno(seme: number, x: number, z: number) {
  const continente = fbm(x / 400, z / 400, seme) - 0.5;
  const colline = fbm(x / 60, z / 60, seme + 101) - 0.5;
  const montagne = Math.max(0, fbm(x / 160, z / 160, seme + 202) - 0.55) * 160;
  const h = Math.floor(64 + continente * 70 + colline * 18 + montagne);
  return Math.max(2, Math.min(ALTEZZA - 12, h));
}

type DatiChunk = {
  cx: number;
  cz: number;
  dati: Uint8Array;
  maxY: number;
  modificato: boolean;
  luci: Set<number>; // indici locali dei blocchi che emettono luce
};

const indiceLocale = (lx: number, y: number, lz: number) => lx + CHUNK * (lz + CHUNK * y);
const chiaveChunk = (cx: number, cz: number) => (cx + 2097152) * 4194304 + (cz + 2097152);
const fuoriDalMondo = (x: number, z: number) => x >= LIMITE_MONDO || x < -LIMITE_MONDO || z >= LIMITE_MONDO || z < -LIMITE_MONDO;

const CELLA_ALBERI = 6; // al massimo un albero ogni 6x6 blocchi

// Genera un singolo chunk. Dipende solo dalle coordinate: i chunk lontani si possono
// cancellare dalla memoria e rigenerare identici quando torni.
function generaChunk(seme: number, cx: number, cz: number): DatiChunk {
  const dati = new Uint8Array(CHUNK * CHUNK * ALTEZZA);
  const x0 = cx * CHUNK;
  const z0 = cz * CHUNK;
  let maxY = LIVELLO_MARE;
  if (fuoriDalMondo(x0, z0)) return { cx, cz, dati, maxY: 0, modificato: false, luci: new Set() };

  const grotte = griglieGrotte(seme, x0, z0);

  // Terreno: bedrock, pietra con minerali, terra, erba/sabbia/neve in superficie, acqua
  for (let lz = 0; lz < CHUNK; lz++) {
    for (let lx = 0; lx < CHUNK; lx++) {
      const x = x0 + lx;
      const z = z0 + lz;
      const h = altezzaTerreno(seme, x, z);
      maxY = Math.max(maxY, h);
      const spiaggia = h <= LIVELLO_MARE + 1;
      const roccia = h >= QUOTA_ROCCIA;
      const neve = h >= QUOTA_NEVE;
      // Sotto il mare lascia un fondale spesso, così l'acqua non finisce nelle grotte
      const cimaGrotte = spiaggia ? h - 6 : h;

      for (let y = 0; y <= h; y++) {
        if (y >= QUOTA_MIN_GROTTE && y <= cimaGrotte && eGrotta(grotte, lx, y, lz, y > h - 5)) continue; // resta aria
        let tipo: number;
        if (y === 0 || (y <= 3 && hashInt(x, y, z, seme + 5) < 0.6 - y * 0.15)) tipo = BEDROCK;
        else if (y < h - 3) {
          const p = hashInt(x, y, z, seme + 1);
          tipo =
            p < 0.01
              ? CARBONE
              : y < 16 && p < 0.0135
                ? DIAMANTE
                : y < 56 && p < 0.019
                  ? FERRO_MINERALE
                  : p > 0.993
                    ? GHIAIA
                    : PIETRA;
        } else if (y < h) tipo = spiaggia ? SABBIA : roccia ? PIETRA : TERRA;
        else if (spiaggia) tipo = h < LIVELLO_MARE - 3 && hashInt(x, 0, z, seme + 9) < 0.35 ? GHIAIA : SABBIA; // fondali di ghiaia
        else tipo = neve ? NEVE : roccia ? PIETRA : ERBA;
        dati[indiceLocale(lx, y, lz)] = tipo;
      }
      for (let y = h + 1; y <= LIVELLO_MARE; y++) dati[indiceLocale(lx, y, lz)] = ACQUA;

      // Erba alta e fiori sui prati
      if (h + 1 < ALTEZZA && dati[indiceLocale(lx, h, lz)] === ERBA) {
        const p = hashInt(x, 7, z, seme + 700);
        const pianta = p < 0.09 ? ERBA_ALTA : p < 0.097 ? FIORE_ROSSO : p < 0.104 ? FIORE_GIALLO : ARIA;
        if (pianta) dati[indiceLocale(lx, h + 1, lz)] = pianta;
      }
    }
  }

  // Alberi: posizioni calcolate dalle celle intorno, così le chiome che attraversano
  // il bordo tra due chunk vengono disegnate uguali in entrambi
  const gx0 = Math.floor((x0 - 8) / CELLA_ALBERI);
  const gx1 = Math.floor((x0 + CHUNK + 8) / CELLA_ALBERI);
  const gz0 = Math.floor((z0 - 8) / CELLA_ALBERI);
  const gz1 = Math.floor((z0 + CHUNK + 8) / CELLA_ALBERI);
  const metti = (x: number, y: number, z: number, tipo: number, soloSuAria: boolean) => {
    const lx = x - x0;
    const lz = z - z0;
    if (lx < 0 || lx >= CHUNK || lz < 0 || lz >= CHUNK || y < 0 || y >= ALTEZZA) return;
    const i = indiceLocale(lx, y, lz);
    if (!soloSuAria || dati[i] === ARIA) dati[i] = tipo;
  };

  for (let gz = gz0; gz <= gz1; gz++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      // Foreste fitte in alcune zone, pianure quasi spoglie in altre
      const foresta = fbm(gx / 12, gz / 12, seme + 300);
      const densita = 0.1 + Math.min(0.75, Math.max(0, (foresta - 0.45) * 3));
      if (hashInt(gx, 0, gz, seme + 100) > densita) continue;

      const tx = gx * CELLA_ALBERI + 1 + Math.floor(hashInt(gx, 1, gz, seme + 100) * 4);
      const tz = gz * CELLA_ALBERI + 1 + Math.floor(hashInt(gx, 2, gz, seme + 100) * 4);
      const h = altezzaTerreno(seme, tx, tz);
      if (h <= LIVELLO_MARE + 1 || h >= QUOTA_ROCCIA - 2) continue; // solo sull'erba

      const cima = h + 4 + Math.floor(hashInt(gx, 3, gz, seme + 100) * 3);
      for (let y = cima - 2; y <= cima + 1; y++) {
        const raggio = y <= cima - 1 ? 2 : 1;
        for (let dx = -raggio; dx <= raggio; dx++) {
          for (let dz = -raggio; dz <= raggio; dz++) {
            const angolo = Math.abs(dx) === raggio && Math.abs(dz) === raggio;
            if (angolo && (y === cima + 1 || hashInt(tx + dx, y, tz + dz, seme + 200) < 0.5)) continue;
            metti(tx + dx, y, tz + dz, FOGLIE, true);
          }
        }
      }
      for (let y = h + 1; y <= cima; y++) metti(tx, y, tz, TRONCO, false);
      metti(tx, h, tz, TERRA, false);
      maxY = Math.max(maxY, Math.min(ALTEZZA - 1, cima + 1));
    }
  }

  return { cx, cz, dati, maxY, modificato: false, luci: new Set() };
}

class Mondo {
  chunks = new Map<number, DatiChunk>();
  private ultimaChiave = -1;
  private ultimo: DatiChunk | null = null;

  constructor(public seme: number) {}

  // Restituisce il chunk, generandolo la prima volta che serve
  chunk(cx: number, cz: number) {
    const k = chiaveChunk(cx, cz);
    if (k === this.ultimaChiave && this.ultimo) return this.ultimo;
    let c = this.chunks.get(k);
    if (!c) {
      c = generaChunk(this.seme, cx, cz);
      this.chunks.set(k, c);
    }
    this.ultimaChiave = k;
    this.ultimo = c;
    return c;
  }

  dentro(x: number, y: number, z: number) {
    return y >= 0 && y < ALTEZZA && !fuoriDalMondo(x, z);
  }
  get(x: number, y: number, z: number) {
    if (!this.dentro(x, y, z)) return ARIA;
    return this.chunk(x >> 4, z >> 4).dati[indiceLocale(x & 15, y, z & 15)];
  }
  set(x: number, y: number, z: number, tipo: number) {
    if (!this.dentro(x, y, z)) return;
    const c = this.chunk(x >> 4, z >> 4);
    const i = indiceLocale(x & 15, y, z & 15);
    if (EMISSIONE[c.dati[i]]) c.luci.delete(i);
    if (EMISSIONE[tipo]) c.luci.add(i);
    c.dati[i] = tipo;
    c.modificato = true; // i chunk modificati restano in memoria
    if (tipo !== ARIA && y > c.maxY) c.maxY = y;
  }
  superficie(x: number, z: number) {
    for (let y = ALTEZZA - 1; y >= 0; y--) if (this.get(x, y, z) !== ARIA) return y;
    return -1;
  }
  // Libera la memoria dei chunk lontani che non hai modificato
  scarica(pcx: number, pcz: number, raggio: number) {
    for (const [k, c] of this.chunks) {
      const dx = c.cx - pcx;
      const dz = c.cz - pcz;
      if (!c.modificato && dx * dx + dz * dz > raggio * raggio) this.chunks.delete(k);
    }
    this.ultimaChiave = -1;
    this.ultimo = null;
  }
}

// Cerca il posto più vicino a (0, 0) adatto a "luogo", girando in cerchi sempre più larghi
function trovaSpawn(m: Mondo, luogo: Luogo = "prato"): [number, number, number] {
  const adatto = (h: number) =>
    luogo === "spiaggia"
      ? h >= LIVELLO_MARE && h <= LIVELLO_MARE + 1 // fascia di sabbia vicino al mare
      : luogo === "montagna"
        ? h >= QUOTA_ROCCIA + 4
        : h > LIVELLO_MARE + 3 && h < QUOTA_ROCCIA - 4;

  const cerca = (raggioMax: number, passo: number, test: (h: number) => boolean) => {
    for (let r = 0; r < raggioMax; r += passo) {
      const passi = Math.max(1, Math.floor((2 * Math.PI * r) / passo));
      for (let i = 0; i < passi; i++) {
        const a = (i / passi) * Math.PI * 2;
        const x = Math.round(Math.cos(a) * r);
        const z = Math.round(Math.sin(a) * r);
        const h = altezzaTerreno(m.seme, x, z);
        if (!test(h)) continue;
        // Parte dal terreno (non dalla cima della colonna, che potrebbe essere una chioma d'albero):
        // sotto deve esserci un blocco pieno, nei due blocchi sopra si deve poter stare (aria, erba alta...)
        const y = h + 1;
        if (OPACO[m.get(x, h, z)] && PASSABILE[m.get(x, y, z)] && PASSABILE[m.get(x, y + 1, z)]) {
          return [x + 0.5, y, z + 0.5] as [number, number, number];
        }
      }
    }
    return null;
  };

  // Se nel raggio di ricerca non c'è il luogo scelto (isole, pianure...) ripiega su un prato
  return (
    cerca(luogo === "prato" ? 5000 : 1500, luogo === "prato" ? 8 : 4, adatto) ??
    cerca(5000, 8, (h) => h > LIVELLO_MARE + 1 && h < QUOTA_ROCCIA) ?? [0.5, ALTEZZA - 2, 0.5]
  );
}

// Direzioni in cui l'acqua si espande quando scavi vicino al mare (lati + giù)
const DIREZIONI_FLUSSO = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0, -1, 0],
] as const;
const MAX_FLUSSO = 400;

// =====================================================================
// 4. COSTRUZIONE DELLA GEOMETRIA (solo le facce visibili + ombre ai bordi)
// =====================================================================

// Per ogni faccia: direzione, luminosità e 4 vertici [x, y, z, u, v]
const FACCE = [
  { dir: [-1, 0, 0], luce: 0.8, vertici: [[0, 1, 0, 0, 1], [0, 0, 0, 0, 0], [0, 1, 1, 1, 1], [0, 0, 1, 1, 0]] },
  { dir: [1, 0, 0], luce: 0.8, vertici: [[1, 1, 1, 0, 1], [1, 0, 1, 0, 0], [1, 1, 0, 1, 1], [1, 0, 0, 1, 0]] },
  { dir: [0, -1, 0], luce: 0.5, vertici: [[1, 0, 1, 1, 0], [0, 0, 1, 0, 0], [1, 0, 0, 1, 1], [0, 0, 0, 0, 1]] },
  { dir: [0, 1, 0], luce: 1.0, vertici: [[0, 1, 1, 1, 1], [1, 1, 1, 0, 1], [0, 1, 0, 1, 0], [1, 1, 0, 0, 0]] },
  { dir: [0, 0, -1], luce: 0.65, vertici: [[1, 0, 0, 0, 0], [0, 0, 0, 1, 0], [1, 1, 0, 0, 1], [0, 1, 0, 1, 1]] },
  { dir: [0, 0, 1], luce: 0.65, vertici: [[0, 0, 1, 0, 0], [1, 0, 1, 1, 0], [0, 1, 1, 0, 1], [1, 1, 1, 1, 1]] },
] as const;

const LIVELLI_AO = [0.45, 0.65, 0.82, 1]; // ambient occlusion: angoli più scuri
const MARGINE_UV = 0.001; // evita che i bordi delle texture vicine "sbavino"

type Lettore = (x: number, y: number, z: number) => number;

// Tabelle veloci: OPACO[tipo] = 1 se il blocco nasconde le facce dietro di sé
const OPACO = new Uint8Array(256);
const TRASPARENTE = new Uint8Array(256);
const EMISSIONE = new Uint8Array(256); // luce emessa da torce, pietra luminosa...
const PASSABILE = new Uint8Array(256); // ci si passa attraverso (aria, acqua, torce, fiori, porte aperte)
PASSABILE[ARIA] = 1;
PASSABILE[ACQUA] = 1;
for (const [id, def] of Object.entries(BLOCCHI)) {
  const i = Number(id);
  if (def.oggetto) continue; // bastoni e picconi non stanno mai nel mondo
  if (def.trasparente) TRASPARENTE[i] = 1;
  else OPACO[i] = 1;
  EMISSIONE[i] = def.luce ?? 0;
  if (def.passabile) PASSABILE[i] = 1;
}

// Ambient occlusion di un vertice: conta i blocchi opachi intorno all'angolo (0 = più scuro)
function occlusione(get: Lettore, x: number, y: number, z: number, dir: readonly number[], v: readonly number[]) {
  const bx = x + dir[0];
  const by = y + dir[1];
  const bz = z + dir[2];
  // Due direzioni lungo la faccia, verso l'angolo del vertice
  let ax = 0, ay = 0, az = 0, cx = 0, cy = 0, cz = 0;
  if (dir[0] !== 0) {
    ay = v[1] ? 1 : -1;
    cz = v[2] ? 1 : -1;
  } else if (dir[1] !== 0) {
    az = v[2] ? 1 : -1;
    cx = v[0] ? 1 : -1;
  } else {
    ax = v[0] ? 1 : -1;
    cy = v[1] ? 1 : -1;
  }
  const s1 = OPACO[get(bx + ax, by + ay, bz + az)];
  const s2 = OPACO[get(bx + cx, by + cy, bz + cz)];
  const k = OPACO[get(bx + ax + cx, by + ay + cy, bz + az + cz)];
  return s1 && s2 ? 0 : 3 - (s1 + s2 + k);
}

// Luce del cielo: piena dove vedi il cielo, si affievolisce sotto le sporgenze
// e diventa quasi buio nelle grotte profonde. Le aperture vicine (entro 2 blocchi) fanno filtrare la luce.
// Luce minima nelle grotte buie: 0.4 = circa il 13% della luce piena (prima 0.18 = 2%, quasi nero).
// Alzala per vedere di più al buio, abbassala per grotte più paurose.
const LUCE_MINIMA = 0.4;
const RAGGIO_LUCE = 2;
type Luce = (x: number, y: number, z: number) => number;

function luceCielo(get: Lettore): Luce {
  const min = -1 - RAGGIO_LUCE;
  const lato = CHUNK + 2 + 2 * RAGGIO_LUCE;
  // Per ogni colonna: il blocco opaco più alto
  const cima = new Int16Array(lato * lato);
  for (let z = 0; z < lato; z++) {
    for (let x = 0; x < lato; x++) {
      let y = ALTEZZA - 1;
      while (y >= 0 && !OPACO[get(x + min, y, z + min)]) y--;
      cima[x + z * lato] = y;
    }
  }
  // Per le colonne del chunk (-1..16): la cima più bassa a distanza 0, 1, 2, 3, 4 (in passi)
  const latoInterno = CHUNK + 2;
  const distanze = 2 * RAGGIO_LUCE + 1;
  const cimaMinima = new Int16Array(latoInterno * latoInterno * distanze).fill(ALTEZZA);
  for (let z = 0; z < latoInterno; z++) {
    for (let x = 0; x < latoInterno; x++) {
      const base = (x + z * latoInterno) * distanze;
      for (let dz = -RAGGIO_LUCE; dz <= RAGGIO_LUCE; dz++) {
        for (let dx = -RAGGIO_LUCE; dx <= RAGGIO_LUCE; dx++) {
          const d = Math.abs(dx) + Math.abs(dz);
          const c = cima[x + RAGGIO_LUCE + dx + (z + RAGGIO_LUCE + dz) * lato];
          if (c < cimaMinima[base + d]) cimaMinima[base + d] = c;
        }
      }
    }
  }

  return (x, y, z) => {
    const ix = x + 1;
    const iz = z + 1;
    if (ix < 0 || iz < 0 || ix >= latoInterno || iz >= latoInterno) return 1;
    const base = (ix + iz * latoInterno) * distanze;
    if (y > cimaMinima[base]) return 1; // all'aperto
    let luce = Math.max(0, 1 - (cimaMinima[base] - y) * 0.12); // il minimo (LUCE_MINIMA) lo applica lo shader
    for (let d = 1; d < distanze; d++) {
      if (y > cimaMinima[base + d]) {
        luce = Math.max(luce, 1 - 0.2 * d);
        break; // le distanze successive darebbero meno luce
      }
    }
    return luce;
  };
}

// Primo strato (dal basso) in cui c'è qualcosa di visibile: sotto è tutto roccia
// piena circondata da roccia, quindi non serve controllarlo
function primoStratoVisibile(get: Lettore, yMax: number) {
  for (let y = 0; y < yMax; y++) {
    for (let z = -1; z <= CHUNK; z++) {
      for (let x = -1; x <= CHUNK; x++) {
        if (!OPACO[get(x, y, z)]) return Math.max(0, y - 1);
      }
    }
  }
  return yMax;
}

// Luce dei blocchi (torce, pietra luminosa...): si propaga come in Minecraft, perdendo
// 1 livello per ogni blocco, e passa solo attraverso blocchi non opachi.
// Calcolata in una zona che copre il chunk + 15 blocchi intorno (le sorgenti dei vicini).
const MARGINE_LUCE = 15;
const LATO_LUCE = CHUNK + 2 * MARGINE_LUCE;
const VICINI_6 = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;

function luceBlocchi(m: Mondo, cx: number, cz: number, get: Lettore): Luce | undefined {
  const sorgenti: number[] = []; // [x, y, z, livello] in coordinate della zona
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const c = m.chunk(cx + dx, cz + dz);
      for (const i of c.luci) {
        const lx = (i & 15) + dx * CHUNK + MARGINE_LUCE;
        const lz = ((i >> 4) & 15) + dz * CHUNK + MARGINE_LUCE;
        const y = i >> 8;
        if (lx < 0 || lz < 0 || lx >= LATO_LUCE || lz >= LATO_LUCE) continue;
        sorgenti.push(lx, y, lz, EMISSIONE[c.dati[i]]);
      }
    }
  }
  if (sorgenti.length === 0) return undefined; // nessuna torcia vicina: niente da calcolare

  const livelli = new Uint8Array(LATO_LUCE * LATO_LUCE * ALTEZZA);
  const indice = (x: number, y: number, z: number) => x + LATO_LUCE * (z + LATO_LUCE * y);
  const coda: number[] = [];
  for (let s = 0; s < sorgenti.length; s += 4) {
    const i = indice(sorgenti[s], sorgenti[s + 1], sorgenti[s + 2]);
    if (livelli[i] < sorgenti[s + 3]) {
      livelli[i] = sorgenti[s + 3];
      coda.push(sorgenti[s], sorgenti[s + 1], sorgenti[s + 2]);
    }
  }
  for (let q = 0; q < coda.length; q += 3) {
    const x = coda[q];
    const y = coda[q + 1];
    const z = coda[q + 2];
    const nuovo = livelli[indice(x, y, z)] - 1;
    if (nuovo <= 0) continue;
    for (const [dx, dy, dz] of VICINI_6) {
      const nx = x + dx;
      const ny = y + dy;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || ny < 0 || nx >= LATO_LUCE || nz >= LATO_LUCE || ny >= ALTEZZA) continue;
      const ni = indice(nx, ny, nz);
      if (livelli[ni] >= nuovo || OPACO[get(nx - MARGINE_LUCE, ny, nz - MARGINE_LUCE)]) continue;
      livelli[ni] = nuovo;
      coda.push(nx, ny, nz);
    }
  }

  return (x, y, z) => {
    const lx = x + MARGINE_LUCE;
    const lz = z + MARGINE_LUCE;
    if (y < 0 || y >= ALTEZZA || lx < 0 || lz < 0 || lx >= LATO_LUCE || lz >= LATO_LUCE) return 0;
    return livelli[indice(lx, y, lz)] / 15;
  };
}

const ALTEZZA_ACQUA = 0.875; // la superficie dell'acqua è un po' più bassa di un blocco

// Faccia del cubo (indice in FACCE) rivolta in ciascuna direzione 0 = +Z, 1 = -X, 2 = -Z, 3 = +X
const FACCIA_DIREZIONE = [5, 0, 4, 1];
const SPESSORE_PORTA = 3 / 16;

// Lastra della porta per direzione: [x0, x1, z0, z1]. Aperta = lastra della direzione successiva
// (ruota di 90° attorno allo stesso spigolo, il cardine)
function lastraPorta(dir: number): [number, number, number, number] {
  const t = SPESSORE_PORTA;
  switch (dir & 3) {
    case 0:
      return [0, 1, 0, t];
    case 1:
      return [1 - t, 1, 0, 1];
    case 2:
      return [0, 1, 1 - t, 1];
    default:
      return [0, t, 0, 1];
  }
}

// Coordinate di texture di un punto (0..1 nel blocco) su ciascuna faccia, come per il cubo intero
function uvFaccia(faccia: number, x: number, y: number, z: number, out: number[]) {
  switch (faccia) {
    case 0: out[0] = z; out[1] = y; break;
    case 1: out[0] = 1 - z; out[1] = y; break;
    case 2: out[0] = x; out[1] = 1 - z; break;
    case 3: out[0] = 1 - x; out[1] = z; break;
    case 4: out[0] = 1 - x; out[1] = y; break;
    default: out[0] = x; out[1] = y;
  }
}

function costruisciGeometria(
  get: Lettore,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  filtro: (tipo: number) => boolean,
  luce?: Luce,
  luceB?: Luce
) {
  const posizioni: number[] = [];
  const uv: number[] = [];
  const colori: number[] = [];
  const luci: number[] = []; // luce del cielo (0-1) per vertice
  const luciB: number[] = []; // luce dei blocchi (0-1) per vertice
  const indici: number[] = [];
  const ao: number[] = [];
  const uvTmp = [0, 0];

  const vertice = (px: number, py: number, pz: number, u: number, v: number, tile: number, chiaro: number, lc: number, lb: number) => {
    posizioni.push(px, py, pz);
    uv.push((tile + MARGINE_UV + u * (1 - 2 * MARGINE_UV)) / NUM_TILE, MARGINE_UV + v * (1 - 2 * MARGINE_UV));
    const c = Math.pow(chiaro, 2.2); // in spazio lineare
    colori.push(c, c, c);
    luci.push(lc);
    luciB.push(lb);
  };

  // Parallelepipedo dentro la cella (torce, porte): tutte e 6 le facce
  const scatola = (x: number, y: number, z: number, b: number[], tile: number, lc: number, lb: number, tileSopra = tile) => {
    for (let fi = 0; fi < 6; fi++) {
      const f = FACCE[fi];
      const base = posizioni.length / 3;
      const t = f.dir[1] === 1 ? tileSopra : tile;
      for (const v of f.vertici) {
        const px = v[0] ? b[1] : b[0];
        const py = v[1] ? b[3] : b[2];
        const pz = v[2] ? b[5] : b[4];
        uvFaccia(fi, px, py, pz, uvTmp);
        vertice(x + px, y + py, z + pz, uvTmp[0], uvTmp[1], t, f.luce, lc, lb);
      }
      indici.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
  };

  // Due quadrati incrociati visibili da entrambi i lati (fiori, erba alta)
  const croce = (x: number, y: number, z: number, tile: number, lc: number, lb: number) => {
    const a = 0.15;
    const b = 0.85;
    for (const [xa, za, xb, zb] of [[a, a, b, b], [a, b, b, a]]) {
      for (const lato of [0, 1]) {
        const base = posizioni.length / 3;
        const [sx, sz, ex, ez] = lato ? [xb, zb, xa, za] : [xa, za, xb, zb];
        vertice(x + sx, y, z + sz, 0, 0, tile, 0.9, lc, lb);
        vertice(x + ex, y, z + ez, 1, 0, tile, 0.9, lc, lb);
        vertice(x + sx, y + 1, z + sz, 0, 1, tile, 0.9, lc, lb);
        vertice(x + ex, y + 1, z + ez, 1, 1, tile, 0.9, lc, lb);
        indici.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      }
    }
  };

  for (let y = y0; y < y1; y++) {
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const tipo = get(x, y, z);
        if (tipo === ARIA || !filtro(tipo)) continue;
        const def = BLOCCHI[tipo];

        // Forme speciali: luce della cella stessa
        if (def.forma) {
          const lc = luce ? luce(x, y, z) : 1;
          const lb = luceB ? luceB(x, y, z) : 0;
          if (def.forma === "torcia") scatola(x, y, z, [7 / 16, 9 / 16, 0, 10 / 16, 7 / 16, 9 / 16], def.lato, lc, lb);
          else if (def.forma === "croce") croce(x, y, z, def.lato, lc, lb);
          else if (def.forma === "letto") scatola(x, y, z, [0, 1, 0, 9 / 16, 0, 1], def.lato, lc, lb, def.sopra);
          else {
            const { dir, aperta } = infoPorta(tipo);
            const [ax, bx, az, bz] = lastraPorta(dir + aperta);
            scatola(x, y, z, [ax, bx, 0, 1, az, bz], def.lato, lc, lb);
          }
          continue;
        }

        const superficieAcqua = tipo === ACQUA && get(x, y + 1, z) !== ACQUA;
        const facciaFronte = def.fronte !== undefined ? FACCIA_DIREZIONE[def.dir ?? 0] : -1;

        for (let fi = 0; fi < 6; fi++) {
          const f = FACCE[fi];
          const nx = x + f.dir[0];
          const ny = y + f.dir[1];
          const nz = z + f.dir[2];
          const vicino = get(nx, ny, nz);
          if (vicino !== ARIA) {
            if (!TRASPARENTE[vicino]) continue; // faccia nascosta
            if (vicino === tipo && tipo !== FOGLIE) continue; // vetro accanto a vetro
          }

          const tile =
            fi === facciaFronte ? def.fronte! : f.dir[1] === 1 ? def.sopra : f.dir[1] === -1 ? def.sotto : def.lato;
          const base = posizioni.length / 3;
          ao.length = 0;
          // Luce della cella davanti alla faccia
          const lc = luce ? luce(nx, ny, nz) : 1;
          const lb = luceB ? luceB(nx, ny, nz) : 0;

          for (const v of f.vertici) {
            const vy = superficieAcqua && v[1] === 1 ? ALTEZZA_ACQUA : v[1];
            const a = occlusione(get, x, y, z, f.dir, v);
            ao.push(a);
            vertice(x + v[0], y + vy, z + v[2], v[3], v[4], tile, f.luce * LIVELLI_AO[a], lc, lb);
          }

          // Gira la diagonale del quadrato per un'ombra più uniforme
          if (ao[0] + ao[3] > ao[1] + ao[2]) indici.push(base, base + 1, base + 3, base, base + 3, base + 2);
          else indici.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
        }
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(posizioni, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colori, 3));
  g.setAttribute("luceCielo", new THREE.Float32BufferAttribute(luci, 1));
  g.setAttribute("luceBlocco", new THREE.Float32BufferAttribute(luciB, 1));
  g.setIndex(indici);
  g.computeBoundingSphere();
  return g;
}

// Geometria di un oggetto tenuto in mano (bastone, piccone...): un quadrato con la texture,
// visibile da entrambi i lati, centrato nell'origine
function geometriaOggetto(tile: number) {
  const u0 = (tile + MARGINE_UV) / NUM_TILE;
  const u1 = (tile + 1 - MARGINE_UV) / NUM_TILE;
  const v0 = MARGINE_UV;
  const v1 = 1 - MARGINE_UV;
  const posizioni = [-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0];
  const uv = [u0, v0, u1, v0, u0, v1, u1, v1];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([...posizioni, ...posizioni], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([...uv, ...uv], 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(new Array(24).fill(1), 3));
  g.setIndex([0, 1, 2, 2, 1, 3, 4, 6, 5, 6, 7, 5]); // davanti e dietro
  return g;
}

// Geometria di un singolo blocco centrato (per il blocco in mano)
function geometriaBlocco(tipo: number) {
  const g = costruisciGeometria(
    (x, y, z) => (x === 0 && y === 0 && z === 0 ? tipo : ARIA),
    0,
    1,
    0,
    1,
    0,
    1,
    () => true
  );
  g.translate(-0.5, -0.5, -0.5);
  return g;
}

// Lettore veloce per costruire un chunk: coordinate locali (-1..16), legge
// direttamente dagli array del chunk e degli 8 vicini (per facce e ombre ai bordi)
function lettoreLocale(m: Mondo, cx: number, cz: number): Lettore {
  const vicini: Uint8Array[] = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) vicini.push(m.chunk(cx + dx, cz + dz).dati);
  return (x, y, z) => {
    if (y < 0 || y >= ALTEZZA) return ARIA;
    const ix = x < 0 ? 0 : x >= CHUNK ? 2 : 1;
    const iz = z < 0 ? 0 : z >= CHUNK ? 2 : 1;
    return vicini[ix + iz * 3][indiceLocale(x & 15, y, z & 15)];
  };
}

// Effetto "pianeta rotondo": abbassa i vertici in base alla distanza orizzontale
// dalla camera (calcolato nello spazio della camera, quindi preciso anche a 30 milioni di blocchi)
//
// Con "nebbiaAlBuio" (solo per i blocchi del mondo) il colore della nebbia viene
// moltiplicato per la luce del cielo del blocco: all'aperto la nebbia è azzurra,
// nelle grotte è scura. Senza, le pareti lontane delle grotte sembravano "buchi" azzurri.
//
// "uLuceGiorno" (1 a mezzogiorno, ~0.2 di notte) scurisce solo i blocchi all'aperto:
// le grotte restano buie uguali, di giorno e di notte.
const LUCE_GIORNO = { value: 1 };

function applicaCurvatura<M extends THREE.Material>(materiale: M, nebbiaAlBuio = false): M {
  materiale.onBeforeCompile = (shader) => {
    let vertex = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vec3 suCamera = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
      float altezzaV = dot(mvPosition.xyz, suCamera);
      float distanza2 = max(dot(mvPosition.xyz, mvPosition.xyz) - altezzaV * altezzaV, 0.0);
      mvPosition.xyz -= suCamera * distanza2 * ${CURVATURA.toFixed(6)};
      gl_Position = projectionMatrix * mvPosition;`
    );
    if (nebbiaAlBuio) {
      vertex = vertex
        .replace(
          "#include <common>",
          `#include <common>
          attribute float luceCielo;
          attribute float luceBlocco;
          varying float vLuceCielo;
          varying float vLuceBlocco;`
        )
        .replace("#include <project_vertex>", "#include <project_vertex>\nvLuceCielo = luceCielo;\nvLuceBlocco = luceBlocco;");
      shader.uniforms.uLuceGiorno = LUCE_GIORNO;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying float vLuceCielo;\nvarying float vLuceBlocco;\nuniform float uLuceGiorno;"
        )
        .replace(
          "#include <color_fragment>",
          // Luce finale = la più forte tra cielo (che cala di notte) e torce (calda, arancione)
          `#include <color_fragment>
          float cielo = max(vLuceCielo * pow(uLuceGiorno, 1.0 / 2.2), ${LUCE_MINIMA.toFixed(2)});
          vec3 luce = max(vec3(cielo), vLuceBlocco * vec3(1.0, 0.86, 0.66));
          diffuseColor.rgb *= pow(luce, vec3(2.2));`
        )
        .replace(
          "#include <fog_fragment>",
          `#ifdef USE_FOG
            float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
            // Nelle grotte la nebbia è grigio scuro (non nero), così le pareti lontane si intravedono
            vec3 nebbiaGrotta = vec3(${(Math.pow(LUCE_MINIMA, 2.2) * 0.6).toFixed(3)});
            gl_FragColor.rgb = mix(gl_FragColor.rgb, max(fogColor * vLuceCielo * vLuceCielo, nebbiaGrotta), fogFactor);
          #endif`
        );
    }
    shader.vertexShader = vertex;
  };
  materiale.customProgramCacheKey = () => (nebbiaAlBuio ? "curvatura-nebbia-buio" : "curvatura");
  return materiale;
}

// =====================================================================
// 5. FISICA DEL GIOCATORE E MIRA
// =====================================================================

const MEZZA_LARGHEZZA = 0.3;
const ALTEZZA_GIOCATORE = 1.8;
const OCCHI = 1.62;
const EPS = 0.001;
const PORTATA = 5; // distanza massima per scavare/piazzare
const GRAVITA = 28;
const SALTO = 8.4;
const VEL_CAMMINO = 4.3;
const VEL_CORSA = 5.6;

function solidoPerCollisione(m: Mondo, x: number, y: number, z: number) {
  if (fuoriDalMondo(x, z)) return true; // bordo del mondo a ±30 milioni, come in Minecraft
  return !PASSABILE[m.get(x, y, z)]; // nell'acqua si nuota, torce, fiori e porte aperte si attraversano
}

const VEL_NUOTO = 3.5;
const VEL_AFFONDA = -2;
const VEL_VOLO = 10.9;

function collide(m: Mondo, p: THREE.Vector3) {
  const x0 = Math.floor(p.x - MEZZA_LARGHEZZA);
  const x1 = Math.floor(p.x + MEZZA_LARGHEZZA);
  const y0 = Math.floor(p.y);
  const y1 = Math.floor(p.y + ALTEZZA_GIOCATORE);
  const z0 = Math.floor(p.z - MEZZA_LARGHEZZA);
  const z1 = Math.floor(p.z + MEZZA_LARGHEZZA);
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      for (let z = z0; z <= z1; z++) if (solidoPerCollisione(m, x, y, z)) return true;
  return false;
}

// Muove il giocatore su un solo asse; restituisce true se ha urtato qualcosa
function muoviAsse(m: Mondo, p: THREE.Vector3, asse: 0 | 1 | 2, d: number) {
  if (d === 0) return false;
  const prima = p.getComponent(asse);
  p.setComponent(asse, prima + d);
  if (!collide(m, p)) return false;

  const c = p.getComponent(asse);
  let corretto: number;
  if (asse === 1) {
    corretto = d > 0 ? Math.floor(c + ALTEZZA_GIOCATORE) - ALTEZZA_GIOCATORE - EPS : Math.floor(c) + 1;
  } else {
    corretto =
      d > 0
        ? Math.floor(c + MEZZA_LARGHEZZA) - MEZZA_LARGHEZZA - EPS
        : Math.floor(c - MEZZA_LARGHEZZA) + 1 + MEZZA_LARGHEZZA + EPS;
  }
  p.setComponent(asse, corretto);
  if (collide(m, p)) p.setComponent(asse, prima);
  return true;
}

function intersecaGiocatore(p: THREE.Vector3, x: number, y: number, z: number) {
  return (
    x < p.x + MEZZA_LARGHEZZA &&
    x + 1 > p.x - MEZZA_LARGHEZZA &&
    y < p.y + ALTEZZA_GIOCATORE &&
    y + 1 > p.y &&
    z < p.z + MEZZA_LARGHEZZA &&
    z + 1 > p.z - MEZZA_LARGHEZZA
  );
}

type Colpo = { x: number; y: number; z: number; px: number; py: number; pz: number };

// Raggio a passi di voxel (DDA): trova il primo blocco guardato e la cella vuota davanti
function lanciaRaggio(m: Mondo, o: THREE.Vector3, d: THREE.Vector3, max: number): Colpo | null {
  let x = Math.floor(o.x);
  let y = Math.floor(o.y);
  let z = Math.floor(o.z);
  const sx = Math.sign(d.x);
  const sy = Math.sign(d.y);
  const sz = Math.sign(d.z);
  const tdx = d.x !== 0 ? Math.abs(1 / d.x) : Infinity;
  const tdy = d.y !== 0 ? Math.abs(1 / d.y) : Infinity;
  const tdz = d.z !== 0 ? Math.abs(1 / d.z) : Infinity;
  let tmx = d.x > 0 ? (x + 1 - o.x) * tdx : d.x < 0 ? (o.x - x) * tdx : Infinity;
  let tmy = d.y > 0 ? (y + 1 - o.y) * tdy : d.y < 0 ? (o.y - y) * tdy : Infinity;
  let tmz = d.z > 0 ? (z + 1 - o.z) * tdz : d.z < 0 ? (o.z - z) * tdz : Infinity;
  let px = x;
  let py = y;
  let pz = z;
  let t = 0;

  while (t <= max) {
    const tipo = m.get(x, y, z);
    if (tipo !== ARIA && tipo !== ACQUA) return { x, y, z, px, py, pz }; // il raggio attraversa l'acqua
    px = x;
    py = y;
    pz = z;
    if (tmx < tmy && tmx < tmz) {
      x += sx;
      t = tmx;
      tmx += tdx;
    } else if (tmy < tmz) {
      y += sy;
      t = tmy;
      tmy += tdy;
    } else {
      z += sz;
      t = tmz;
      tmz += tdz;
    }
  }
  return null;
}

// =====================================================================
// 5b. MOSTRI (solo in sopravvivenza): zombie e creeper
// =====================================================================
// Tutta la logica è qui, senza React né grafica, così si può provare da sola.

type TipoMostro = "zombie" | "creeper" | "ragno";

type Mostro = {
  id: number;
  tipo: TipoMostro;
  p: THREE.Vector3; // piedi
  v: THREE.Vector3;
  vita: number;
  aTerra: boolean;
  yaw: number; // direzione in cui guarda (stessa convenzione della telecamera: davanti = -Z)
  ferito: number; // ora dell'ultimo colpo ricevuto (lampeggia di rosso)
  spintoFino: number; // fino a quest'ora vola indietro per il colpo e non può sterzare
  prossimoAttacco: number;
  miccia: number; // secondi di miccia accesa (creeper)
  vaga: { yaw: number; fermo: boolean; fino: number }; // camminata a caso quando non ti vede
  brucia: boolean; // zombie al sole
  prossimoFuoco: number;
  fase: number; // per l'animazione delle gambe
  luce: number; // luminosità del punto in cui si trova (0-1)
  prossimaLuce: number;
  intrappolato: boolean; // chiuso in una trappola costruita dal giocatore: non sparisce mai
  prossimoControlloTrappola: number;
};

const MOSTRI_MAX = 8;
const DISTANZA_SPAWN_MIN = 16; // non compaiono addosso a te
const DISTANZA_SPAWN_MAX = 32;
const DISTANZA_SPARIZIONE = 64; // troppo lontani: spariscono subito
const DISTANZA_SPARIZIONE_LENTA = 32; // oltre questa distanza, se non ti inseguono, spariscono a caso (come in Minecraft)
const SPARIZIONE_MEDIA_S = 20; // in media dopo 20 secondi
const RAGGIO_TORCE = 10; // vicino a torce e pietra luminosa non compaiono
const DISTANZA_INSEGUIMENTO = 32;
const PORTATA_ATTACCO = 3.5; // distanza a cui puoi colpire un mostro
const VITA_MOSTRO = 20;
const MICCIA_CREEPER = 1.5; // secondi tra quando si accende e lo scoppio
const RAGGIO_ESPLOSIONE = 3;

const DATI_MOSTRI: Record<TipoMostro, { nome: string; velocita: number; altezza: number }> = {
  zombie: { nome: "Zombie", velocita: 2.3, altezza: 1.95 },
  creeper: { nome: "Creeper", velocita: 2, altezza: 1.7 },
  ragno: { nome: "Ragno", velocita: 3.4, altezza: 0.9 }, // veloce e basso
};

// Danno dei colpi del giocatore (come in Minecraft): mano 1, spade 4-7, gli altri attrezzi meno
function dannoAttacco(attrezzo: number) {
  const d = BLOCCHI[attrezzo];
  if (!d) return 1;
  if (d.spada) return 3 + d.spada;
  if (d.ascia) return 2 + d.ascia;
  if (d.piccone) return 1 + d.piccone;
  if (d.pala) return 1 + d.pala;
  return 1;
}

// Dal punto (x, y, z) in su c'è solo cielo? (niente blocchi pieni sopra la testa)
function cieloVisibile(m: Mondo, x: number, y: number, z: number) {
  for (let yy = Math.max(0, y); yy < ALTEZZA; yy++) if (OPACO[m.get(x, yy, z)]) return false;
  return true;
}

// C'è una torcia (o un altro blocco luminoso) entro "raggio" blocchi?
function lucePortatileVicina(m: Mondo, x: number, y: number, z: number, raggio: number) {
  const r2 = raggio * raggio;
  for (let cz = (z - raggio) >> 4; cz <= (z + raggio) >> 4; cz++) {
    for (let cx = (x - raggio) >> 4; cx <= (x + raggio) >> 4; cx++) {
      for (const i of m.chunk(cx, cz).luci) {
        const dx = cx * CHUNK + (i & 15) - x;
        const dz = cz * CHUNK + ((i >> 4) & 15) - z;
        const dy = (i >> 8) - y;
        if (dx * dx + dy * dy + dz * dz <= r2) return true;
      }
    }
  }
  return false;
}

// Un mostro ci sta qui? Pavimento pieno, due blocchi liberi (non acqua) per il corpo
function postoLibero(m: Mondo, x: number, y: number, z: number) {
  if (!OPACO[m.get(x, y - 1, z)]) return false;
  for (const yy of [y, y + 1]) {
    const t = m.get(x, yy, z);
    if (t === ACQUA || !PASSABILE[t]) return false;
  }
  return true;
}

// Cerca un posto dove far comparire un mostro intorno al giocatore.
// All'aperto solo di notte; sotto terra (con blocchi sopra la testa) sempre; mai vicino alle torce.
function trovaPostoMostro(m: Mondo, g: THREE.Vector3, notte: boolean, rnd: () => number): [number, number, number] | null {
  for (let tentativo = 0; tentativo < 6; tentativo++) {
    const a = rnd() * Math.PI * 2;
    const r = DISTANZA_SPAWN_MIN + rnd() * (DISTANZA_SPAWN_MAX - DISTANZA_SPAWN_MIN);
    const x = Math.floor(g.x + Math.cos(a) * r);
    const z = Math.floor(g.z + Math.sin(a) * r);
    if (fuoriDalMondo(x, z)) continue;
    const candidati: number[] = [];
    // Solo vicino alla tua quota: le grotte molto più in basso non riempiono il limite di mostri
    const yAlto = Math.min(ALTEZZA - 3, Math.floor(g.y) + 8);
    const yBasso = Math.max(1, Math.floor(g.y) - 8);
    for (let y = yAlto; y >= yBasso; y--) if (postoLibero(m, x, y, z)) candidati.push(y);
    if (candidati.length === 0) continue;
    const y = candidati[Math.floor(rnd() * candidati.length)];
    if (cieloVisibile(m, x, y + 2, z) && !notte) continue; // di giorno all'aperto c'è troppa luce
    if (lucePortatileVicina(m, x, y, z, RAGGIO_TORCE)) continue;
    return [x + 0.5, y, z + 0.5];
  }
  return null;
}

let ultimoIdMostro = 0;
function nuovoMostro(tipo: TipoMostro, x: number, y: number, z: number): Mostro {
  return {
    id: ++ultimoIdMostro,
    tipo,
    p: new THREE.Vector3(x, y, z),
    v: new THREE.Vector3(),
    vita: tipo === "ragno" ? 16 : VITA_MOSTRO, // il ragno è un po' più fragile, come in Minecraft
    aTerra: false,
    yaw: 0,
    ferito: -1e9,
    spintoFino: 0,
    prossimoAttacco: 0,
    miccia: 0,
    vaga: { yaw: 0, fermo: true, fino: 0 },
    brucia: false,
    prossimoFuoco: 0,
    fase: 0,
    luce: 1,
    prossimaLuce: 0,
    intrappolato: false,
    prossimoControlloTrappola: 0,
  };
}

type ContestoMostri = {
  mondo: Mondo;
  giocatore: THREE.Vector3; // piedi del giocatore
  vivo: boolean; // se il giocatore è morto i mostri non lo cercano più
  dt: number; // secondi
  ora: number; // millisecondi
  giorno: number; // 0 notte, 1 pieno giorno
  rnd: () => number;
};

type EventoMostro =
  | { tipo: "attacco"; danno: number; dx: number; dz: number } // dx, dz: direzione della spinta
  | { tipo: "esplosione" }
  | { tipo: "morto" }; // bruciato al sole

// Un passo di gioco per un mostro: decide dove andare, si muove con la stessa fisica del giocatore,
// attacca, accende la miccia o brucia. Restituisce cosa è successo, se è successo qualcosa.
function aggiornaMostro(mo: Mostro, c: ContestoMostri): EventoMostro | null {
  const { mondo, giocatore: g, dt, ora } = c;
  const dx = g.x - mo.p.x;
  const dz = g.z - mo.p.z;
  const dy = g.y - mo.p.y;
  const distanza = Math.hypot(dx, dz);
  const insegue = c.vivo && distanza < DISTANZA_INSEGUIMENTO && Math.abs(dy) < 12;
  const dati = DATI_MOSTRI[mo.tipo];
  let evento: EventoMostro | null = null;

  // Dove vuole andare
  let dirX = 0;
  let dirZ = 0;
  let velocita = 0;
  if (mo.tipo === "creeper" && mo.miccia > 0) {
    mo.yaw = Math.atan2(-dx, -dz); // fermo, ti guarda mentre si gonfia
  } else if (insegue && distanza > 0.9) {
    // si ferma a circa un blocco da te, senza entrarti addosso
    dirX = dx / distanza;
    dirZ = dz / distanza;
    velocita = dati.velocita;
  } else if (!insegue) {
    if (ora >= mo.vaga.fino) {
      mo.vaga = { yaw: c.rnd() * Math.PI * 2, fermo: c.rnd() < 0.5, fino: ora + 2000 + c.rnd() * 3000 };
    }
    if (!mo.vaga.fermo) {
      dirX = -Math.sin(mo.vaga.yaw);
      dirZ = -Math.cos(mo.vaga.yaw);
      velocita = 1;
    }
  }
  if (velocita > 0) mo.yaw = Math.atan2(-dirX, -dirZ);

  // Movimento (stessa fisica del giocatore): a terra si gira in fretta, in aria poco
  const fx = Math.floor(mo.p.x);
  const fz = Math.floor(mo.p.z);
  const inAcqua = mondo.get(fx, Math.floor(mo.p.y + 0.4), fz) === ACQUA;
  const spinto = ora < mo.spintoFino;
  if (spinto) {
    // colpito: scivola via, rallentando solo un po'
    mo.v.x *= Math.exp(-1.5 * dt);
    mo.v.z *= Math.exp(-1.5 * dt);
  } else {
    const presa = inAcqua ? 4 : mo.aTerra ? 10 : 1.5;
    mo.v.x = THREE.MathUtils.damp(mo.v.x, dirX * velocita * (inAcqua ? 0.5 : 1), presa, dt);
    mo.v.z = THREE.MathUtils.damp(mo.v.z, dirZ * velocita * (inAcqua ? 0.5 : 1), presa, dt);
  }
  if (inAcqua) mo.v.y = THREE.MathUtils.damp(mo.v.y, 2.5, 4, dt); // i mostri galleggiano
  else mo.v.y = Math.max(mo.v.y - GRAVITA * dt, -50);

  const passi = Math.max(1, Math.ceil((Math.max(Math.abs(mo.v.x), Math.abs(mo.v.y), Math.abs(mo.v.z)) * dt) / 0.4));
  const sdt = dt / passi;
  let bloccato = false;
  mo.aTerra = false;
  for (let i = 0; i < passi; i++) {
    if (muoviAsse(mondo, mo.p, 0, mo.v.x * sdt)) bloccato = true;
    if (muoviAsse(mondo, mo.p, 2, mo.v.z * sdt)) bloccato = true;
    if (muoviAsse(mondo, mo.p, 1, mo.v.y * sdt)) {
      if (mo.v.y < 0) mo.aTerra = true;
      mo.v.y = 0;
    }
  }
  // Contro un muro: il ragno ci si arrampica sopra, gli altri saltano un gradino
  if (bloccato && velocita > 0 && mo.tipo === "ragno") mo.v.y = Math.max(mo.v.y, 3.5);
  else if (bloccato && mo.aTerra && velocita > 0) mo.v.y = SALTO;
  if (bloccato && inAcqua) mo.v.y = Math.max(mo.v.y, 5);
  mo.fase += dt * Math.hypot(mo.v.x, mo.v.z) * 3;

  // Zombie e ragno: ti colpiscono quando sono attaccati a te (lo zombie ogni secondo, il ragno più spesso ma più piano)
  if ((mo.tipo === "zombie" || mo.tipo === "ragno") && insegue && !spinto && distanza < 1.4 && Math.abs(dy) < 1.6 && ora >= mo.prossimoAttacco) {
    const ragno = mo.tipo === "ragno";
    mo.prossimoAttacco = ora + (ragno ? 800 : 1000);
    const n = distanza || 1;
    evento = { tipo: "attacco", danno: ragno ? 2 : 3, dx: dx / n, dz: dz / n };
  }

  // Creeper: vicino a te accende la miccia; se ti allontani molto si spegne piano
  if (mo.tipo === "creeper") {
    const vicino = c.vivo && distanza < 3 && Math.abs(dy) < 2;
    if (vicino || (mo.miccia > 0 && c.vivo && distanza < 7)) mo.miccia += dt;
    else mo.miccia = Math.max(0, mo.miccia - dt);
    if (mo.miccia >= MICCIA_CREEPER) evento = { tipo: "esplosione" };
  }

  // Al sole (non in acqua, niente sopra la testa) ogni mostro prende fuoco e perde 2 punti al secondo
  {
    const testaY = Math.floor(mo.p.y + 1.6);
    mo.brucia = c.giorno > 0.8 && !inAcqua && cieloVisibile(mondo, fx, testaY + 1, fz);
    if (mo.brucia && ora >= mo.prossimoFuoco) {
      mo.prossimoFuoco = ora + 1000;
      mo.vita -= 2;
      if (mo.vita <= 0 && !evento) evento = { tipo: "morto" };
    }
  }

  // Luminosità del punto in cui si trova (serve solo per disegnarlo, si ricalcola ogni mezzo secondo)
  if (ora >= mo.prossimaLuce) {
    mo.prossimaLuce = ora + 500;
    const testaY = Math.floor(mo.p.y + 1.6);
    const cielo = cieloVisibile(mondo, fx, testaY + 1, fz) ? Math.pow(c.giorno, 1 / 2.2) : 0;
    const torcia = lucePortatileVicina(mondo, fx, testaY, fz, 6) ? 0.85 : 0;
    mo.luce = Math.max(cielo, torcia, LUCE_MINIMA);
  }
  return evento;
}

// Distanza lungo il raggio a cui entra in una scatola (Infinity se la manca)
function raggioScatola(o: THREE.Vector3, d: THREE.Vector3, min: [number, number, number], max: [number, number, number]) {
  let t0 = 0;
  let t1 = Infinity;
  const oo = [o.x, o.y, o.z];
  const dd = [d.x, d.y, d.z];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(dd[k]) < 1e-9) {
      if (oo[k] < min[k] || oo[k] > max[k]) return Infinity;
      continue;
    }
    let a = (min[k] - oo[k]) / dd[k];
    let b = (max[k] - oo[k]) / dd[k];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return Infinity;
  }
  return t0;
}

// Il mostro più vicino colpito da un raggio (il mirino), entro "massimo" blocchi
function mostroColpito(mostri: Iterable<Mostro>, o: THREE.Vector3, d: THREE.Vector3, massimo: number) {
  let migliore: Mostro | null = null;
  let tMigliore = massimo;
  for (const mo of mostri) {
    const h = DATI_MOSTRI[mo.tipo].altezza;
    const t = raggioScatola(o, d, [mo.p.x - 0.4, mo.p.y, mo.p.z - 0.4], [mo.p.x + 0.4, mo.p.y + h, mo.p.z + 0.4]);
    if (t < tMigliore) {
      tMigliore = t;
      migliore = mo;
    }
  }
  return migliore ? { mostro: migliore, distanza: tMigliore } : null;
}

// Blocchi distrutti dallo scoppio di un creeper: una sfera un po' irregolare.
// Bedrock, ossidiana e acqua resistono.
function bloccoEsplosione(m: Mondo, centro: THREE.Vector3, rnd: () => number): [number, number, number][] {
  const fuori: [number, number, number][] = [];
  const cx = Math.floor(centro.x);
  const cy = Math.floor(centro.y + 0.5);
  const cz = Math.floor(centro.z);
  const r = RAGGIO_ESPLOSIONE;
  for (let y = cy - r; y <= cy + r; y++) {
    for (let z = cz - r; z <= cz + r; z++) {
      for (let x = cx - r; x <= cx + r; x++) {
        const d = Math.hypot(x + 0.5 - centro.x, y + 0.5 - (centro.y + 0.5), z + 0.5 - centro.z);
        if (d > r - rnd() * 0.9) continue;
        const t = m.get(x, y, z);
        if (t === ARIA || t === ACQUA || t === BEDROCK || t === OSSIDIANA) continue;
        fuori.push([x, y, z]);
      }
    }
  }
  return fuori;
}

// Danno dello scoppio al giocatore: fino a 24 punti a contatto, niente oltre 6 blocchi
const dannoEsplosione = (distanza: number) => Math.max(0, Math.floor((1 - distanza / 6) * 24));

// ---------- Mostri intrappolati ----------
// Un mostro è intrappolato se, camminando, saltando un blocco o cadendo, può raggiungere meno di
// LIMITE_TRAPPOLA posti, e la trappola tocca un chunk modificato dal giocatore (così le grotte chiuse
// naturali non contano). I mostri intrappolati non spariscono mai, neanche se muori o ti allontani.
const LIMITE_TRAPPOLA = 48;

// Un mostro (alto 2 blocchi) può stare in piedi qui?
function puoStare(m: Mondo, x: number, y: number, z: number) {
  if (y < 1 || y >= ALTEZZA - 2) return false;
  const qui = m.get(x, y, z);
  if (!PASSABILE[qui] || !PASSABILE[m.get(x, y + 1, z)]) return false;
  const sotto = m.get(x, y - 1, z);
  return !PASSABILE[sotto] || qui === ACQUA || sotto === ACQUA; // in acqua galleggia
}

function eIntrappolato(m: Mondo, mo: Mostro): boolean {
  const x0 = Math.floor(mo.p.x);
  const z0 = Math.floor(mo.p.z);
  let y0 = Math.floor(mo.p.y + 0.01);
  for (let k = 0; k < 3 && !puoStare(m, x0, y0, z0); k++) y0--; // sta cadendo: cerca dove atterra
  if (!puoStare(m, x0, y0, z0)) return false;

  const visti = new Set<string>();
  const chunkToccati = new Set<number>();
  const coda: [number, number, number][] = [];
  const aggiungi = (x: number, y: number, z: number) => {
    const k = `${x},${y},${z}`;
    if (visti.has(k)) return;
    visti.add(k);
    chunkToccati.add(chiaveChunk(x >> 4, z >> 4));
    coda.push([x, y, z]);
  };
  aggiungi(x0, y0, z0);
  for (let i = 0; i < coda.length && visti.size < LIMITE_TRAPPOLA; i++) {
    const [x, y, z] = coda[i];
    // In acqua si può nuotare in su
    if (m.get(x, y, z) === ACQUA && puoStare(m, x, y + 1, z)) aggiungi(x, y + 1, z);
    const testaLibera = PASSABILE[m.get(x, y + 2, z)];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const nz = z + dz;
      if (testaLibera && puoStare(m, nx, y + 1, nz)) aggiungi(nx, y + 1, nz); // salto di un blocco
      else if (puoStare(m, nx, y, nz)) aggiungi(nx, y, nz);
      else if (PASSABILE[m.get(nx, y, nz)] && PASSABILE[m.get(nx, y + 1, nz)]) {
        for (let yy = y - 1; yy >= Math.max(1, y - 24); yy--) {
          // cade dal bordo finché tocca terra
          if (!PASSABILE[m.get(nx, yy, nz)]) break;
          if (puoStare(m, nx, yy, nz)) {
            aggiungi(nx, yy, nz);
            break;
          }
        }
      }
    }
  }
  if (visti.size >= LIMITE_TRAPPOLA) return false; // può andare lontano
  for (const k of chunkToccati) if (m.chunks.get(k)?.modificato) return true;
  return false;
}

// Per le coordinate in alto: " (2 in trappola)", o niente se nessuno è intrappolato
function contaIntrappolati(mostri: Map<number, Mostro>) {
  let n = 0;
  for (const mo of mostri.values()) if (mo.intrappolato) n++;
  return n ? ` (${n} in trappola)` : "";
}

// ---------- Oggetti lasciati a terra (il cibo dei mostri) ----------
type OggettoATerra = { id: number; tipo: number; p: THREE.Vector3; v: THREE.Vector3; nato: number };
const DURATA_OGGETTO_MS = 5 * 60 * 1000; // dopo 5 minuti sparisce, come in Minecraft
const RAGGIO_RACCOLTA = 1.6;
const ATTESA_RACCOLTA_MS = 500; // appena caduto non si raccoglie subito
const MAX_OGGETTI_A_TERRA = 200;
let ultimoIdOggetto = 0;

function nuovoOggettoATerra(tipo: number, p: THREE.Vector3, ora: number, rnd: () => number): OggettoATerra {
  const a = rnd() * Math.PI * 2;
  return {
    id: ++ultimoIdOggetto,
    tipo,
    p: p.clone(),
    v: new THREE.Vector3(Math.cos(a) * 1.5, 4, Math.sin(a) * 1.5), // saltella fuori dal mostro
    nato: ora,
  };
}

// Cibo lasciato da un mostro morto: 1 o 2 pezzi di carne marcia
// (il ragno invece lascia 1 o 2 fili, che servono per il letto)
function ciboDelMostro(mo: Mostro, ora: number, rnd: () => number): OggettoATerra[] {
  const n = rnd() < 0.5 ? 1 : 2;
  const centro = mo.p.clone().setY(mo.p.y + 0.6);
  if (mo.tipo === "ragno") return Array.from({ length: n }, () => nuovoOggettoATerra(FILO, centro, ora, rnd));
  return Array.from({ length: n }, () => nuovoOggettoATerra(CARNE_MARCIA, centro, ora, rnd));
}

// Gravità e attrito per un oggetto a terra; si ferma sui blocchi pieni, galleggia in acqua
function aggiornaOggettoATerra(o: OggettoATerra, m: Mondo, dt: number) {
  const solido = (x: number, y: number, z: number) => !PASSABILE[m.get(Math.floor(x), Math.floor(y), Math.floor(z))];
  const inAcqua = m.get(Math.floor(o.p.x), Math.floor(o.p.y), Math.floor(o.p.z)) === ACQUA;
  if (inAcqua) o.v.y = THREE.MathUtils.damp(o.v.y, 1, 3, dt);
  else o.v.y = Math.max(o.v.y - GRAVITA * dt, -30);
  const nx = o.p.x + o.v.x * dt;
  if (solido(nx, o.p.y + 0.1, o.p.z)) o.v.x = 0;
  else o.p.x = nx;
  const nz = o.p.z + o.v.z * dt;
  if (solido(o.p.x, o.p.y + 0.1, nz)) o.v.z = 0;
  else o.p.z = nz;
  const ny = o.p.y + o.v.y * dt;
  if (o.v.y < 0 && solido(o.p.x, ny, o.p.z)) {
    o.p.y = Math.floor(ny) + 1; // appoggiato sul blocco
    o.v.set(o.v.x * 0.5, 0, o.v.z * 0.5);
  } else if (o.v.y > 0 && solido(o.p.x, ny + 0.25, o.p.z)) o.v.y = 0;
  else o.p.y = ny;
  const attrito = Math.exp(-(inAcqua ? 2 : 6) * dt);
  o.v.x *= attrito;
  o.v.z *= attrito;
}

// Il giocatore (piedi in g) è abbastanza vicino per raccoglierlo?
const daRaccogliere = (o: OggettoATerra, g: THREE.Vector3, ora: number) =>
  ora - o.nato >= ATTESA_RACCOLTA_MS && Math.hypot(o.p.x - g.x, o.p.y - (g.y + 0.9), o.p.z - g.z) <= RAGGIO_RACCOLTA;

// =====================================================================
// 6. COMPONENTI 3D
// =====================================================================

type Controllo = "avanti" | "indietro" | "sinistra" | "destra" | "salta" | "corri";

const mappaTasti: { name: Controllo; keys: string[] }[] = [
  { name: "avanti", keys: ["KeyW", "ArrowUp"] },
  { name: "indietro", keys: ["KeyS", "ArrowDown"] },
  { name: "sinistra", keys: ["KeyA", "ArrowLeft"] },
  { name: "destra", keys: ["KeyD", "ArrowRight"] },
  { name: "salta", keys: ["Space"] },
  { name: "corri", keys: ["ShiftLeft", "ShiftRight"] }, // in volo: scendi
];

// Vettori riutilizzati ogni frame (evita di creare oggetti a 60 fps)
const eulero = new THREE.Euler(0, 0, 0, "YXZ");
const direzione = new THREE.Vector3();
const sguardo = new THREE.Vector3();

const soloSolidi = (t: number) => t !== ACQUA;
const soloAcqua = (t: number) => t === ACQUA;

// Chunk da caricare intorno al giocatore, dal più vicino al più lontano
function offsetVista(raggio: number): [number, number][] {
  const lista: [number, number, number][] = [];
  for (let dz = -raggio; dz <= raggio; dz++)
    for (let dx = -raggio; dx <= raggio; dx++)
      if (dx * dx + dz * dz <= raggio * raggio) lista.push([dx, dz, dx * dx + dz * dz]);
  lista.sort((a, b) => a[2] - b[2]);
  return lista.map(([dx, dz]) => [dx, dz]);
}

type ChunkVisibile = { cx: number; cz: number; solidi: THREE.Mesh; acqua: THREE.Mesh };
type ChunkDaRifare = Map<number, [number, number]>;

// Gestisce i chunk visibili: li costruisce mentre ti muovi e cancella quelli lontani.
// Le mesh sono gestite a mano (non con React) perché possono essere centinaia.
function Terreno({
  mondo,
  sporchi,
  materiale,
  materialeAcqua,
  vista,
}: {
  mondo: Mondo;
  sporchi: RefObject<ChunkDaRifare>;
  materiale: THREE.Material;
  materialeAcqua: THREE.Material;
  vista: number;
}) {
  const { camera } = useThree();
  const offset = useMemo(() => offsetVista(vista), [vista]);
  const gruppo = useRef<THREE.Group>(null!);
  const caricati = useRef(new Map<number, ChunkVisibile>());
  const frame = useRef(0);

  useEffect(() => {
    const mappa = caricati.current;
    const g = gruppo.current;
    return () => {
      for (const c of mappa.values()) {
        g.remove(c.solidi, c.acqua);
        c.solidi.geometry.dispose();
        c.acqua.geometry.dispose();
      }
      mappa.clear();
    };
  }, []);

  const costruisci = (cx: number, cz: number) => {
    const dati = mondo.chunk(cx, cz);
    const get = lettoreLocale(mondo, cx, cz);
    const y1 = Math.min(ALTEZZA, dati.maxY + 2);
    const y0 = primoStratoVisibile(get, y1);
    const luce = luceCielo(get);
    const luceB = luceBlocchi(mondo, cx, cz, get);
    const solidi = costruisciGeometria(get, 0, CHUNK, y0, y1, 0, CHUNK, soloSolidi, luce, luceB);
    const acqua = costruisciGeometria(get, 0, CHUNK, y0, y1, 0, CHUNK, soloAcqua, luce, luceB);
    const k = chiaveChunk(cx, cz);
    const esistente = caricati.current.get(k);

    if (esistente) {
      esistente.solidi.geometry.dispose();
      esistente.acqua.geometry.dispose();
      esistente.solidi.geometry = solidi;
      esistente.acqua.geometry = acqua;
      return;
    }
    const meshSolidi = new THREE.Mesh(solidi, materiale);
    const meshAcqua = new THREE.Mesh(acqua, materialeAcqua);
    meshSolidi.position.set(cx * CHUNK, 0, cz * CHUNK);
    meshAcqua.position.copy(meshSolidi.position);
    meshAcqua.renderOrder = 1;
    meshSolidi.matrixAutoUpdate = false;
    meshAcqua.matrixAutoUpdate = false;
    meshSolidi.updateMatrix();
    meshAcqua.updateMatrix();
    gruppo.current.add(meshSolidi, meshAcqua);
    caricati.current.set(k, { cx, cz, solidi: meshSolidi, acqua: meshAcqua });
  };

  useFrame(() => {
    const mappa = caricati.current;
    const pcx = Math.floor(camera.position.x / CHUNK);
    const pcz = Math.floor(camera.position.z / CHUNK);

    // 1. Chunk toccati dal giocatore: subito
    for (const [k, [cx, cz]] of sporchi.current) if (mappa.has(k)) costruisci(cx, cz);
    sporchi.current.clear();

    // 2. Nuovi chunk, dal più vicino, finché c'è tempo in questo frame
    const inizio = performance.now();
    for (const [dx, dz] of offset) {
      const cx = pcx + dx;
      const cz = pcz + dz;
      if (mappa.has(chiaveChunk(cx, cz)) || fuoriDalMondo(cx * CHUNK, cz * CHUNK)) continue;
      costruisci(cx, cz);
      if (performance.now() - inizio > BUDGET_MS) break;
    }

    // 3. Ogni tanto elimina i chunk lontani
    if (++frame.current % 60 === 0) {
      const limite = (vista + 2) * (vista + 2);
      for (const [k, c] of mappa) {
        const dx = c.cx - pcx;
        const dz = c.cz - pcz;
        if (dx * dx + dz * dz <= limite) continue;
        gruppo.current.remove(c.solidi, c.acqua);
        c.solidi.geometry.dispose();
        c.acqua.geometry.dispose();
        mappa.delete(k);
      }
      mondo.scarica(pcx, pcz, vista + 4);
    }
  });

  return <group ref={gruppo} />;
}

function Giocatore({
  mondo,
  spawn,
  tipoInMano,
  modifica,
  onPick,
  onLock,
  onUnlock,
  onVolo,
  oscillazione,
  coordinate,
  cielo,
  impostazioni,
  rete,
  modalita,
  zaino,
  rinascita,
  onSalute,
  onMorte,
  onProgresso,
  mostri,
  colpiRicevuti,
  statoGiocatore,
}: {
  mondo: Mondo;
  spawn: [number, number, number];
  impostazioni: Impostazioni;
  rete: Connessione | null;
  modalita: Modalita;
  zaino: Zaino;
  rinascita: number; // aumenta a ogni "Rinasci"
  onSalute: (vita: number, aria: number) => void;
  onMorte: (causa: string) => void;
  onProgresso: (progresso: number) => void; // avanzamento dello scavo, da 0 a 1
  mostri: RefObject<Map<number, Mostro>>;
  colpiRicevuti: RefObject<ColpoRicevuto[]>; // colpi dei mostri da applicare al giocatore
  statoGiocatore: RefObject<StatoGiocatore>; // dove sei, per i mostri
  tipoInMano: number;
  modifica: (x: number, y: number, z: number, tipo: number) => void;
  onPick: (tipo: number) => void;
  onLock: () => void;
  onUnlock: () => void;
  onVolo: (attivo: boolean) => void;
  oscillazione: RefObject<number>;
  coordinate: RefObject<HTMLParagraphElement | null>;
  cielo: RefObject<StatoCielo>;
}) {
  const frameCoordinate = useRef(0);
  const ultimoInvio = useRef(0);
  const { camera } = useThree();
  const [, getTasti] = useKeyboardControls<Controllo>();
  const piedi = useRef(new THREE.Vector3(...spawn));
  const velocita = useRef(new THREE.Vector3());
  const aTerra = useRef(false);
  const volo = useRef(false);
  const ultimoSpazio = useRef(0);
  const sottAcqua = useRef(false);
  const bersaglio = useRef<Colpo | null>(null);
  const contorno = useRef<THREE.LineSegments>(null!);
  const tastoPremuto = useRef<number | null>(null);
  const prossimaAzione = useRef(0);
  const tipoRef = useRef(tipoInMano);
  const boxContorno = useMemo(() => new THREE.BoxGeometry(1.004, 1.004, 1.004), []);

  // Sopravvivenza: salute, scavo in corso e ultimi valori mostrati nell'interfaccia
  const sopravvivenza = modalita === "sopravvivenza";
  const salute = useRef<StatoSalute>(nuovaSalute(spawn[1]));
  const morto = useRef(false);
  const segnalata = useRef({ vita: VITA_MAX, aria: ARIA_SEC });
  const scavo = useRef<{ x: number; y: number; z: number; t: number; colpo: number } | null>(null);
  const ultimoProgresso = useRef(0);

  useEffect(() => {
    tipoRef.current = tipoInMano;
  }, [tipoInMano]);

  // Avvisa l'interfaccia solo quando i cuori o le bolle cambiano davvero
  const segnala = useCallback(() => {
    const vita = Math.ceil(salute.current.vita);
    const aria = Math.ceil(salute.current.aria);
    if (vita !== segnalata.current.vita || aria !== segnalata.current.aria) {
      segnalata.current = { vita, aria };
      onSalute(vita, aria);
    }
  }, [onSalute]);

  // "Rinasci": torni allo spawn con la salute piena
  useEffect(() => {
    if (rinascita === 0) return;
    piedi.current.set(spawn[0], spawn[1], spawn[2]);
    velocita.current.set(0, 0, 0);
    salute.current = nuovaSalute(spawn[1]);
    morto.current = false;
    scavo.current = null;
    tastoPremuto.current = null;
    segnala();
  }, [rinascita, spawn, segnala]);

  // Rompe un blocco; la porta si rompe intera, e torce/fiori/porte sopra cadono con lui.
  // In sopravvivenza quello che rompi finisce nello zaino (la roccia solo con il piccone giusto).
  const rompi = useCallback(
    (x: number, y: number, z: number) => {
      const tipo = mondo.get(x, y, z);
      if (tipo === ARIA || BLOCCHI[tipo].indistruttibile) return;
      if (ePorta(tipo)) {
        const altraY = infoPorta(tipo).sopra ? y - 1 : y + 1;
        if (ePorta(mondo.get(x, altraY, z))) modifica(x, altraY, z, ARIA);
      }
      modifica(x, y, z, ARIA);
      if (sopravvivenza) {
        const oggetto = oggettoDrop(tipo, tipoRef.current);
        if (oggetto) zaino.raccogli(oggetto);
      }
      const sopra = mondo.get(x, y + 1, z);
      if (sopra !== ARIA && BLOCCHI[sopra].appoggio) rompi(x, y + 1, z);
    },
    [mondo, modifica, sopravvivenza, zaino]
  );

  // Direzione verso il giocatore (0 = +Z, 1 = -X, 2 = -Z, 3 = +X): la faccia anteriore
  // di fornaci e zucche guarda verso di te, come in Minecraft
  const direzioneVersoGiocatore = useCallback(() => {
    eulero.setFromQuaternion(camera.quaternion);
    const sx = Math.sin(eulero.y);
    const sz = Math.cos(eulero.y);
    return Math.abs(sx) > Math.abs(sz) ? (sx > 0 ? 3 : 1) : sz > 0 ? 0 : 2;
  }, [camera]);

  const libera = useCallback(
    (x: number, y: number, z: number) => {
      const t = mondo.get(x, y, z);
      return mondo.dentro(x, y, z) && (t === ARIA || t === ACQUA || !!BLOCCHI[t].sostituibile);
    },
    [mondo]
  );

  // Click sinistro = scava, destro = piazza (o apre/chiude le porte), centrale = "prendi" il blocco
  // Restituisce false se l'azione non va ripetuta tenendo premuto (porte)
  const azione = useCallback(
    (tasto: number): boolean => {
      // Cibo in mano + click destro: lo mangi (solo se ti manca salute), anche guardando il cielo
      const cibo = BLOCCHI[tipoRef.current]?.cibo;
      if (tasto === 2 && cibo) {
        if (sopravvivenza && salute.current.vita < VITA_MAX && zaino.consuma(tipoRef.current)) {
          salute.current.vita = Math.min(VITA_MAX, salute.current.vita + cibo);
          segnala();
          oscillazione.current = performance.now();
        }
        return false; // un boccone per click
      }
      const c = bersaglio.current;
      if (!c) return true;
      const guardato = mondo.get(c.x, c.y, c.z);

      if (tasto === 0) {
        rompi(c.x, c.y, c.z);
      } else if (tasto === 2) {
        // Porta: apri / chiudi entrambe le metà
        if (ePorta(guardato)) {
          const { dir, aperta, sopra } = infoPorta(guardato);
          const yBasso = sopra ? c.y - 1 : c.y;
          modifica(c.x, yBasso, c.z, idPorta(dir, 1 - aperta, 0));
          if (ePorta(mondo.get(c.x, yBasso + 1, c.z))) modifica(c.x, yBasso + 1, c.z, idPorta(dir, 1 - aperta, 1));
          oscillazione.current = performance.now();
          return false;
        }

        // L'erba alta viene sostituita dal blocco piazzato
        const [x, y, z] = BLOCCHI[guardato].sostituibile ? [c.x, c.y, c.z] : [c.px, c.py, c.pz];
        if (!libera(x, y, z)) return true;
        const base = tipoRef.current;
        if (!base || eOggetto(base)) return true; // mano vuota, o un oggetto che non si piazza (bastoni, picconi...)
        const def = BLOCCHI[base];
        if (def.appoggio && !OPACO[mondo.get(x, y - 1, z)]) return true; // fiori e porte vanno su un blocco pieno

        if (base === PORTA) {
          if (!libera(x, y + 1, z)) return true;
          if (intersecaGiocatore(piedi.current, x, y, z) || intersecaGiocatore(piedi.current, x, y + 1, z)) return true;
          if (sopravvivenza && !zaino.consuma(base)) return true; // non ne hai più
          const dir = direzioneVersoGiocatore();
          modifica(x, y, z, idPorta(dir, 0, 0));
          modifica(x, y + 1, z, idPorta(dir, 0, 1));
        } else {
          if (!def.passabile && intersecaGiocatore(piedi.current, x, y, z)) return true;
          if (sopravvivenza && !zaino.consuma(base)) return true; // non ne hai più
          const tipo = base === FORNACE || base === ZUCCA ? base + direzioneVersoGiocatore() : base;
          modifica(x, y, z, tipo);
        }
      } else if (tasto === 1) {
        onPick(baseDi(guardato));
        return false;
      }
      oscillazione.current = performance.now();
      return true;
    },
    [mondo, modifica, onPick, oscillazione, rompi, libera, direzioneVersoGiocatore, sopravvivenza, zaino, segnala]
  );

  // Colpisce il mostro sotto il mirino, se ce n'è uno a portata e davanti al blocco guardato.
  // Restituisce true se il click è servito per colpire (e quindi non deve scavare).
  const attacca = useCallback(() => {
    if (mostri.current.size === 0) return false;
    camera.getWorldDirection(sguardo);
    let massimo = PORTATA_ATTACCO;
    const b = bersaglio.current;
    // Un blocco pieno davanti al mostro lo protegge; erba alta, fiori e torce no
    if (b && !PASSABILE[mondo.get(b.x, b.y, b.z)])
      massimo = Math.min(massimo, raggioScatola(camera.position, sguardo, [b.x, b.y, b.z], [b.x + 1, b.y + 1, b.z + 1]));
    const colpito = mostroColpito(mostri.current.values(), camera.position, sguardo, massimo);
    if (!colpito) return false;
    const mo = colpito.mostro;
    const ora = performance.now();
    oscillazione.current = ora;
    if (ora - mo.ferito < 400) return true; // appena colpito: un attimo di pausa, come in Minecraft
    mo.ferito = ora;
    mo.vita -= dannoAttacco(tipoRef.current);
    mo.miccia = 0; // colpire un creeper gli spegne la miccia
    const dx = mo.p.x - camera.position.x;
    const dz = mo.p.z - camera.position.z;
    const n = Math.hypot(dx, dz) || 1;
    mo.v.set((dx / n) * 7, 5, (dz / n) * 7); // spinta all'indietro
    mo.spintoFino = ora + 450;
    mo.prossimoAttacco = Math.max(mo.prossimoAttacco, ora + 700); // un attimo prima di poter ricolpire
    return true;
  }, [camera, mostri, oscillazione, mondo]);

  useEffect(() => {
    const giu = (e: MouseEvent) => {
      if (!document.pointerLockElement || morto.current) return;
      e.preventDefault();
      const tasto = e.altKey ? 0 : e.button; // Alt + Click = scava (utile col touchpad)
      if (tasto === 0 && attacca()) return;
      // In sopravvivenza scavare richiede tempo: ci pensa il ciclo di gioco finché tieni premuto
      if (sopravvivenza && tasto === 0) {
        tastoPremuto.current = 0;
        return;
      }
      const ripeti = azione(tasto);
      tastoPremuto.current = ripeti ? tasto : null; // le porte non si aprono/chiudono a raffica
      prossimaAzione.current = performance.now() + 250;
    };
    const su = () => {
      tastoPremuto.current = null;
    };
    window.addEventListener("mousedown", giu);
    window.addEventListener("mouseup", su);
    document.addEventListener("pointerlockchange", su);
    return () => {
      window.removeEventListener("mousedown", giu);
      window.removeEventListener("mouseup", su);
      document.removeEventListener("pointerlockchange", su);
    };
  }, [azione, sopravvivenza, attacca]);

  // Volo: tasto F oppure doppio Spazio (solo in creativa)
  useEffect(() => {
    if (sopravvivenza) return;
    const cambiaVolo = (attivo: boolean) => {
      volo.current = attivo;
      velocita.current.y = 0;
      onVolo(attivo);
    };
    const tasto = (e: KeyboardEvent) => {
      if (!document.pointerLockElement || e.repeat) return;
      if (e.code === "KeyF") cambiaVolo(!volo.current);
      if (e.code === "Space") {
        const ora = performance.now();
        if (ora - ultimoSpazio.current < 300) {
          cambiaVolo(!volo.current);
          ultimoSpazio.current = 0;
        } else ultimoSpazio.current = ora;
      }
    };
    window.addEventListener("keydown", tasto);
    return () => window.removeEventListener("keydown", tasto);
  }, [onVolo, sopravvivenza]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const p = piedi.current;
    const v = velocita.current;
    const k = getTasti();
    const attivo = document.pointerLockElement !== null && !morto.current;

    // Direzione di movimento (solo rotazione orizzontale della camera)
    eulero.setFromQuaternion(camera.quaternion);
    const yaw = eulero.y;
    const fz = attivo ? Number(k.avanti) - Number(k.indietro) : 0;
    const fx = attivo ? Number(k.destra) - Number(k.sinistra) : 0;
    direzione.set(
      -Math.sin(yaw) * fz + Math.cos(yaw) * fx,
      0,
      -Math.cos(yaw) * fz - Math.sin(yaw) * fx
    );
    if (direzione.lengthSq() > 0) direzione.normalize();

    // Sei in acqua? (controlla il corpo poco sopra i piedi)
    const fx0 = Math.floor(p.x);
    const fz0 = Math.floor(p.z);
    const inAcqua = mondo.get(fx0, Math.floor(p.y + 0.4), fz0) === ACQUA;
    const piediBagnati = inAcqua || mondo.get(fx0, Math.floor(p.y + 0.1), fz0) === ACQUA;
    const inVolo = volo.current;
    const salta = attivo && k.salta;

    const corsa = k.corri && fz > 0 && !inVolo;
    let vel = corsa ? VEL_CORSA : VEL_CAMMINO;
    if (inVolo) vel = VEL_VOLO;
    else if (inAcqua) vel *= 0.5;
    const presa = inVolo ? 10 : inAcqua ? 6 : aTerra.current ? 18 : 4; // meno controllo in aria
    v.x = THREE.MathUtils.damp(v.x, direzione.x * vel, presa, dt);
    v.z = THREE.MathUtils.damp(v.z, direzione.z * vel, presa, dt);

    if (inVolo) {
      // Spazio sale, Shift scende, niente gravità
      const su = salta ? 1 : 0;
      const giu = attivo && k.corri ? 1 : 0;
      v.y = THREE.MathUtils.damp(v.y, (su - giu) * 8, 10, dt);
    } else if (inAcqua) {
      // Nuoto: Spazio per salire, altrimenti affondi piano
      v.y = THREE.MathUtils.damp(v.y, salta ? VEL_NUOTO : VEL_AFFONDA, 5, dt);
    } else {
      if (salta && aTerra.current) v.y = SALTO;
      v.y = Math.max(v.y - GRAVITA * dt, -50);
    }

    // Movimento a piccoli passi per non attraversare i blocchi
    const passi = Math.max(1, Math.ceil((Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) * dt) / 0.4));
    const sdt = dt / passi;
    aTerra.current = false;
    let urtoLaterale = false;
    for (let i = 0; i < passi; i++) {
      if (muoviAsse(mondo, p, 0, v.x * sdt)) {
        v.x = 0;
        urtoLaterale = true;
      }
      if (muoviAsse(mondo, p, 2, v.z * sdt)) {
        v.z = 0;
        urtoLaterale = true;
      }
      if (muoviAsse(mondo, p, 1, v.y * sdt)) {
        if (v.y < 0) aTerra.current = true;
        v.y = 0;
      }
    }

    // Toccando terra si smette di volare, come in Minecraft
    if (inVolo && aTerra.current) {
      volo.current = false;
      onVolo(false);
    }

    // Uscire dall'acqua: spinta verso l'alto quando nuoti contro la riva
    if (!inVolo && piediBagnati && urtoLaterale && (fz !== 0 || fx !== 0)) v.y = Math.max(v.y, 5);

    // Caduto nel vuoto? In creativa torni allo spawn (in sopravvivenza si muore, vedi sotto)
    if (p.y < -10 && !sopravvivenza) {
      p.set(...spawn);
      v.set(0, 0, 0);
    }

    camera.position.set(p.x, p.y + OCCHI, p.z);

    // Sott'acqua: nebbia blu e fitta
    const ey = camera.position.y;
    const cellaOcchi = mondo.get(Math.floor(p.x), Math.floor(ey), Math.floor(p.z));
    const sott =
      cellaOcchi === ACQUA &&
      (ey - Math.floor(ey) < ALTEZZA_ACQUA || mondo.get(Math.floor(p.x), Math.floor(ey) + 1, Math.floor(p.z)) === ACQUA);
    if (sott !== sottAcqua.current) {
      sottAcqua.current = sott;
      cielo.current.sottAcqua = sott; // il colore della nebbia lo decide il componente Cielo
      const nebbia = state.scene.fog as THREE.Fog | null;
      if (nebbia) {
        nebbia.near = sott ? 1 : NEBBIA_VICINA;
        nebbia.far = sott ? 16 : nebbiaLontana(impostazioni.vista);
      }
    }

    // Colpi dei mostri: danno e spinta (lo scoppio di un creeper ignora la pausa tra i colpi)
    let causaMostro: string | null = null;
    const colpi = colpiRicevuti.current;
    if (colpi.length > 0) {
      for (const c of colpi.splice(0)) {
        if (!sopravvivenza || morto.current) continue;
        if (!danneggia(salute.current, c.danno, performance.now(), c.forte)) continue;
        v.x += c.dx * c.spinta;
        v.z += c.dz * c.spinta;
        v.y = Math.max(v.y, c.forte ? 8 : 5);
        if (salute.current.vita <= 0) causaMostro = c.motivo;
      }
    }

    // Sopravvivenza: cadute, annegamento, rigenerazione
    if (sopravvivenza && !morto.current) {
      const causa = causaMostro ?? aggiornaSalute(salute.current, {
        y: p.y,
        aTerra: aTerra.current,
        inAcqua,
        testaSottAcqua: sott,
        ora: performance.now(),
        dt,
      });
      segnala();
      if (causa) {
        morto.current = true;
        scavo.current = null;
        tastoPremuto.current = null;
        onMorte(causa);
      }
    }

    // Effetto FOV quando corri, come in Minecraft
    const cam = camera as THREE.PerspectiveCamera;
    const fovObiettivo = impostazioni.fov + (corsa && Math.hypot(v.x, v.z) > 1 ? 10 : 0);
    if (Math.abs(cam.fov - fovObiettivo) > 0.05) {
      cam.fov = THREE.MathUtils.damp(cam.fov, fovObiettivo, 8, dt);
      cam.updateProjectionMatrix();
    }

    // Blocco guardato + contorno nero
    camera.getWorldDirection(sguardo);
    const colpo = lanciaRaggio(mondo, camera.position, sguardo, PORTATA);
    bersaglio.current = colpo;
    const c = contorno.current;
    c.visible = colpo !== null && attivo;
    if (colpo) c.position.set(colpo.x + 0.5, colpo.y + 0.5, colpo.z + 0.5);

    // Sopravvivenza: tenendo premuto il tasto sinistro il blocco guardato si rompe dopo il suo tempo di scavo,
    // che dipende dal piccone in mano
    if (sopravvivenza) {
      let progresso = 0;
      const mira = bersaglio.current;
      if (attivo && tastoPremuto.current === 0 && mira) {
        let sc = scavo.current;
        if (!sc || sc.x !== mira.x || sc.y !== mira.y || sc.z !== mira.z) {
          sc = scavo.current = { x: mira.x, y: mira.y, z: mira.z, t: 0, colpo: 0 }; // nuovo bersaglio: si riparte
        }
        const durata = tempoScavo(mondo.get(sc.x, sc.y, sc.z), tipoRef.current);
        if (durata !== Infinity) {
          sc.t += dt;
          const adesso = performance.now();
          if (adesso - sc.colpo > 250) {
            sc.colpo = adesso;
            oscillazione.current = adesso; // la mano dà un colpo ogni quarto di secondo
          }
          progresso = durata === 0 ? 1 : Math.min(1, sc.t / durata);
          if (sc.t >= durata) {
            rompi(sc.x, sc.y, sc.z);
            scavo.current = null;
            progresso = 0;
          }
        }
      } else scavo.current = null;
      const arrotondato = Math.round(progresso * 20) / 20;
      if (arrotondato !== ultimoProgresso.current) {
        ultimoProgresso.current = arrotondato;
        onProgresso(arrotondato);
      }
    }

    // Tenendo premuto il mouse scava/piazza in continuazione
    const tasto = tastoPremuto.current;
    if (tasto !== null && tasto !== 1 && !(sopravvivenza && tasto === 0) && performance.now() >= prossimaAzione.current) {
      if (!azione(tasto)) tastoPremuto.current = null;
      prossimaAzione.current = performance.now() + 250;
    }

    // I mostri devono sapere dove sei e se sei ancora vivo
    statoGiocatore.current.p.copy(p);
    statoGiocatore.current.vivo = !morto.current;

    // Multigiocatore: dice agli altri dove sei e dove guardi (10 volte al secondo)
    if (rete) {
      const ora = performance.now();
      if (ora - ultimoInvio.current >= 100) {
        ultimoInvio.current = ora;
        eulero.setFromQuaternion(camera.quaternion);
        rete.invia({
          t: "pos",
          x: Math.round(p.x * 100) / 100,
          y: Math.round(p.y * 100) / 100,
          z: Math.round(p.z * 100) / 100,
          ry: Math.round(eulero.y * 1000) / 1000,
          rx: Math.round(eulero.x * 1000) / 1000,
        });
      }
    }

    // Coordinate in alto a sinistra (aggiornate ogni 10 frame per non pesare)
    if (++frameCoordinate.current % 10 === 0 && coordinate.current) {
      coordinate.current.textContent =
        `X ${Math.floor(p.x)}  Y ${Math.floor(p.y)}  Z ${Math.floor(p.z)}  ·  ${oraDelGiorno(cielo.current.tempo)}` +
        (sopravvivenza ? `  ·  Mostri ${mostri.current.size}${contaIntrappolati(mostri.current)}` : "");
    }
  });

  return (
    <>
      {/* Si entra in gioco solo cliccando la schermata di pausa (non l'inventario) */}
      <PointerLockControls
        selector="#avvia-gioco"
        pointerSpeed={impostazioni.sensibilita}
        onLock={onLock}
        onUnlock={onUnlock}
      />
      <lineSegments ref={contorno} visible={false}>
        <edgesGeometry args={[boxContorno]} />
        <lineBasicMaterial color="#000000" />
      </lineSegments>
    </>
  );
}

// Il blocco tenuto in mano, in basso a destra
function Mano({
  tipo,
  atlante,
  oscillazione,
}: {
  tipo: number;
  atlante: THREE.Texture;
  oscillazione: RefObject<number>;
}) {
  const { camera } = useThree();
  const gruppo = useRef<THREE.Group>(null!);
  const blocco = useRef<THREE.Mesh>(null!);
  const piatto = eOggetto(tipo); // bastoni e picconi si tengono come un disegno piatto, non come un cubo
  const geometria = useMemo(() => (eOggetto(tipo) ? geometriaOggetto(BLOCCHI[tipo].lato) : geometriaBlocco(tipo)), [tipo]);
  const materiale = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: atlante,
        vertexColors: true,
        alphaTest: 0.5,
        depthTest: false, // sempre visibile davanti al mondo
        depthWrite: false,
        fog: false,
      }),
    [atlante]
  );
  useEffect(() => () => geometria.dispose(), [geometria]);

  useFrame(() => {
    materiale.color.setScalar(0.3 + 0.7 * LUCE_GIORNO.value); // di notte anche il blocco in mano è più scuro
    gruppo.current.position.copy(camera.position);
    gruppo.current.quaternion.copy(camera.quaternion);
    const t = (performance.now() - oscillazione.current) / 250;
    const s = t >= 0 && t < 1 ? Math.sin(t * Math.PI) : 0;
    if (piatto) {
      // Il piccone si abbassa in avanti a ogni colpo, come in Minecraft
      blocco.current.position.set(0.5 - s * 0.1, -0.38 - s * 0.08, -0.75 - s * 0.15);
      blocco.current.rotation.set(-0.2 - s * 0.9, -0.55, 0.15);
    } else {
      blocco.current.position.set(0.55 - s * 0.15, -0.5 + s * 0.1, -0.9 - s * 0.2);
      blocco.current.rotation.set(0.3 - s * 0.7, 0.75, 0);
    }
  });

  return (
    <group ref={gruppo}>
      {/* scala x negativa: il disegno è specchiato, così il manico è verso il basso a destra */}
      <mesh
        ref={blocco}
        geometry={geometria}
        material={materiale}
        scale={piatto ? [-0.55, 0.55, 0.55] : 0.4}
        renderOrder={10}
      />
    </group>
  );
}

const AREA_NUVOLE = 400;
const modulo = (a: number, b: number) => ((a % b) + b) % b;

// Nuvole che ti seguono ovunque (si ripetono intorno a te) e scorrono col vento
function Nuvole() {
  const { camera } = useThree();
  const gruppo = useRef<THREE.Group>(null!);
  const vento = useRef(0);
  const nuvole = useMemo(() => {
    const r = mulberry32(99);
    return Array.from({ length: 40 }, () => ({
      x: r() * AREA_NUVOLE,
      z: r() * AREA_NUVOLE,
      w: 8 + Math.floor(r() * 16),
      d: 6 + Math.floor(r() * 12),
    }));
  }, []);
  const materiale = useMemo(
    () =>
      applicaCurvatura(new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.85, fog: false })),
    []
  );

  useFrame((_, delta) => {
    materiale.color.setScalar(LUCE_GIORNO.value); // nuvole grigie scure di notte
    vento.current += delta * 1.5;
    const { x: camX, z: camZ } = camera.position;
    gruppo.current.children.forEach((figlio, i) => {
      const n = nuvole[i];
      figlio.position.x = camX + modulo(n.x + vento.current - camX, AREA_NUVOLE) - AREA_NUVOLE / 2;
      figlio.position.z = camZ + modulo(n.z - camZ, AREA_NUVOLE) - AREA_NUVOLE / 2;
    });
  });

  return (
    <group ref={gruppo}>
      {nuvole.map((n, i) => (
        <mesh key={i} position-y={ALTEZZA + 10} material={materiale}>
          <boxGeometry args={[n.w, 2, n.d]} />
        </mesh>
      ))}
    </group>
  );
}

// ---------- CIELO: sole, luna, stelle, alba e tramonto ----------

type StatoCielo = { tempo: number; sottAcqua: boolean };

const DISTANZA_ASTRI = 300;
const RAGGIO_CUPOLA = 400;

// Colori del cielo (in alto e all'orizzonte) di giorno, di notte e al tramonto
const CIELO_GIORNO_ALTO = new THREE.Color("#5f9df2");
const CIELO_GIORNO_ORIZZONTE = new THREE.Color(COLORE_CIELO);
const CIELO_NOTTE_ALTO = new THREE.Color("#02030a");
const CIELO_NOTTE_ORIZZONTE = new THREE.Color("#0b1330");
const CIELO_TRAMONTO = new THREE.Color("#ff7a30");
const ACQUA_GIORNO = new THREE.Color(COLORE_SOTT_ACQUA);

// Ora del giorno in formato 24h (tempo 0 = 06:00)
function oraDelGiorno(tempo: number) {
  const minuti = Math.floor((((tempo * 24 + 6) % 24) + 24) % 24 * 60);
  return `${String(Math.floor(minuti / 60)).padStart(2, "0")}:${String(minuti % 60).padStart(2, "0")}`;
}

// Luna pixel-art 16x16 con i crateri
function texturaLuna() {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext("2d")!;
  const r = mulberry32(7);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const v = Math.floor(215 + r() * 25);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 8})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  ctx.fillStyle = "#9aa1ad";
  for (const [x, y, w, h] of [[3, 3, 3, 2], [9, 5, 4, 3], [4, 9, 2, 2], [10, 11, 3, 2], [7, 2, 1, 1], [2, 13, 2, 1]])
    ctx.fillRect(x, y, w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const VERTEX_CUPOLA = /* glsl */ `
  varying vec3 vDirezione;
  void main() {
    vDirezione = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Sfumatura dall'orizzonte allo zenit + bagliore arancione dal lato del sole
const FRAGMENT_CUPOLA = /* glsl */ `
  uniform vec3 uAlto;
  uniform vec3 uOrizzonte;
  uniform vec3 uTramonto;
  uniform vec3 uDirSole;
  uniform float uForzaTramonto;
  varying vec3 vDirezione;
  void main() {
    vec3 d = normalize(vDirezione);
    float h = d.y;
    vec3 colore = mix(uOrizzonte, uAlto, smoothstep(0.0, 0.5, h));
    colore = mix(uOrizzonte * 0.8, colore, smoothstep(-0.3, 0.0, h));
    float bagliore = pow(max(dot(d, uDirSole), 0.0), 5.0) * uForzaTramonto * (1.0 - smoothstep(0.0, 0.55, abs(h)));
    colore = mix(colore, uTramonto, clamp(bagliore, 0.0, 1.0));
    gl_FragColor = vec4(colore, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function Cielo({ cielo }: { cielo: RefObject<StatoCielo> }) {
  const { camera, scene } = useThree();
  const cupola = useRef<THREE.Mesh>(null!);
  const sole = useRef<THREE.Group>(null!);
  const luna = useRef<THREE.Mesh>(null!);
  const stelle = useRef<THREE.Points>(null!);

  const uniformi = useMemo(
    () => ({
      uAlto: { value: new THREE.Color() },
      uOrizzonte: { value: new THREE.Color() },
      uTramonto: { value: CIELO_TRAMONTO.clone() },
      uDirSole: { value: new THREE.Vector3() },
      uForzaTramonto: { value: 0 },
    }),
    []
  );
  const materialeStelle = useMemo(
    () =>
      new THREE.PointsMaterial({
        color: "#ffffff",
        size: 2,
        sizeAttenuation: false,
        transparent: true,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    []
  );
  const posizioniStelle = useMemo(() => {
    const r = mulberry32(42);
    const p = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      // Punto casuale uniforme su una sfera
      const u = r() * 2 - 1;
      const a = r() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      p.set([Math.cos(a) * s * 350, u * 350, Math.sin(a) * s * 350], i * 3);
    }
    return p;
  }, []);
  const texLuna = useMemo(() => texturaLuna(), []);
  const dirSole = useMemo(() => new THREE.Vector3(), []);
  const alto = useMemo(() => new THREE.Color(), []);
  const orizzonte = useMemo(() => new THREE.Color(), []);
  const coloreNebbia = useMemo(() => new THREE.Color(), []);

  useEffect(() => () => texLuna.dispose(), [texLuna]);

  useFrame((_, delta) => {
    const stato = cielo.current;
    // Il tempo scorre solo mentre giochi (si ferma nel menu di pausa)
    if (document.pointerLockElement) stato.tempo = (stato.tempo + Math.min(delta, 0.1) / DURATA_GIORNO) % 1;

    // Il sole gira da est (+X) a ovest (-X), un po' inclinato verso sud
    const angolo = stato.tempo * Math.PI * 2;
    dirSole.set(Math.cos(angolo), Math.sin(angolo), -0.3).normalize();
    const altezzaSole = dirSole.y;

    const giorno = THREE.MathUtils.smoothstep(altezzaSole, -0.12, 0.2); // 0 notte, 1 giorno
    const tramonto = Math.max(0, 1 - Math.abs(altezzaSole) / 0.28); // forte vicino all'orizzonte
    LUCE_GIORNO.value = 0.2 + 0.8 * giorno;

    alto.copy(CIELO_NOTTE_ALTO).lerp(CIELO_GIORNO_ALTO, giorno);
    orizzonte.copy(CIELO_NOTTE_ORIZZONTE).lerp(CIELO_GIORNO_ORIZZONTE, giorno).lerp(CIELO_TRAMONTO, tramonto * 0.55);
    uniformi.uAlto.value.copy(alto);
    uniformi.uOrizzonte.value.copy(orizzonte);
    uniformi.uDirSole.value.copy(dirSole);
    uniformi.uForzaTramonto.value = tramonto;

    // Nebbia: stesso colore dell'orizzonte, così il terreno lontano si fonde col cielo
    if (stato.sottAcqua) coloreNebbia.copy(ACQUA_GIORNO).multiplyScalar(0.25 + 0.75 * giorno);
    else coloreNebbia.copy(orizzonte);
    if (scene.fog) scene.fog.color.copy(coloreNebbia);
    if (scene.background instanceof THREE.Color) scene.background.copy(coloreNebbia);

    // Sott'acqua il cielo non si vede
    const visibile = !stato.sottAcqua;
    cupola.current.visible = visibile;
    sole.current.visible = visibile;
    luna.current.visible = visibile;
    stelle.current.visible = visibile && giorno < 0.95;

    cupola.current.position.copy(camera.position);
    sole.current.position.copy(camera.position).addScaledVector(dirSole, DISTANZA_ASTRI);
    sole.current.lookAt(camera.position);
    luna.current.position.copy(camera.position).addScaledVector(dirSole, -DISTANZA_ASTRI);
    luna.current.lookAt(camera.position);

    // Le stelle ruotano insieme al cielo e appaiono quando fa buio
    stelle.current.position.copy(camera.position);
    stelle.current.rotation.set(-0.29, 0, angolo);
    materialeStelle.opacity = Math.pow(1 - giorno, 2);
  });

  return (
    <>
      <mesh ref={cupola} renderOrder={-3} frustumCulled={false}>
        <sphereGeometry args={[RAGGIO_CUPOLA, 32, 16]} />
        <shaderMaterial
          uniforms={uniformi}
          vertexShader={VERTEX_CUPOLA}
          fragmentShader={FRAGMENT_CUPOLA}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      <points ref={stelle} material={materialeStelle} renderOrder={-2} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[posizioniStelle, 3]} />
        </bufferGeometry>
      </points>

      {/* Sole quadrato con un alone, come in Minecraft */}
      <group ref={sole}>
        <mesh renderOrder={-2}>
          <planeGeometry args={[30, 30]} />
          <meshBasicMaterial color="#fff2a8" fog={false} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh renderOrder={-1}>
          <planeGeometry args={[70, 70]} />
          <meshBasicMaterial
            color="#ffd27a"
            transparent
            opacity={0.25}
            fog={false}
            depthWrite={false}
            toneMapped={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>

      <mesh ref={luna} renderOrder={-2}>
        <planeGeometry args={[22, 22]} />
        <meshBasicMaterial map={texLuna} fog={false} depthWrite={false} toneMapped={false} />
      </mesh>
    </>
  );
}

// ---------- ALTRI GIOCATORI (multigiocatore) ----------

type Remoto = GiocatoreRete & {
  visto: boolean; // ha già inviato almeno una posizione
  px: number; // posizione mostrata (si avvicina a quella ricevuta)
  py: number;
  pz: number;
  pry: number;
  fase: number; // ciclo di camminata
};

const nuovoRemoto = (g: GiocatoreRete, visto: boolean): Remoto => ({
  ...g,
  nome: g.nome.slice(0, 16),
  visto,
  px: g.x,
  py: g.y,
  pz: g.z,
  pry: numeroValido(g.ry) ? g.ry : 0,
  fase: 0,
});

// Un colore diverso per ogni giocatore (per la maglia)
const coloreMaglia = (id: number) => new THREE.Color().setHSL((id * 0.318) % 1, 0.6, 0.45);

function texturaNome(nome: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 48;
  const ctx = canvas.getContext("2d")!;
  ctx.font = "bold 28px monospace";
  const larghezza = Math.min(240, ctx.measureText(nome).width + 20);
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.fillRect((256 - larghezza) / 2, 6, larghezza, 36);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(nome, 128, 25, 230);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Omino stile Minecraft: testa, corpo, braccia e gambe che oscillano quando cammina
function Avatar({ id, remoti }: { id: number; remoti: RefObject<Map<number, Remoto>> }) {
  const { camera } = useThree();
  const radice = useRef<THREE.Group>(null!);
  const testa = useRef<THREE.Group>(null!);
  const bracciaS = useRef<THREE.Group>(null!);
  const bracciaD = useRef<THREE.Group>(null!);
  const gambaS = useRef<THREE.Group>(null!);
  const gambaD = useRef<THREE.Group>(null!);

  const nome = remoti.current.get(id)?.nome ?? "";
  const nomeTex = useMemo(() => texturaNome(nome), [nome]);
  useEffect(() => () => nomeTex.dispose(), [nomeTex]);

  // Materiali con il colore di base: ogni frame si scurisce di notte
  const materiali = useMemo(() => {
    const crea = (c: THREE.ColorRepresentation) => ({ mat: new THREE.MeshBasicMaterial({ color: c }), base: new THREE.Color(c) });
    return { pelle: crea("#d9a577"), maglia: crea(coloreMaglia(id)), pantaloni: crea("#2f3a8f"), capelli: crea("#4a3320"), occhi: crea("#1b1b1b") };
  }, [id]);
  useEffect(() => () => Object.values(materiali).forEach((m) => m.mat.dispose()), [materiali]);

  useFrame((_, delta) => {
    const r = remoti.current.get(id);
    const g = radice.current;
    if (!r || !r.visto) {
      g.visible = false;
      return;
    }
    g.visible = true;
    const dt = Math.min(delta, 0.1);
    const prima = { x: r.px, z: r.pz };
    r.px = THREE.MathUtils.damp(r.px, r.x, 12, dt);
    r.py = THREE.MathUtils.damp(r.py, r.y, 12, dt);
    r.pz = THREE.MathUtils.damp(r.pz, r.z, 12, dt);
    // Gira per il lato più corto
    const diff = Math.atan2(Math.sin(r.ry - r.pry), Math.cos(r.ry - r.pry));
    r.pry += diff * Math.min(1, dt * 12);

    // Velocità orizzontale -> ampiezza dell'oscillazione degli arti
    const velocita = Math.hypot(r.px - prima.x, r.pz - prima.z) / Math.max(dt, 0.001);
    const ampiezza = Math.min(1, velocita / 4);
    r.fase += dt * (4 + velocita * 1.6);
    const oscilla = Math.sin(r.fase) * 0.9 * ampiezza;
    gambaS.current.rotation.x = oscilla;
    gambaD.current.rotation.x = -oscilla;
    bracciaS.current.rotation.x = -oscilla;
    bracciaD.current.rotation.x = oscilla;

    // Anche gli altri giocatori seguono la curvatura del pianeta (sono fuori dallo shader)
    const dx = r.px - camera.position.x;
    const dz = r.pz - camera.position.z;
    g.position.set(r.px, r.py - (dx * dx + dz * dz) * CURVATURA, r.pz);
    g.rotation.y = r.pry;
    testa.current.rotation.x = THREE.MathUtils.clamp(r.rx, -1.4, 1.4);

    const luce = 0.3 + 0.7 * LUCE_GIORNO.value;
    for (const { mat, base } of Object.values(materiali)) mat.color.copy(base).multiplyScalar(luce);
  });

  const pelle = materiali.pelle.mat;
  // Il lato "davanti" dell'omino è -Z, come la direzione in cui guarda la telecamera
  return (
    <group ref={radice} visible={false}>
      <group ref={gambaS} position={[-0.125, 0.7, 0]}>
        <mesh position={[0, -0.35, 0]} material={materiali.pantaloni.mat}>
          <boxGeometry args={[0.25, 0.7, 0.25]} />
        </mesh>
      </group>
      <group ref={gambaD} position={[0.125, 0.7, 0]}>
        <mesh position={[0, -0.35, 0]} material={materiali.pantaloni.mat}>
          <boxGeometry args={[0.25, 0.7, 0.25]} />
        </mesh>
      </group>
      <mesh position={[0, 1.025, 0]} material={materiali.maglia.mat}>
        <boxGeometry args={[0.5, 0.65, 0.25]} />
      </mesh>
      <group ref={bracciaS} position={[-0.35, 1.3, 0]}>
        <mesh position={[0, -0.28, 0]} material={materiali.maglia.mat}>
          <boxGeometry args={[0.2, 0.6, 0.2]} />
        </mesh>
        <mesh position={[0, -0.6, 0]} material={pelle}>
          <boxGeometry args={[0.2, 0.1, 0.2]} />
        </mesh>
      </group>
      <group ref={bracciaD} position={[0.35, 1.3, 0]}>
        <mesh position={[0, -0.28, 0]} material={materiali.maglia.mat}>
          <boxGeometry args={[0.2, 0.6, 0.2]} />
        </mesh>
        <mesh position={[0, -0.6, 0]} material={pelle}>
          <boxGeometry args={[0.2, 0.1, 0.2]} />
        </mesh>
      </group>
      <group ref={testa} position={[0, 1.35, 0]}>
        <mesh position={[0, 0.225, 0]} material={pelle}>
          <boxGeometry args={[0.45, 0.45, 0.45]} />
        </mesh>
        <mesh position={[0, 0.43, 0.0]} material={materiali.capelli.mat}>
          <boxGeometry args={[0.47, 0.1, 0.47]} />
        </mesh>
        {[-0.1, 0.1].map((x) => (
          <mesh key={x} position={[x, 0.24, -0.228]} material={materiali.occhi.mat}>
            <boxGeometry args={[0.08, 0.06, 0.02]} />
          </mesh>
        ))}
      </group>
      <sprite position={[0, 2.25, 0]} scale={[1.7, 0.32, 1]} renderOrder={20}>
        <spriteMaterial map={nomeTex} transparent depthTest={false} />
      </sprite>
    </group>
  );
}

function AltriGiocatori({ ids, remoti }: { ids: number[]; remoti: RefObject<Map<number, Remoto>> }) {
  return (
    <>
      {ids.map((id) => (
        <Avatar key={id} id={id} remoti={remoti} />
      ))}
    </>
  );
}

// ---------- MOSTRI: gestione e aspetto ----------

// Un colpo ricevuto da un mostro, da applicare al giocatore nel suo prossimo passo
type ColpoRicevuto = { danno: number; dx: number; dz: number; spinta: number; forte: boolean; motivo: string };
// Dove si trova il giocatore, per i mostri
type StatoGiocatore = { p: THREE.Vector3; vivo: boolean };

// Pelle a chiazze (texture 8x8 con pixel netti), una per zombie e una per creeper
function texturaPelle(base: [number, number, number], seme: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const ctx = canvas.getContext("2d")!;
  const r = mulberry32(seme);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const f = 0.75 + r() * 0.4;
      ctx.fillStyle = `rgb(${base[0] * f},${base[1] * f},${base[2] * f})`;
      ctx.fillRect(x, y, 1, 1);
    }
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BIANCO = new THREE.Color("#ffffff");
const ROSSO_FERITA = new THREE.Color("#ff3030");
const ARANCIO_FUOCO = new THREE.Color("#ff8a20");

// Un mostro disegnato: legge ogni fotogramma la posizione e lo stato dal suo oggetto Mostro
function MostroVisivo({ id, tipo, mostri }: { id: number; tipo: TipoMostro; mostri: RefObject<Map<number, Mostro>> }) {
  const { camera } = useThree();
  const radice = useRef<THREE.Group>(null!);
  const corpo = useRef<THREE.Group>(null!);
  const gambe = [useRef<THREE.Group>(null!), useRef<THREE.Group>(null!), useRef<THREE.Group>(null!), useRef<THREE.Group>(null!)];
  const zampe = useRef<(THREE.Group | null)[]>([]); // le 8 zampe del ragno

  // Materiali: colore di base e colore mostrato (scurito al buio, rosso se ferito, bianco se sta per esplodere)
  const materiali = useMemo(() => {
    const crea = (colore: THREE.ColorRepresentation, mappa?: THREE.Texture) => ({
      mat: new THREE.MeshBasicMaterial({ color: colore, map: mappa ?? null }),
      base: new THREE.Color(colore),
    });
    if (tipo === "creeper") {
      const pelle = texturaPelle([90, 175, 70], 11);
      return { pelle: crea("#ffffff", pelle), scuro: crea("#0d1a0b"), maglia: crea("#ffffff", pelle), pantaloni: crea("#ffffff", pelle) };
    }
    if (tipo === "ragno") {
      const pelle = texturaPelle([52, 44, 40], 37);
      // "scuro" qui sono gli occhi rossi; gli occhi brillano anche al buio (vedi sotto)
      return { pelle: crea("#ffffff", pelle), scuro: crea("#d01818"), maglia: crea("#ffffff", pelle), pantaloni: crea("#2a2220") };
    }
    const pelle = texturaPelle([82, 140, 62], 23);
    return { pelle: crea("#ffffff", pelle), scuro: crea("#1a1a1a"), maglia: crea("#2aa3a3"), pantaloni: crea("#3b3f9e") };
  }, [tipo]);
  useEffect(
    () => () => {
      for (const { mat } of Object.values(materiali)) {
        mat.map?.dispose();
        mat.dispose();
      }
    },
    [materiali]
  );

  useFrame(() => {
    const mo = mostri.current.get(id);
    const g = radice.current;
    if (!mo) {
      g.visible = false;
      return;
    }
    g.visible = true;
    const dx = mo.p.x - camera.position.x;
    const dz = mo.p.z - camera.position.z;
    g.position.set(mo.p.x, mo.p.y - (dx * dx + dz * dz) * CURVATURA, mo.p.z); // anche i mostri seguono la curvatura
    g.rotation.y = mo.yaw;

    const oscilla = Math.sin(mo.fase) * 0.7;
    if (mo.tipo === "ragno") {
      // le 8 zampe si muovono a coppie alterne, avanti e indietro
      zampe.current.forEach((z, i) => {
        if (z) z.rotation.y = (i % 2 === 0 ? 1 : -1) * Math.sin(mo.fase * 1.6 + (i >> 1)) * 0.35;
      });
    }
    gambe.forEach((gamba, i) => {
      if (gamba.current) gamba.current.rotation.x = i % 2 === 0 ? oscilla : -oscilla;
    });

    // Creeper con la miccia accesa: si gonfia e lampeggia di bianco
    const miccia = mo.tipo === "creeper" ? mo.miccia / MICCIA_CREEPER : 0;
    corpo.current.scale.setScalar(1 + miccia * 0.18);
    const ora = performance.now();
    const lampeggia = miccia > 0 && Math.sin(ora / (60 - miccia * 35)) > 0;
    const ferito = ora - mo.ferito < 300;
    const fuoco = mo.brucia && Math.sin(ora / 70) > -0.2;
    for (const { mat, base } of Object.values(materiali)) {
      const occhiRagno = mo.tipo === "ragno" && mat === materiali.scuro.mat;
      mat.color.copy(base).multiplyScalar(occhiRagno ? 1 : mo.luce);
      if (fuoco) mat.color.lerp(ARANCIO_FUOCO, 0.45);
      if (ferito) mat.color.lerp(ROSSO_FERITA, 0.6);
      if (lampeggia) mat.color.lerp(BIANCO, 0.75);
    }
  });

  const { pelle, scuro, maglia, pantaloni } = materiali;
  // Il davanti è -Z, come la direzione in cui guarda la telecamera
  if (tipo === "ragno") {
    return (
      <group ref={radice} visible={false}>
        <group ref={corpo}>
          {/* addome dietro, torace in mezzo, testa davanti con gli occhi rossi */}
          <mesh position={[0, 0.5, 0.45]} material={pelle.mat}>
            <boxGeometry args={[0.75, 0.55, 0.75]} />
          </mesh>
          <mesh position={[0, 0.45, -0.05]} material={maglia.mat}>
            <boxGeometry args={[0.42, 0.38, 0.4]} />
          </mesh>
          <group position={[0, 0.45, -0.45]}>
            <mesh material={pelle.mat}>
              <boxGeometry args={[0.5, 0.45, 0.45]} />
            </mesh>
            {[
              [-0.14, 0.08],
              [0.14, 0.08],
              [-0.07, -0.04],
              [0.07, -0.04],
            ].map(([x, y], i) => (
              <mesh key={i} position={[x, y, -0.228]} material={scuro.mat}>
                <boxGeometry args={[0.07, 0.06, 0.01]} />
              </mesh>
            ))}
          </group>
          {/* 8 zampe, 4 per lato, piegate verso il basso */}
          {[0, 1, 2, 3].flatMap((k) =>
            [-1, 1].map((lato) => (
              <group
                key={`${k}${lato}`}
                ref={(g) => {
                  zampe.current[k * 2 + (lato > 0 ? 1 : 0)] = g;
                }}
                position={[lato * 0.2, 0.45, -0.2 + k * 0.13]}
              >
                <mesh position={[lato * 0.42, -0.12, 0]} rotation-z={lato * -0.45} material={pantaloni.mat}>
                  <boxGeometry args={[0.85, 0.08, 0.08]} />
                </mesh>
              </group>
            ))
          )}
        </group>
      </group>
    );
  }
  if (tipo === "creeper") {
    return (
      <group ref={radice} visible={false}>
        <group ref={corpo}>
          {[
            [-0.13, -0.13],
            [0.13, -0.13],
            [0.13, 0.13],
            [-0.13, 0.13],
          ].map(([x, z], i) => (
            <group key={i} ref={gambe[i]} position={[x, 0.38, z * 1.4]}>
              <mesh position={[0, -0.19, 0]} material={pelle.mat}>
                <boxGeometry args={[0.25, 0.38, 0.25]} />
              </mesh>
            </group>
          ))}
          <mesh position={[0, 0.83, 0]} material={pelle.mat}>
            <boxGeometry args={[0.5, 0.9, 0.26]} />
          </mesh>
          <group position={[0, 1.27, 0]}>
            <mesh position={[0, 0.25, 0]} material={pelle.mat}>
              <boxGeometry args={[0.5, 0.5, 0.5]} />
            </mesh>
            {/* La faccia triste del creeper: occhi e bocca */}
            {[
              [-0.125, 0.32, 0.12, 0.12],
              [0.125, 0.32, 0.12, 0.12],
              [0, 0.2, 0.12, 0.12],
              [-0.06, 0.1, 0.06, 0.14],
              [0.06, 0.1, 0.06, 0.14],
            ].map(([x, y, w, h], i) => (
              <mesh key={i} position={[x, y, -0.252]} material={scuro.mat}>
                <boxGeometry args={[w, h, 0.01]} />
              </mesh>
            ))}
          </group>
        </group>
      </group>
    );
  }
  return (
    <group ref={radice} visible={false}>
      <group ref={corpo}>
        {[-0.125, 0.125].map((x, i) => (
          <group key={x} ref={gambe[i]} position={[x, 0.7, 0]}>
            <mesh position={[0, -0.35, 0]} material={pantaloni.mat}>
              <boxGeometry args={[0.25, 0.7, 0.25]} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 1.025, 0]} material={maglia.mat}>
          <boxGeometry args={[0.5, 0.65, 0.25]} />
        </mesh>
        {/* Braccia tese in avanti, come gli zombie di Minecraft */}
        {[-0.35, 0.35].map((x) => (
          <group key={x} position={[x, 1.28, 0]} rotation-x={Math.PI / 2}>
            <mesh position={[0, -0.3, 0]} material={maglia.mat}>
              <boxGeometry args={[0.2, 0.4, 0.2]} />
            </mesh>
            <mesh position={[0, -0.58, 0]} material={pelle.mat}>
              <boxGeometry args={[0.2, 0.18, 0.2]} />
            </mesh>
          </group>
        ))}
        <group position={[0, 1.35, 0]}>
          <mesh position={[0, 0.25, 0]} material={pelle.mat}>
            <boxGeometry args={[0.5, 0.5, 0.5]} />
          </mesh>
          {[-0.11, 0.11].map((x) => (
            <mesh key={x} position={[x, 0.27, -0.252]} material={scuro.mat}>
              <boxGeometry args={[0.1, 0.06, 0.01]} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

// Lampi delle esplosioni: una sfera bianca che si allarga e svanisce
const DURATA_LAMPO_MS = 450;
function Lampi({ lampi }: { lampi: RefObject<{ p: THREE.Vector3; t: number }[]> }) {
  const sfere = [useRef<THREE.Mesh>(null!), useRef<THREE.Mesh>(null!), useRef<THREE.Mesh>(null!)];
  const materiali = useMemo(
    () => [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: "#fff6d8", transparent: true, depthWrite: false, fog: false })),
    []
  );
  useEffect(() => () => materiali.forEach((m) => m.dispose()), [materiali]);
  useFrame(() => {
    const ora = performance.now();
    lampi.current = lampi.current.filter((l) => ora - l.t < DURATA_LAMPO_MS).slice(-3);
    sfere.forEach((s, i) => {
      const l = lampi.current[i];
      s.current.visible = !!l;
      if (!l) return;
      const k = (ora - l.t) / DURATA_LAMPO_MS;
      s.current.position.copy(l.p);
      s.current.scale.setScalar(0.5 + k * 5);
      materiali[i].opacity = 0.9 * (1 - k);
    });
  });
  return (
    <>
      {sfere.map((s, i) => (
        <mesh key={i} ref={s} visible={false} material={materiali[i]} renderOrder={5}>
          <sphereGeometry args={[1, 16, 10]} />
        </mesh>
      ))}
    </>
  );
}

// Fa comparire, muovere, attaccare ed esplodere i mostri (solo in sopravvivenza)
function Mostri({
  mondo,
  mostri,
  statoGiocatore,
  colpiRicevuti,
  modifica,
  oggettiATerra,
}: {
  mondo: Mondo;
  mostri: RefObject<Map<number, Mostro>>;
  statoGiocatore: RefObject<StatoGiocatore>;
  colpiRicevuti: RefObject<ColpoRicevuto[]>;
  modifica: (x: number, y: number, z: number, tipo: number) => void;
  oggettiATerra: RefObject<Map<number, OggettoATerra>>;
}) {
  const [visibili, setVisibili] = useState<{ id: number; tipo: TipoMostro }[]>([]);
  const firma = useRef("");
  const prossimaComparsa = useRef(0);
  const lampi = useRef<{ p: THREE.Vector3; t: number }[]>([]);
  const [rnd] = useState(() => mulberry32((Math.random() * 1e9) | 0));

  useFrame((_, delta) => {
    if (!document.pointerLockElement) return; // in pausa e nell'inventario anche i mostri si fermano
    const dt = Math.min(delta, 0.05);
    const ora = performance.now();
    const g = statoGiocatore.current;
    const mappa = mostri.current;
    const giorno = THREE.MathUtils.clamp((LUCE_GIORNO.value - 0.2) / 0.8, 0, 1);

    // Muore: lascia il suo cibo per terra (non lo fa se è solo sparito perché lontano)
    const muore = (mo: Mostro) => {
      mappa.delete(mo.id);
      const aTerra = oggettiATerra.current;
      for (const o of ciboDelMostro(mo, ora, rnd)) if (aTerra.size < MAX_OGGETTI_A_TERRA) aTerra.set(o.id, o);
    };

    // Nuovi mostri: un tentativo ogni secondo e mezzo, finché quelli liberi non sono 8
    // (quelli intrappolati non contano: altrimenti con 8 in trappola non ne arriverebbero più)
    let liberi = 0;
    for (const mo of mappa.values()) if (!mo.intrappolato) liberi++;
    if (g.vivo && ora >= prossimaComparsa.current && liberi < MOSTRI_MAX) {
      prossimaComparsa.current = ora + 1500;
      const posto = trovaPostoMostro(mondo, g.p, giorno < 0.3, rnd);
      if (posto) {
        const caso = rnd();
        const mo = nuovoMostro(caso < 0.45 ? "zombie" : caso < 0.75 ? "ragno" : "creeper", ...posto);
        mappa.set(mo.id, mo);
      }
    }

    const contesto: ContestoMostri = { mondo, giocatore: g.p, vivo: g.vivo, dt, ora, giorno, rnd };
    for (const mo of [...mappa.values()]) {
      // Ucciso (dal giocatore o da un'esplosione): muore per sempre e lascia il cibo
      if (mo.vita <= 0) {
        muore(mo);
        continue;
      }
      // Ogni 2 secondi controlla se è chiuso in una trappola
      if (ora >= mo.prossimoControlloTrappola) {
        mo.prossimoControlloTrappola = ora + 2000 + rnd() * 500;
        mo.intrappolato = eIntrappolato(mondo, mo);
      }
      // Lontano o caduto nel vuoto: sparisce, così ne possono arrivare altri. Quelli intrappolati restano.
      const distanza = mo.p.distanceTo(g.p);
      const lontano = distanza > DISTANZA_SPARIZIONE || (distanza > DISTANZA_SPARIZIONE_LENTA && rnd() < dt / SPARIZIONE_MEDIA_S);
      if ((lontano && !mo.intrappolato) || mo.p.y < -10) {
        mappa.delete(mo.id);
        continue;
      }
      const evento = aggiornaMostro(mo, contesto);
      if (evento?.tipo === "attacco") {
        colpiRicevuti.current.push({
          danno: evento.danno,
          dx: evento.dx,
          dz: evento.dz,
          spinta: 6,
          forte: false,
          motivo: mo.tipo === "ragno" ? "Sei stato ucciso da un ragno" : "Sei stato ucciso da uno zombie",
        });
      } else if (evento?.tipo === "esplosione") {
        mappa.delete(mo.id);
        const centro = mo.p.clone();
        for (const [x, y, z] of bloccoEsplosione(mondo, centro, rnd)) modifica(x, y, z, ARIA);
        lampi.current.push({ p: centro.clone().setY(centro.y + 0.8), t: ora });
        // Danno al giocatore e agli altri mostri vicini
        const corpo = g.p.clone().setY(g.p.y + 0.9);
        const d = corpo.distanceTo(centro.clone().setY(centro.y + 0.8));
        const danno = dannoEsplosione(d);
        if (danno > 0 && g.vivo) {
          const n = Math.hypot(g.p.x - centro.x, g.p.z - centro.z) || 1;
          colpiRicevuti.current.push({
            danno,
            dx: (g.p.x - centro.x) / n,
            dz: (g.p.z - centro.z) / n,
            spinta: 14 * (1 - d / 6),
            forte: true,
            motivo: "Sei saltato in aria per colpa di un creeper",
          });
        }
        for (const altro of mappa.values()) altro.vita -= dannoEsplosione(altro.p.distanceTo(centro));
      } else if (evento?.tipo === "morto") {
        muore(mo); // bruciato al sole
      }
    }

    // Aggiorna l'elenco dei mostri da disegnare solo quando cambia
    const nuova = [...mappa.keys()].join(",");
    if (nuova !== firma.current) {
      firma.current = nuova;
      setVisibili([...mappa.values()].map((m) => ({ id: m.id, tipo: m.tipo })));
    }
  });

  return (
    <>
      {visibili.map((m) => (
        <MostroVisivo key={m.id} id={m.id} tipo={m.tipo} mostri={mostri} />
      ))}
      <Lampi lampi={lampi} />
    </>
  );
}

// Oggetti per terra (il cibo dei mostri): cadono, galleggiano, girano su se stessi e
// si raccolgono passandoci vicino. Restano anche se muori, finché non li prendi (o per 5 minuti).
function OggettiATerra({
  mondo,
  oggetti,
  statoGiocatore,
  zaino,
  atlante,
}: {
  mondo: Mondo;
  oggetti: RefObject<Map<number, OggettoATerra>>;
  statoGiocatore: RefObject<StatoGiocatore>;
  zaino: Zaino;
  atlante: THREE.Texture;
}) {
  const { camera } = useThree();
  const [visibili, setVisibili] = useState<{ id: number; tipo: number }[]>([]);
  const firma = useRef("");
  const mesh = useRef(new Map<number, THREE.Mesh>());
  const materiale = useMemo(
    () => new THREE.MeshBasicMaterial({ map: atlante, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true }),
    [atlante]
  );
  const geometrie = useMemo(() => new Map<number, THREE.BufferGeometry>(), []);
  const geometria = (tipo: number) => {
    let g = geometrie.get(tipo);
    if (!g) geometrie.set(tipo, (g = geometriaOggetto(BLOCCHI[tipo].lato)));
    return g;
  };
  useEffect(
    () => () => {
      materiale.dispose();
      for (const g of geometrie.values()) g.dispose();
    },
    [materiale, geometrie]
  );

  useFrame((_, delta) => {
    const mappa = oggetti.current;
    const ora = performance.now();
    const g = statoGiocatore.current;
    if (document.pointerLockElement) {
      const dt = Math.min(delta, 0.05);
      for (const o of [...mappa.values()]) {
        if (ora - o.nato > DURATA_OGGETTO_MS || o.p.y < -10) {
          mappa.delete(o.id);
          continue;
        }
        aggiornaOggettoATerra(o, mondo, dt);
        if (g.vivo && daRaccogliere(o, g.p, ora)) {
          zaino.raccogli(o.tipo);
          mappa.delete(o.id);
        }
      }
    }

    materiale.color.setScalar(0.35 + 0.65 * LUCE_GIORNO.value);
    for (const [id, m] of mesh.current) {
      const o = mappa.get(id);
      if (!o) continue;
      const dx = o.p.x - camera.position.x;
      const dz = o.p.z - camera.position.z;
      m.position.set(o.p.x, o.p.y + 0.25 + Math.sin(ora / 400 + id) * 0.06 - (dx * dx + dz * dz) * CURVATURA, o.p.z);
      m.rotation.y = ora / 700 + id;
    }

    const nuova = [...mappa.keys()].join(",");
    if (nuova !== firma.current) {
      firma.current = nuova;
      setVisibili([...mappa.values()].map((o) => ({ id: o.id, tipo: o.tipo })));
    }
  });

  return (
    <>
      {visibili.map((o) => (
        <mesh
          key={o.id}
          ref={(m) => {
            if (m) mesh.current.set(o.id, m);
            else mesh.current.delete(o.id);
          }}
          geometry={geometria(o.tipo)}
          material={materiale}
          scale={0.35}
        />
      ))}
    </>
  );
}

// Applica i blocchi cambiati ricevuti dalla rete (x, y, z, tipo...) ignorando i valori non validi.
// Restituisce, per ogni blocco, [x, z, tipo vecchio, tipo nuovo] per aggiornare la grafica.
function applicaModifiche(m: Mondo, l: number[]) {
  const cambiati: [number, number, number, number][] = [];
  for (let i = 0; i + 3 < l.length; i += 4) {
    const x = l[i];
    const y = l[i + 1];
    const z = l[i + 2];
    const t = l[i + 3];
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z) || !Number.isInteger(t)) continue;
    if (!m.dentro(x, y, z) || t < 0 || t > 255 || (t !== ARIA && (!BLOCCHI[t] || BLOCCHI[t].oggetto))) continue;
    const vecchio = m.get(x, y, z);
    m.set(x, y, z, t);
    cambiati.push([x, z, vecchio, t]);
  }
  return cambiati;
}

function Gioco({
  avvio,
  tipoInMano,
  onPick,
  onLock,
  onUnlock,
  onVolo,
  coordinate,
  onOnline,
  onAvviso,
  zaino,
  rinascita,
  onSalute,
  onMorte,
  onProgresso,
}: {
  avvio: Avvio;
  tipoInMano: number;
  onPick: (tipo: number) => void;
  onLock: () => void;
  onUnlock: () => void;
  onVolo: (attivo: boolean) => void;
  coordinate: RefObject<HTMLParagraphElement | null>;
  onOnline: (nomi: string[]) => void;
  onAvviso: (testo: string) => void;
  zaino: Zaino;
  rinascita: number;
  onSalute: (vita: number, aria: number) => void;
  onMorte: (causa: string) => void;
  onProgresso: (progresso: number) => void;
}) {
  const { rete, benvenuto, impostazioni } = avvio;
  const [mondo] = useState(() => {
    const m = new Mondo(avvio.seme);
    // In multigiocatore partiamo dal mondo com'è adesso (blocchi già piazzati o scavati da altri)
    if (benvenuto) applicaModifiche(m, benvenuto.modifiche);
    return m;
  });
  const sporchi = useRef<ChunkDaRifare>(new Map());
  const oscillazione = useRef(0);
  const cielo = useRef<StatoCielo>({ tempo: avvio.tempo, sottAcqua: false });
  const remoti = useRef(new Map<number, Remoto>());
  // Mostri (solo in sopravvivenza), colpi che danno al giocatore e posizione del giocatore per inseguirlo
  const mostri = useRef(new Map<number, Mostro>());
  const colpiRicevuti = useRef<ColpoRicevuto[]>([]);
  const statoGiocatore = useRef<StatoGiocatore>({ p: new THREE.Vector3(), vivo: true });
  // Cibo e altri oggetti lasciati per terra
  const oggettiATerra = useRef(new Map<number, OggettoATerra>());
  // Rinascendo il mondo resta com'è: i mostri uccisi restano morti, quelli intrappolati restano
  // in trappola e il cibo per terra resta dov'era. Si annullano solo i colpi non ancora arrivati.
  useEffect(() => {
    colpiRicevuti.current = [];
  }, [rinascita]);
  const [idRemoti, setIdRemoti] = useState<number[]>([]);

  const atlante = useMemo(() => {
    const t = new THREE.CanvasTexture(disegnaAtlante());
    t.magFilter = THREE.NearestFilter; // pixel netti, stile Minecraft
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);

  const materiale = useMemo(
    () => applicaCurvatura(new THREE.MeshBasicMaterial({ map: atlante, vertexColors: true, alphaTest: 0.5 }), true),
    [atlante]
  );

  // Acqua semitrasparente, visibile anche da sotto la superficie
  const materialeAcqua = useMemo(
    () =>
      applicaCurvatura(
        new THREE.MeshBasicMaterial({
          map: atlante,
          vertexColors: true,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
        true
      ),
    [atlante]
  );

  const spawn = useMemo(() => trovaSpawn(mondo, avvio.luogo), [mondo, avvio.luogo]);

  // Quanto è grande l'area da ricostruire dopo aver cambiato un blocco: se ci sono torce vicine
  // (o ne hai appena tolta/messa una) la luce cambia fino a 15 blocchi di distanza;
  // altrimenti bastano 2 blocchi (facce, ombre, luce del cielo)
  const raggioAggiornamento = useCallback(
    (x: number, z: number, vecchio: number, nuovo: number) => {
      if (EMISSIONE[vecchio] || EMISSIONE[nuovo]) return MARGINE_LUCE;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++)
          if (mondo.chunk((x >> 4) + dx, (z >> 4) + dz).luci.size > 0) return MARGINE_LUCE;
      return RAGGIO_LUCE;
    },
    [mondo]
  );

  // Segna da ricostruire i chunk intorno ai blocchi cambiati
  const segnaSporchi = useCallback((punti: [number, number][], raggio: number) => {
    for (const [bx, bz] of punti) {
      for (let cz = (bz - raggio) >> 4; cz <= (bz + raggio) >> 4; cz++) {
        for (let cx = (bx - raggio) >> 4; cx <= (bx + raggio) >> 4; cx++) {
          sporchi.current.set(chiaveChunk(cx, cz), [cx, cz]);
        }
      }
    }
  }, []);

  // Blocchi cambiati da un altro giocatore
  const applicaRemoti = useCallback(
    (l: number[]) => {
      for (const [x, z, vecchio, nuovo] of applicaModifiche(mondo, l)) {
        segnaSporchi([[x, z]], raggioAggiornamento(x, z, vecchio, nuovo));
      }
    },
    [mondo, segnaSporchi, raggioAggiornamento]
  );

  // Messaggi dal server: chi entra, chi esce, dove sono gli altri, blocchi cambiati
  useEffect(() => {
    if (!rete || !benvenuto) return;
    const mappa = remoti.current;
    const aggiorna = () => {
      setIdRemoti([...mappa.keys()]);
      onOnline([rete.nome, ...[...mappa.values()].map((r) => r.nome)]);
    };

    mappa.clear();
    for (const g of benvenuto.giocatori) {
      if (g.id !== rete.id) mappa.set(g.id, nuovoRemoto({ ...g, ry: g.ry ?? 0, rx: g.rx ?? 0 }, true));
    }
    aggiorna();

    rete.ascolta((m) => {
      if (m.t === "entrato" && numeroValido(m.id) && m.id !== rete.id && typeof m.nome === "string") {
        mappa.set(m.id, nuovoRemoto({ id: m.id, nome: m.nome, x: 0, y: 0, z: 0, ry: 0, rx: 0 }, false));
        aggiorna();
        onAvviso(`${m.nome.slice(0, 16)} è entrato nel mondo`);
      } else if (m.t === "uscito" && numeroValido(m.id)) {
        const r = mappa.get(m.id);
        if (mappa.delete(m.id)) {
          aggiorna();
          onAvviso(`${(r?.nome ?? "Un giocatore").slice(0, 16)} è uscito dal mondo`);
        }
      } else if (m.t === "pos") {
        const r = mappa.get(m.id);
        if (r && numeroValido(m.x) && numeroValido(m.y) && numeroValido(m.z)) {
          r.x = m.x;
          r.y = m.y;
          r.z = m.z;
          r.ry = numeroValido(m.ry) ? m.ry : r.ry;
          r.rx = numeroValido(m.rx) ? m.rx : r.rx;
          if (!r.visto) {
            r.visto = true;
            r.px = r.x; // la prima volta compare direttamente al suo posto
            r.py = r.y;
            r.pz = r.z;
            r.pry = r.ry;
          }
        }
      } else if (m.t === "blocchi" && Array.isArray(m.l)) {
        applicaRemoti(m.l.filter(numeroValido));
      }
    });
    return () => rete.ascolta(null);
  }, [rete, benvenuto, applicaRemoti, onOnline, onAvviso]);

  // Cambia un blocco e ricostruisce solo i chunk interessati
  const modifica = useCallback(
    (x: number, y: number, z: number, tipo: number) => {
      const cambiati: [number, number][] = [[x, z]];
      const lista = [x, y, z, tipo]; // quello che mandiamo agli altri giocatori
      const vecchio = mondo.get(x, y, z);
      mondo.set(x, y, z, tipo);

      // Se scavi accanto all'acqua, l'acqua riempie il buco (e si espande sotto il livello del mare)
      if (tipo === ARIA) {
        const vicinoAcqua = [
          [1, 0, 0],
          [-1, 0, 0],
          [0, 0, 1],
          [0, 0, -1],
          [0, 1, 0],
        ].some(([dx, dy, dz]) => mondo.get(x + dx, y + dy, z + dz) === ACQUA);

        if (vicinoAcqua) {
          mondo.set(x, y, z, ACQUA);
          lista[3] = ACQUA;
          if (y <= LIVELLO_MARE) {
            const coda: [number, number, number][] = [[x, y, z]];
            let riempiti = 0;
            while (coda.length > 0 && riempiti < MAX_FLUSSO) {
              const [cx, cy, cz] = coda.shift()!;
              for (const [dx, dy, dz] of DIREZIONI_FLUSSO) {
                const nx = cx + dx;
                const ny = cy + dy;
                const nz = cz + dz;
                if (ny > LIVELLO_MARE || !mondo.dentro(nx, ny, nz) || mondo.get(nx, ny, nz) !== ARIA) continue;
                mondo.set(nx, ny, nz, ACQUA);
                lista.push(nx, ny, nz, ACQUA);
                cambiati.push([nx, nz]);
                coda.push([nx, ny, nz]);
                riempiti++;
              }
            }
          }
        }
      }

      segnaSporchi(cambiati, raggioAggiornamento(x, z, vecchio, tipo));
      rete?.invia({ t: "blocchi", l: lista });
    },
    [mondo, rete, segnaSporchi, raggioAggiornamento]
  );

  return (
    <>
      <color attach="background" args={[COLORE_CIELO]} />
      <fog attach="fog" args={[COLORE_CIELO, NEBBIA_VICINA, nebbiaLontana(impostazioni.vista)]} />

      <Terreno
        mondo={mondo}
        sporchi={sporchi}
        materiale={materiale}
        materialeAcqua={materialeAcqua}
        vista={impostazioni.vista}
      />
      {rete && <AltriGiocatori ids={idRemoti} remoti={remoti} />}
      {avvio.modalita === "sopravvivenza" && (
        <>
          <Mostri
            mondo={mondo}
            mostri={mostri}
            statoGiocatore={statoGiocatore}
            colpiRicevuti={colpiRicevuti}
            modifica={modifica}
            oggettiATerra={oggettiATerra}
          />
          <OggettiATerra mondo={mondo} oggetti={oggettiATerra} statoGiocatore={statoGiocatore} zaino={zaino} atlante={atlante} />
        </>
      )}

      <Giocatore
        mondo={mondo}
        spawn={spawn}
        impostazioni={impostazioni}
        rete={rete}
        modalita={avvio.modalita}
        zaino={zaino}
        rinascita={rinascita}
        onSalute={onSalute}
        onMorte={onMorte}
        onProgresso={onProgresso}
        mostri={mostri}
        colpiRicevuti={colpiRicevuti}
        statoGiocatore={statoGiocatore}
        tipoInMano={tipoInMano}
        modifica={modifica}
        onPick={onPick}
        onLock={onLock}
        onUnlock={onUnlock}
        onVolo={onVolo}
        oscillazione={oscillazione}
        coordinate={coordinate}
        cielo={cielo}
      />
      {tipoInMano !== 0 && <Mano tipo={tipoInMano} atlante={atlante} oscillazione={oscillazione} />}
      <Nuvole />
      <Cielo cielo={cielo} />
    </>
  );
}

// =====================================================================
// 7. INTERFACCIA (hotbar, mirino, menu di pausa)
// =====================================================================

const LATO_ICONA = 64;

// Disegna l'icona di un oggetto come in Minecraft: i blocchi come cubetti 3D visti
// dall'alto (sopra chiaro, fronte medio, lato scuro), torce/fiori/porte come disegni piatti
function disegnaIcona(atlante: HTMLCanvasElement, tipo: number) {
  const canvas = document.createElement("canvas");
  canvas.width = LATO_ICONA;
  canvas.height = LATO_ICONA;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const def = BLOCCHI[tipo];
  const tessera = (tile: number, dx: number, dy: number, w: number, h: number) =>
    ctx.drawImage(atlante, tile * 16, 0, 16, 16, dx, dy, w, h);

  if (def.forma === "porta") {
    tessera(T.PORTA_SOPRA, 18, 4, 28, 28);
    tessera(T.PORTA_SOTTO, 18, 32, 28, 28);
    return canvas.toDataURL();
  }
  if (def.forma || def.oggetto) {
    tessera(def.icona ?? def.lato, 4, 4, 56, 56);
    return canvas.toDataURL();
  }

  // Le tre facce visibili del cubo: [texture, trasformazione (a, b, c, d, e, f), ombra]
  const k = 28 / 16;
  const facce: [number, number[], number][] = [
    [def.sopra, [k, k / 2, -k, k / 2, 32, 4], 0],
    [def.fronte ?? def.lato, [k, k / 2, 0, k, 4, 18], 0.22],
    [def.lato, [k, -k / 2, 0, k, 32, 32], 0.42],
  ];
  if (tipo === ACQUA) ctx.globalAlpha = 0.8;
  for (const [tile, [a, b, c, d, e, f], ombra] of facce) {
    ctx.setTransform(a, b, c, d, e, f);
    // Disegna leggermente più grande per non lasciare fessure tra le facce
    ctx.drawImage(atlante, tile * 16, 0, 16, 16, -0.15, -0.15, 16.3, 16.3);
    if (ombra > 0) {
      ctx.globalCompositeOperation = "source-atop"; // scurisce solo i pixel della faccia
      ctx.fillStyle = `rgba(0, 0, 0, ${ombra})`;
      ctx.fillRect(0, 0, 16, 16);
      ctx.globalCompositeOperation = "source-over";
    }
  }
  return canvas.toDataURL();
}

function Icona({ tipo, icone, grande = false }: { tipo: number; icone: Record<number, string>; grande?: boolean }) {
  const src = icone[tipo];
  if (!src) return <span className={grande ? "w-10 h-10" : "w-9 h-9"} aria-hidden="true" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- immagine generata nel browser, non serve next/image
    <img
      src={src}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`${grande ? "w-10 h-10" : "w-9 h-9"} drop-shadow-[2px_2px_0_rgba(0,0,0,0.35)]`}
      style={{ imageRendering: "pixelated" }}
    />
  );
}

// Righe di cuori (1 cuore = 2 punti di vita) o di bolle d'aria, con un testo per chi usa lo screen reader
const FORMA_CUORE = "M1 0h3v1h1v1h1V1h1V0h3v1h1v3H9v1H8v1H7v1H6v1H5V8H4V7H3V6H2V5H1V4H0V1h1z";
function Cuori({ vita }: { vita: number }) {
  return (
    <div className="flex gap-px" role="img" aria-label={`Salute: ${vita} su ${VITA_MAX}`}>
      {Array.from({ length: VITA_MAX / 2 }, (_, i) => {
        const pieno = vita >= (i + 1) * 2;
        const meta = !pieno && vita === i * 2 + 1;
        return (
          <svg key={i} viewBox="0 0 11 10" width="22" height="20" aria-hidden="true" shapeRendering="crispEdges">
            <path d={FORMA_CUORE} fill="#2b0a0a" transform="translate(0 0.5)" />
            <path d={FORMA_CUORE} fill="#4a1a1a" transform="translate(0.5 0.5) scale(0.9)" />
            {(pieno || meta) && (
              <path
                d={FORMA_CUORE}
                fill="#e02222"
                transform="translate(0.5 0.5) scale(0.9)"
                style={meta ? { clipPath: "inset(0 50% 0 0)" } : undefined}
              />
            )}
          </svg>
        );
      })}
    </div>
  );
}

function Bolle({ aria }: { aria: number }) {
  return (
    <div className="flex gap-0.5" role="img" aria-label={`Fiato: ${aria} su ${ARIA_SEC}`}>
      {Array.from({ length: ARIA_SEC }, (_, i) => (
        <svg key={i} viewBox="0 0 10 10" width="18" height="18" aria-hidden="true">
          <circle
            cx="5"
            cy="5"
            r="4"
            fill={i < aria ? "#7fd2ff" : "none"}
            stroke={i < aria ? "#eaf8ff" : "#7fd2ff"}
            strokeWidth="1"
            opacity={i < aria ? 1 : 0.35}
          />
        </svg>
      ))}
    </div>
  );
}

// Casella in stile Minecraft: grigia con il bordo scuro in alto a sinistra e chiaro in basso a destra
const CASELLA =
  "relative w-14 h-14 flex items-center justify-center bg-[#8b8b8b] shadow-[inset_2px_2px_0_#373737,inset_-2px_-2px_0_#ffffff] focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-300";

// Una partita (singola o multigiocatore): il mondo 3D e tutta l'interfaccia di gioco
function Partita({ avvio, onEsci }: { avvio: Avvio; onEsci: () => void }) {
  const { impostazioni, rete } = avvio;
  const sopravvivenza = avvio.modalita === "sopravvivenza";
  // In creativa la hotbar parte piena; in sopravvivenza parti a mani vuote (0 = slot vuoto)
  const [hotbar, setHotbar] = useState<number[]>(() => (sopravvivenza ? new Array(9).fill(0) : HOTBAR_INIZIALE));
  const [slot, setSlot] = useState(0);
  const [inGioco, setInGioco] = useState(false);
  const [icone, setIcone] = useState<Record<number, string>>({});
  const [nomeEvidenziato, setNomeEvidenziato] = useState<string | null>(null);

  // Sopravvivenza: zaino (quantità per oggetto), salute, scavo in corso, morte
  const [scorte, setScorte] = useState<Scorte>({});
  const scorteRef = useRef<Scorte>({}); // copia sempre aggiornata, per le azioni che non possono aspettare il render
  const [vita, setVita] = useState(VITA_MAX);
  const [aria, setAria] = useState(ARIA_SEC);
  const [progresso, setProgresso] = useState(0);
  const [lampo, setLampo] = useState(false); // lampo rosso quando ti fai male
  const [morte, setMorte] = useState<string | null>(null); // motivo della morte, se sei morto
  const morteRef = useRef(false);
  const [rinascita, setRinascita] = useState(0);
  const vitaPrecedente = useRef(VITA_MAX);

  // Aggiunge o toglie oggetti dallo zaino. Gli oggetti nuovi vanno nel primo slot libero della hotbar,
  // quelli finiti ne escono.
  const modificaScorte = useCallback((delta: [number, number][]) => {
    const nuove = { ...scorteRef.current };
    for (const [tipo, d] of delta) {
      const n = (nuove[tipo] ?? 0) + d;
      if (n > 0) nuove[tipo] = n;
      else delete nuove[tipo];
    }
    scorteRef.current = nuove;
    setScorte(nuove);
    setHotbar((h) => {
      let r = h.map((t) => (t && !(t in nuove) ? 0 : t));
      for (const [tipo, d] of delta) {
        const libero = r.indexOf(0);
        if (d > 0 && tipo in nuove && !r.includes(tipo) && libero >= 0) r = r.map((t, j) => (j === libero ? tipo : t));
      }
      return r;
    });
  }, []);

  const zaino = useMemo<Zaino>(
    () => ({
      raccogli: (tipo) => modificaScorte([[tipo, 1]]),
      consuma: (tipo) => {
        if ((scorteRef.current[tipo] ?? 0) <= 0) return false;
        modificaScorte([[tipo, -1]]);
        return true;
      },
    }),
    [modificaScorte]
  );

  const fabbrica = useCallback(
    (r: Ricetta) => {
      if (!puoiFabbricare(scorteRef.current, r)) return;
      modificaScorte([...r.ingredienti.map(([t, n]): [number, number] => [t, -n]), [r.risultato, r.quantita]]);
    },
    [modificaScorte]
  );

  // Le icone usano le stesse texture del mondo; si disegnano una volta sola all'avvio
  useEffect(() => {
    const atlante = disegnaAtlante();
    const nuove: Record<number, string> = {};
    for (const id of Object.keys(BLOCCHI).map(Number)) if (baseDi(id) === id) nuove[id] = disegnaIcona(atlante, id);
    setIcone(nuove);
  }, []);

  const [inventario, setInventario] = useState(false);
  const inventarioRef = useRef(false);
  useEffect(() => {
    inventarioRef.current = inventario;
  }, [inventario]);

  // Torna in gioco: simula il click sulla schermata di pausa, che blocca il mouse
  const riprendi = useCallback(() => {
    setInventario(false);
    document.getElementById("avvia-gioco")?.click();
  }, []);

  // Tasti 1-9 e rotella del mouse per scegliere lo slot, E per l'inventario
  useEffect(() => {
    const tasti = (e: KeyboardEvent) => {
      if (e.key === "Alt") e.preventDefault(); // evita che Alt apra il menu del browser
      if (e.code === "KeyQ" && !e.repeat) {
        if (morteRef.current) return;
        if (document.pointerLockElement) {
          setInventario(true);
          document.exitPointerLock();
        } else if (inventarioRef.current) riprendi();
        return;
      }
      if (e.code === "Escape" && inventarioRef.current) setInventario(false);
      const n = Number(e.key);
      if (n >= 1 && n <= 9) setSlot(n - 1);
    };
    const rotella = (e: WheelEvent) => {
      if (!document.pointerLockElement) return;
      setSlot((s) => (s + (e.deltaY > 0 ? 1 : -1) + 9) % 9);
    };
    window.addEventListener("keydown", tasti);
    window.addEventListener("wheel", rotella);
    return () => {
      window.removeEventListener("keydown", tasti);
      window.removeEventListener("wheel", rotella);
    };
  }, [riprendi]);

  const [volo, setVolo] = useState(false);
  const onLock = useCallback(() => setInGioco(true), []);
  const onUnlock = useCallback(() => setInGioco(false), []);
  const onVolo = useCallback((attivo: boolean) => setVolo(attivo), []);
  const coordinate = useRef<HTMLParagraphElement>(null);

  // Multigiocatore: chi è online, avvisi di entrata/uscita, connessione persa
  const [online, setOnline] = useState<string[]>([]);
  const [avvisi, setAvvisi] = useState<{ id: number; testo: string }[]>([]);
  const [persa, setPersa] = useState(false);
  const contaAvvisi = useRef(0);
  const onOnline = useCallback((nomi: string[]) => setOnline(nomi), []);
  const onAvviso = useCallback((testo: string) => {
    const id = ++contaAvvisi.current;
    setAvvisi((a) => [...a.slice(-3), { id, testo }]);
    setTimeout(() => setAvvisi((a) => a.filter((x) => x.id !== id)), 4500);
  }, []);
  useEffect(() => {
    if (!rete) return;
    return rete.quandoChiusa(() => {
      setPersa(true);
      document.exitPointerLock();
    });
  }, [rete]);

  // Salute dal giocatore: aggiorna i cuori e fa lampeggiare lo schermo quando ne perdi
  const onSalute = useCallback((v: number, a: number) => {
    if (v < vitaPrecedente.current) {
      setLampo(true);
      setTimeout(() => setLampo(false), 300);
    }
    vitaPrecedente.current = v;
    setVita(v);
    setAria(a);
  }, []);
  const onMorte = useCallback((causa: string) => {
    morteRef.current = true;
    setMorte(causa);
    setInventario(false);
    document.exitPointerLock();
  }, []);

  // "Rinasci": si perde tutto quello che si aveva e si riparte dallo spawn
  const rinasci = useCallback(() => {
    scorteRef.current = {};
    setScorte({});
    setHotbar(new Array(9).fill(0));
    setSlot(0);
    morteRef.current = false;
    setMorte(null);
    vitaPrecedente.current = VITA_MAX;
    setVita(VITA_MAX);
    setAria(ARIA_SEC);
    setProgresso(0);
    setRinascita((n) => n + 1);
    document.getElementById("avvia-gioco")?.click(); // rientra subito in gioco
  }, []);

  // Click centrale: seleziona il blocco guardato (o lo mette nello slot attuale).
  // In sopravvivenza funziona solo con quello che hai nello zaino.
  const onPick = useCallback(
    (tipo: number) => {
      if (tipo === ARIA || BLOCCHI[tipo].indistruttibile) return;
      if (sopravvivenza && (scorteRef.current[tipo] ?? 0) <= 0) return;
      const i = hotbar.indexOf(tipo);
      if (i >= 0) setSlot(i);
      else setHotbar((h) => h.map((t, j) => (j === slot ? tipo : t)));
    },
    [hotbar, slot, sopravvivenza]
  );

  // Dall'inventario: mette un oggetto nello slot scelto (in sopravvivenza lo sposta, senza doppioni)
  const assegna = useCallback(
    (tipo: number) => {
      setHotbar((h) => h.map((t, j) => (j === slot ? tipo : sopravvivenza && t === tipo ? 0 : t)));
    },
    [slot, sopravvivenza]
  );

  const tipoInMano = hotbar[slot];

  return (
    <div
      className="relative w-full h-screen select-none overflow-hidden bg-black"
      onContextMenu={(e) => e.preventDefault()}
    >
      <KeyboardControls map={mappaTasti}>
        <Canvas dpr={[1, 2]} camera={{ fov: impostazioni.fov, near: 0.05, far: 500 }}>
          <Gioco
            avvio={avvio}
            tipoInMano={tipoInMano}
            onPick={onPick}
            onLock={onLock}
            onUnlock={onUnlock}
            onVolo={onVolo}
            coordinate={coordinate}
            onOnline={onOnline}
            onAvviso={onAvviso}
            zaino={zaino}
            rinascita={rinascita}
            onSalute={onSalute}
            onMorte={onMorte}
            onProgresso={setProgresso}
          />
        </Canvas>
      </KeyboardControls>

      {/* Lampo rosso quando ti fai male */}
      {sopravvivenza && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-[15] pointer-events-none bg-red-600 transition-opacity duration-300"
          style={{ opacity: lampo ? 0.35 : 0 }}
        />
      )}

      {/* Coordinate (come la schermata F3 di Minecraft) */}
      {impostazioni.coordinate && (
        <p
          ref={coordinate}
          className="absolute top-4 left-4 z-10 pointer-events-none bg-black/40 text-white font-mono text-sm px-2 py-1"
        />
      )}

      {/* Giocatori online e avvisi (solo multigiocatore) */}
      {rete && (
        <div className="absolute top-4 right-4 z-10 pointer-events-none text-right font-mono text-sm text-white space-y-1">
          <p className="bg-black/40 px-2 py-1 inline-block" aria-label="Giocatori online">
            Online ({online.length}): {online.join(", ")}
          </p>
          <ul aria-live="polite" className="space-y-1">
            {avvisi.map((a) => (
              <li key={a.id}>
                <span className="bg-black/50 px-2 py-0.5 inline-block">{a.testo}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Mirino */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10" aria-hidden="true">
        <div className="w-5 h-5 relative mix-blend-difference">
          <div className="absolute top-1/2 left-0 w-full h-0.5 bg-white -translate-y-1/2" />
          <div className="absolute left-1/2 top-0 h-full w-0.5 bg-white -translate-x-1/2" />
        </div>
      </div>

      {/* Avanzamento dello scavo (sopravvivenza) */}
      {sopravvivenza && progresso > 0 && (
        <div
          role="progressbar"
          aria-label="Scavo"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progresso * 100)}
          className="absolute left-1/2 top-[calc(50%+26px)] -translate-x-1/2 z-10 w-20 h-2 bg-black/60 border border-black pointer-events-none"
        >
          <div className="h-full bg-white" style={{ width: `${progresso * 100}%` }} />
        </div>
      )}

      {/* Indicatore volo */}
      {volo && (
        <p
          className="absolute top-4 left-1/2 -translate-x-1/2 z-10 pointer-events-none bg-black/50 text-white font-mono text-sm px-3 py-1"
          aria-live="polite"
        >
          ✈ Volo attivo · Spazio sali · Shift scendi · F per atterrare
        </p>
      )}

      {/* Hotbar */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2 pointer-events-none">
        <p className="text-white text-sm font-mono font-bold drop-shadow-[2px_2px_0_rgba(0,0,0,0.8)] min-h-5">
          {tipoInMano ? nomeOggetto(tipoInMano) : ""}
        </p>
        {/* Cuori e bolle d'aria (le bolle compaiono solo quando manca il fiato) */}
        {sopravvivenza && (
          <div className="flex justify-between items-end w-full px-0.5">
            <Cuori vita={vita} />
            {aria < ARIA_SEC && <Bolle aria={aria} />}
          </div>
        )}
        <ul className="flex bg-black/50 border-2 border-neutral-900 p-0.5" aria-label="Hotbar">
          {hotbar.map((tipo, i) => (
            <li
              key={i}
              aria-label={`Slot ${i + 1}: ${nomeOggetto(tipo)}${sopravvivenza && tipo ? `, ${scorte[tipo] ?? 0}` : ""}`}
              aria-current={i === slot}
              className={`relative w-12 h-12 flex items-center justify-center border-2 ${
                i === slot ? "border-white bg-white/20" : "border-neutral-500/60"
              }`}
            >
              <Icona tipo={tipo} icone={icone} />
              {sopravvivenza ? (
                <>
                  <span className="absolute top-0 left-0.5 text-[9px] text-neutral-300 font-mono">{i + 1}</span>
                  {tipo !== 0 && (
                    <span className="absolute bottom-0 right-0.5 text-[11px] font-bold text-white font-mono drop-shadow-[1px_1px_0_#000]">
                      {scorte[tipo] ?? 0}
                    </span>
                  )}
                </>
              ) : (
                <span className="absolute bottom-0 right-1 text-[10px] text-white font-mono">{i + 1}</span>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Inventario (tasto Q): clicca un oggetto per metterlo nello slot selezionato */}
      {inventario && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60" role="dialog" aria-label="Inventario">
          <div className="bg-[#c6c6c6] p-4 font-mono text-[#3f3f3f] rounded-sm shadow-[inset_-4px_-4px_0_#555555,inset_4px_4px_0_#ffffff,0_0_0_3px_#000000] max-w-[95vw] max-h-[95vh] overflow-auto">
            <div className="flex justify-between items-baseline mb-2 gap-4">
              <h2 className="font-bold">Inventario</h2>
              {/* Nome dell'oggetto sotto il mouse, come il tooltip di Minecraft */}
              <p className="text-sm min-h-5 bg-[#100010]/90 text-white px-2 empty:invisible" aria-live="polite">
                {nomeEvidenziato ?? ""}
              </p>
            </div>
            {sopravvivenza ? (
              <>
                <h3 className="font-bold mb-1 text-sm">Zaino · clicca un oggetto per metterlo nello slot</h3>
                {Object.keys(scorte).length === 0 ? (
                  <p className="text-sm py-3">
                    Lo zaino è vuoto. Tieni premuto il tasto sinistro su un albero per prendere il legno.
                  </p>
                ) : (
                  <ul className="grid grid-cols-6 sm:grid-cols-8 gap-0.5" aria-label="Zaino">
                    {Object.entries(scorte).map(([id, quantita]) => {
                      const tipo = Number(id);
                      return (
                        <li key={tipo}>
                          <button
                            type="button"
                            title={`${nomeOggetto(tipo)} (${quantita})`}
                            aria-label={`${nomeOggetto(tipo)}, ${quantita}: metti nello slot ${slot + 1}`}
                            onClick={() => assegna(tipo)}
                            onMouseEnter={() => setNomeEvidenziato(`${nomeOggetto(tipo)} ×${quantita}`)}
                            onMouseLeave={() => setNomeEvidenziato(null)}
                            onFocus={() => setNomeEvidenziato(`${nomeOggetto(tipo)} ×${quantita}`)}
                            onBlur={() => setNomeEvidenziato(null)}
                            className={`${CASELLA} hover:bg-[#a8a8a8]`}
                          >
                            <Icona tipo={tipo} icone={icone} grande />
                            <span className="absolute bottom-0.5 right-1 text-[12px] font-bold text-white drop-shadow-[1px_1px_0_#3f3f3f]">
                              {quantita}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <h3 className="font-bold mt-4 mb-1 text-sm">Fabbricazione</h3>
                <p className="text-xs mb-1">
                  Tronco → assi → bastoni → piccone di legno. Tieni il piccone in mano per scavare la roccia: senza, la
                  pietra non lascia niente.
                </p>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1" aria-label="Ricette">
                  {RICETTE.map((r) => {
                    const possibile = puoiFabbricare(scorte, r);
                    const testo = r.ingredienti.map(([t, n]) => `${n} ${nomeOggetto(t)}`).join(" + ");
                    return (
                      <li key={r.risultato}>
                        <button
                          type="button"
                          disabled={!possibile}
                          onClick={() => fabbrica(r)}
                          aria-label={`Fabbrica ${r.quantita} ${nomeOggetto(r.risultato)} con ${testo}${possibile ? "" : " (ingredienti mancanti)"}`}
                          className="w-full flex items-center gap-2 text-left px-2 py-1 bg-[#8b8b8b] shadow-[inset_2px_2px_0_#373737,inset_-2px_-2px_0_#ffffff] hover:bg-[#a8a8a8] disabled:opacity-50 disabled:hover:bg-[#8b8b8b] disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-300"
                        >
                          <Icona tipo={r.risultato} icone={icone} />
                          <span className="text-xs leading-tight">
                            <b>
                              {nomeOggetto(r.risultato)} ×{r.quantita}
                            </b>
                            <br />
                            {testo}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <ul className="grid grid-cols-6 sm:grid-cols-8 gap-0.5" aria-label="Oggetti">
                {INVENTARIO.map((tipo) => (
                  <li key={tipo}>
                    <button
                      type="button"
                      title={BLOCCHI[tipo].nome}
                      aria-label={`${BLOCCHI[tipo].nome}: metti nello slot ${slot + 1}`}
                      onClick={() => assegna(tipo)}
                      onMouseEnter={() => setNomeEvidenziato(BLOCCHI[tipo].nome)}
                      onMouseLeave={() => setNomeEvidenziato(null)}
                      onFocus={() => setNomeEvidenziato(BLOCCHI[tipo].nome)}
                      onBlur={() => setNomeEvidenziato(null)}
                      className={`${CASELLA} hover:bg-[#a8a8a8]`}
                    >
                      <Icona tipo={tipo} icone={icone} grande />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <h3 className="font-bold mt-4 mb-1 text-sm">Hotbar · clicca lo slot da riempire</h3>
            <ul className="flex gap-0.5" aria-label="Slot della hotbar">
              {hotbar.map((tipo, i) => (
                <li key={i}>
                  <button
                    type="button"
                    title={nomeOggetto(tipo)}
                    aria-label={`Slot ${i + 1}: ${nomeOggetto(tipo)}`}
                    aria-pressed={i === slot}
                    onClick={() => setSlot(i)}
                    onMouseEnter={() => setNomeEvidenziato(tipo ? nomeOggetto(tipo) : null)}
                    onMouseLeave={() => setNomeEvidenziato(null)}
                    className={`${CASELLA} ${i === slot ? "outline-3 outline-white -outline-offset-1 z-10" : "hover:bg-[#a8a8a8]"}`}
                  >
                    <Icona tipo={tipo} icone={icone} grande />
                    <span className="absolute bottom-0.5 right-1 text-[11px] font-bold text-white drop-shadow-[1px_1px_0_#3f3f3f]">
                      {sopravvivenza && tipo ? (scorte[tipo] ?? 0) : i + 1}
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            <div className="flex justify-between items-center mt-4 gap-4">
              <p className="text-sm">
                Slot {slot + 1}: <b>{nomeOggetto(hotbar[slot])}</b>
              </p>
              <button
                type="button"
                onClick={riprendi}
                className="bg-neutral-600 text-white border-2 border-neutral-900 px-4 py-2 hover:bg-neutral-500 focus:outline-none focus:ring-2 focus:ring-yellow-400"
              >
                Torna al gioco (Q)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Menu iniziale / pausa: sempre montato (il blocco del mouse è collegato a questo elemento) */}
      <div
        id="avvia-gioco"
        className={`absolute inset-0 z-20 flex items-center justify-center bg-black/60 cursor-pointer ${
          inGioco || inventario || morte ? "hidden" : ""
        }`}
      >
          <div className="text-center text-white font-mono space-y-4 px-6">
            <h1 className="text-5xl font-bold tracking-wider text-neutral-100 drop-shadow-[4px_4px_0_#3f3f46]">
              ABDULCRAFT
            </h1>
            <p className="inline-block bg-neutral-700 border-2 border-neutral-900 px-8 py-3 text-lg shadow-[inset_-2px_-4px_0_#27272a,inset_2px_2px_0_#a1a1aa]">
              Clicca per giocare
            </p>
            <p className="text-sm text-yellow-200">Modalità {MODALITA[avvio.modalita].nome}</p>
            {rete && <p className="text-sm text-green-300">Connesso come {rete.nome} · gli altri ti vedono già nel mondo</p>}
            <ul className="text-sm text-neutral-300 space-y-1 pt-2">
              <li>W A S D: muoviti · Spazio: salta / nuota · Shift: corri</li>
              {sopravvivenza ? (
                <>
                  <li>Tieni premuto il click sinistro: scava e raccogli · Click destro: piazza dallo zaino</li>
                  <li>1-9 o rotella: cambia slot · Q: zaino e fabbricazione (legno → assi → bastoni → picconi) · ESC: pausa</li>
                  <li>La pietra si scava solo con un piccone · Cadere da più di 3 blocchi fa male · Sott&apos;acqua hai 10 secondi di fiato</li>
                  <li>Di notte e nelle grotte arrivano zombie e creeper: colpiscili col click sinistro (col piccone fai più danno) · Vicino alle torce non compaiono</li>
                  <li>Di giorno al sole i mostri bruciano · Morendo lasciano carne marcia: raccoglila e mangiala col click destro · Se li chiudi in trappola restano lì, anche se muori</li>
                </>
              ) : (
                <>
                  <li>F o doppio Spazio: vola (Spazio sali, Shift scendi)</li>
                  <li>Click sinistro o Alt + Click: scava · Click destro: piazza · Click centrale: prendi blocco</li>
                  <li>1-9 o rotella: cambia blocco · Q: inventario (torce, porte, picconi...) · ESC: pausa</li>
                </>
              )}
              <li>Click destro su una porta: apri / chiudi · Torce e pietra luminosa fanno luce</li>
              <li className="text-neutral-400">Un giorno dura 20 minuti: il sole tramonta, arrivano la luna e le stelle</li>
              <li className="text-neutral-400">Mondo infinito fino a ±30.000.000 blocchi · l&apos;orizzonte si curva come su un pianeta</li>
            </ul>
          </div>
      </div>

      {/* Torna al menu: fuori dalla schermata di pausa, che altrimenti catturerebbe il click per rientrare in gioco */}
      {!inGioco && !inventario && !persa && !morte && (
        <button
          type="button"
          onClick={onEsci}
          className={`${PULSANTE} absolute bottom-32 left-1/2 -translate-x-1/2 z-30 w-72`}
        >
          {rete ? "Esci dal server" : "Esci al menu principale"}
        </button>
      )}

      {/* Sei morto (sopravvivenza) */}
      {morte && (
        <div className="absolute inset-0 z-[35] flex items-center justify-center bg-red-950/80" role="alertdialog" aria-label="Sei morto">
          <div className="text-center text-white font-mono space-y-4 px-6">
            <h2 className="text-5xl font-bold drop-shadow-[4px_4px_0_#450a0a]">Sei morto!</h2>
            <p className="text-lg">{morte}</p>
            <p className="text-sm text-red-200">Rinascendo perdi tutto quello che avevi nello zaino.</p>
            <div className="flex flex-col gap-3 pt-2 items-center">
              <button type="button" onClick={rinasci} className={`${PULSANTE} w-72`} autoFocus>
                Rinasci
              </button>
              <button type="button" onClick={onEsci} className={`${PULSANTE} w-72`}>
                {rete ? "Esci dal server" : "Esci al menu principale"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Il server si è spento o la connessione è caduta */}
      {persa && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80" role="alertdialog" aria-label="Connessione persa">
          <div className="text-center text-white font-mono space-y-4 px-6">
            <h2 className="text-3xl font-bold">Connessione persa</h2>
            <p className="text-neutral-300">Il server non risponde più. Le tue modifiche non vengono più condivise.</p>
            <button type="button" onClick={onEsci} className={`${PULSANTE} w-80 max-w-full mx-auto`}>
              Torna al menu principale
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// =====================================================================
// 8. MENU PRINCIPALE (giocatore singolo, multigiocatore, impostazioni)
// =====================================================================

// Pulsante e campi in stile Minecraft
const PULSANTE =
  "flex items-center justify-center bg-[#6f6f6f] text-white font-mono text-lg py-2 px-4 shadow-[inset_-3px_-3px_0_#3b3b3b,inset_3px_3px_0_#a7a7a7,0_0_0_2px_#000000] hover:bg-[#5b6fb8] focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-300 disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-[#6f6f6f]";
const CAMPO =
  "w-full bg-black text-white font-mono px-3 py-2 border-2 border-[#8b8b8b] focus:outline-none focus:border-white focus-visible:ring-2 focus-visible:ring-yellow-300";
const ETICHETTA = "block text-sm text-neutral-300 mb-1";

const CHIAVE_SALVATAGGIO = "mc3d-impostazioni-v1";
const CHIAVE_MONDI = "mc3d-mondi-salvati-v1";

type Schermata = "principale" | "singolo" | "multi" | "impostazioni" | "carica";

type Salvataggio = { impostazioni: Impostazioni; opzioni: OpzioniMondo; indirizzo: string | null };

type MondoSalvato = {
  id: string;
  nome: string;
  seme: number;
  modalita: Modalita;
  luogo: Luogo;
  ora: OraInizio;
  dataCreazione: number;
  ultimoAccesso: number;
};

// Legge i mondi salvati
function leggiMondi(): MondoSalvato[] {
  try {
    const grezzo = localStorage.getItem(CHIAVE_MONDI);
    if (!grezzo) return [];
    return JSON.parse(grezzo) as MondoSalvato[];
  } catch {
    return [];
  }
}

// Salva un mondo
function salvaMondo(mondo: MondoSalvato) {
  try {
    const mondi = leggiMondi();
    const index = mondi.findIndex(m => m.id === mondo.id);
    if (index >= 0) {
      mondi[index] = mondo;
    } else {
      mondi.push(mondo);
    }
    localStorage.setItem(CHIAVE_MONDI, JSON.stringify(mondi));
  } catch {
    // spazio esaurito
  }
}

// Elimina un mondo
function eliminaMondo(id: string) {
  try {
    const mondi = leggiMondi().filter(m => m.id !== id);
    localStorage.setItem(CHIAVE_MONDI, JSON.stringify(mondi));
  } catch {
    // errore
  }
}

// Legge le scelte salvate nel browser, controllando ogni valore (il contenuto può essere stato modificato)
function leggiSalvataggio(): Partial<Salvataggio> {
  try {
    const grezzo = localStorage.getItem(CHIAVE_SALVATAGGIO);
    if (!grezzo) return {};
    const s = JSON.parse(grezzo) as Record<string, Record<string, unknown> | string | undefined>;
    const i = (typeof s.impostazioni === "object" ? s.impostazioni : {}) as Record<string, unknown>;
    const o = (typeof s.opzioni === "object" ? s.opzioni : {}) as Record<string, unknown>;
    const P = IMPOSTAZIONI_PREDEFINITE;
    return {
      impostazioni: {
        nome: typeof i.nome === "string" && i.nome.trim() ? i.nome.slice(0, 16) : P.nome,
        vista: Math.round(limita(i.vista, LIMITI.vista, P.vista)),
        fov: Math.round(limita(i.fov, LIMITI.fov, P.fov)),
        sensibilita: limita(i.sensibilita, LIMITI.sensibilita, P.sensibilita),
        coordinate: typeof i.coordinate === "boolean" ? i.coordinate : P.coordinate,
      },
      opzioni: {
        seme: typeof o.seme === "string" ? o.seme.slice(0, 40) : "",
        ora: typeof o.ora === "string" && o.ora in ORE ? (o.ora as OraInizio) : "alba",
        luogo: typeof o.luogo === "string" && o.luogo in LUOGHI ? (o.luogo as Luogo) : "prato",
        modalita: o.modalita === "sopravvivenza" ? "sopravvivenza" : "creativa",
      },
      indirizzo: typeof s.indirizzo === "string" ? s.indirizzo.slice(0, 200) : null,
    };
  } catch {
    return {};
  }
}

function Menu({ onAvvia }: { onAvvia: (avvio: Avvio) => void }) {
  const [schermata, setSchermata] = useState<Schermata>("principale");
  const [impostazioni, setImpostazioni] = useState<Impostazioni>(IMPOSTAZIONI_PREDEFINITE);
  const [opzioni, setOpzioni] = useState<OpzioniMondo>(OPZIONI_PREDEFINITE);
  const [indirizzo, setIndirizzo] = useState("ws://localhost:8080");
  const [caricato, setCaricato] = useState(false);
  const [connessione, setConnessione] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [sfondo, setSfondo] = useState<string | null>(null);
  const [mondi, setMondi] = useState<MondoSalvato[]>([]);
  const [nomeMondo, setNomeMondo] = useState("");

  // Carica le scelte salvate e disegna lo sfondo di terra (stessa texture del gioco).
  // Va fatto dopo il primo disegno: il server non conosce il localStorage del browser, e leggerlo
  // durante il primo render darebbe una pagina diversa da quella generata sul server.
  /* eslint-disable react-hooks/set-state-in-effect -- lettura di dati del browser dopo l'idratazione */
  useEffect(() => {
    const s = leggiSalvataggio();
    if (s.impostazioni) setImpostazioni(s.impostazioni);
    if (s.opzioni) setOpzioni(s.opzioni);
    setIndirizzo(s.indirizzo ?? `ws://${window.location.hostname || "localhost"}:8080`);
    setMondi(leggiMondi());
    setCaricato(true);

    const tessera = document.createElement("canvas");
    tessera.width = tessera.height = 16;
    tessera.getContext("2d")!.drawImage(disegnaAtlante(), T.TERRA * 16, 0, 16, 16, 0, 0, 16, 16);
    setSfondo(tessera.toDataURL());
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Salva a ogni modifica (ma solo dopo aver caricato, per non sovrascrivere con i valori iniziali)
  useEffect(() => {
    if (!caricato) return;
    try {
      localStorage.setItem(CHIAVE_SALVATAGGIO, JSON.stringify({ impostazioni, opzioni, indirizzo }));
    } catch {
      // spazio esaurito o navigazione privata: le scelte valgono solo per questa sessione
    }
  }, [caricato, impostazioni, opzioni, indirizzo]);

  // ESC torna al menu principale
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => {
      if (e.code === "Escape" && !connessione) setSchermata("principale");
    };
    window.addEventListener("keydown", tasto);
    return () => window.removeEventListener("keydown", tasto);
  }, [connessione]);

  const nomeGiocatore = impostazioni.nome.trim() || IMPOSTAZIONI_PREDEFINITE.nome;
  const vai = (s: Schermata) => {
    setErrore(null);
    setSchermata(s);
  };

  const avviaSingolo = (e: React.FormEvent) => {
    e.preventDefault();
    const nomeFinale = nomeMondo.trim() || `Mondo ${mondi.length + 1}`;
    const seme = semeDaTesto(opzioni.seme);
    const mondo: MondoSalvato = {
      id: `${Date.now()}-${Math.random()}`,
      nome: nomeFinale,
      seme,
      modalita: opzioni.modalita,
      luogo: opzioni.luogo,
      ora: opzioni.ora,
      dataCreazione: Date.now(),
      ultimoAccesso: Date.now(),
    };
    salvaMondo(mondo);
    setMondi(leggiMondi());
    onAvvia({
      chiave: Date.now(),
      seme,
      tempo: ORE[opzioni.ora].tempo,
      luogo: opzioni.luogo,
      modalita: opzioni.modalita,
      impostazioni: { ...impostazioni, nome: nomeGiocatore },
      rete: null,
      benvenuto: null,
    });
  };

  const caricaMondo = (mondo: MondoSalvato) => {
    // Aggiorna ultimo accesso
    salvaMondo({ ...mondo, ultimoAccesso: Date.now() });
    setMondi(leggiMondi());
    onAvvia({
      chiave: Date.now(),
      seme: mondo.seme,
      tempo: ORE[mondo.ora].tempo,
      luogo: mondo.luogo,
      modalita: mondo.modalita,
      impostazioni: { ...impostazioni, nome: nomeGiocatore },
      rete: null,
      benvenuto: null,
    });
  };

  const rimuoviMondo = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm("Vuoi davvero eliminare questo mondo?")) {
      eliminaMondo(id);
      setMondi(leggiMondi());
    }
  };

  const entraNelServer = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnessione(true);
    setErrore(null);
    try {
      const { rete, benvenuto } = await connetti(indirizzo.trim(), nomeGiocatore, semeDaTesto(opzioni.seme), ORE[opzioni.ora].tempo);
      onAvvia({
        chiave: Date.now(),
        seme: benvenuto.seme, // il mondo lo decide il server
        tempo: benvenuto.tempo,
        luogo: opzioni.luogo,
        modalita: opzioni.modalita,
        impostazioni: { ...impostazioni, nome: nomeGiocatore },
        rete,
        benvenuto,
      });
    } catch (err) {
      setErrore(err instanceof Error ? err.message : "Connessione non riuscita");
      setConnessione(false);
    }
  };

  // Due carte tra cui scegliere (sono vere opzioni radio, quindi si usano anche con la tastiera)
  const campoModalita = (
    <fieldset>
      <legend className={ETICHETTA}>Modalità di gioco</legend>
      <div className="grid grid-cols-2 gap-3">
        {(Object.keys(MODALITA) as Modalita[]).map((m) => (
          <label
            key={m}
            className="flex flex-col gap-1 p-3 cursor-pointer bg-[#3a3a3a] border-2 border-[#8b8b8b] hover:bg-[#4a4a4a] has-[:checked]:bg-[#5b6fb8] has-[:checked]:border-white has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-yellow-300"
          >
            <input
              type="radio"
              name="modalita"
              value={m}
              className="sr-only"
              checked={opzioni.modalita === m}
              onChange={() => setOpzioni({ ...opzioni, modalita: m })}
            />
            <span className="font-bold">{MODALITA[m].nome}</span>
            <span className="text-xs text-neutral-200 leading-snug">{MODALITA[m].descrizione}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );

  const campoOpzioni = (
    <>
      <div>
        <label htmlFor="ora" className={ETICHETTA}>
          Ora d&apos;inizio
        </label>
        <select
          id="ora"
          className={CAMPO}
          value={opzioni.ora}
          onChange={(e) => setOpzioni({ ...opzioni, ora: e.target.value as OraInizio })}
        >
          {(Object.keys(ORE) as OraInizio[]).map((k) => (
            <option key={k} value={k}>
              {ORE[k].nome}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="luogo" className={ETICHETTA}>
          Dove inizi
        </label>
        <select
          id="luogo"
          className={CAMPO}
          value={opzioni.luogo}
          onChange={(e) => setOpzioni({ ...opzioni, luogo: e.target.value as Luogo })}
        >
          {(Object.keys(LUOGHI) as Luogo[]).map((k) => (
            <option key={k} value={k}>
              {LUOGHI[k]}
            </option>
          ))}
        </select>
      </div>
    </>
  );

  const campoSeme = (
    <div>
      <label htmlFor="seme" className={ETICHETTA}>
        Seme del mondo
      </label>
      <input
        id="seme"
        type="text"
        maxLength={40}
        autoComplete="off"
        className={CAMPO}
        placeholder="Vuoto = mondo casuale"
        value={opzioni.seme}
        onChange={(e) => setOpzioni({ ...opzioni, seme: e.target.value })}
      />
      <p className="text-xs text-neutral-400 mt-1">Lo stesso seme crea sempre lo stesso mondo. Puoi scrivere un numero o una parola.</p>
    </div>
  );

  return (
    <main
      className="relative min-h-screen w-full flex items-center justify-center overflow-y-auto text-white font-sans"
      style={{
        backgroundColor: "#0a0a0f",
        backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0.85), rgba(0,0,0,0.75), rgba(0,0,0,0.85)), url('/Abdulcraft_image.jpeg')",
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundRepeat: "no-repeat",
      }}
    >
      <div className="absolute inset-0 backdrop-blur-md" aria-hidden="true" />

      <div className="relative z-10 w-[min(42rem,94vw)] py-12 space-y-8">
        <header className="flex flex-col items-center text-center space-y-3">
          <h1 className="text-6xl sm:text-7xl font-black tracking-tight text-white drop-shadow-2xl" style={{ textShadow: '0 4px 20px rgba(0,0,0,0.8), 0 0 40px rgba(99,102,241,0.3)' }}>
            ABDULCRAFT
          </h1>
          <p className="text-base text-gray-300 font-light tracking-wide">Costruisci, esplora e scava in un mondo infinito</p>
        </header>

        {schermata === "principale" && (
          <nav aria-label="Menu principale" className="flex flex-col gap-4 max-w-md mx-auto">
            {mondi.length > 0 && (
              <button 
                type="button" 
                className="group relative bg-gradient-to-b from-indigo-700 to-indigo-800 hover:from-indigo-600 hover:to-indigo-700 text-white font-semibold text-xl py-4 px-6 rounded-lg shadow-xl hover:shadow-2xl transition-all duration-200 hover:scale-[1.02] border-2 border-indigo-600/50 hover:border-indigo-500/70" 
                onClick={() => vai("carica")}
              >
                <span className="relative z-10">Carica mondo</span>
                <div className="absolute inset-0 bg-gradient-to-r from-indigo-400/0 via-indigo-400/10 to-indigo-400/0 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg"></div>
              </button>
            )}
            <button 
              type="button" 
              className="group relative bg-gradient-to-b from-gray-700 to-gray-800 hover:from-gray-600 hover:to-gray-700 text-white font-semibold text-xl py-4 px-6 rounded-lg shadow-xl hover:shadow-2xl transition-all duration-200 hover:scale-[1.02] border-2 border-gray-900/50 hover:border-indigo-500/50" 
              onClick={() => vai("singolo")} 
              autoFocus
            >
              <span className="relative z-10">Nuovo mondo</span>
              <div className="absolute inset-0 bg-gradient-to-r from-indigo-500/0 via-indigo-500/10 to-indigo-500/0 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg"></div>
            </button>
            <button 
              type="button" 
              className="group relative bg-gradient-to-b from-gray-700 to-gray-800 hover:from-gray-600 hover:to-gray-700 text-white font-semibold text-xl py-4 px-6 rounded-lg shadow-xl hover:shadow-2xl transition-all duration-200 hover:scale-[1.02] border-2 border-gray-900/50 hover:border-indigo-500/50"
              onClick={() => vai("multi")}
            >
              <span className="relative z-10">Giocatore multiplo</span>
              <div className="absolute inset-0 bg-gradient-to-r from-indigo-500/0 via-indigo-500/10 to-indigo-500/0 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg"></div>
            </button>
            <button 
              type="button" 
              className="group relative bg-gradient-to-b from-gray-700 to-gray-800 hover:from-gray-600 hover:to-gray-700 text-white font-semibold text-xl py-4 px-6 rounded-lg shadow-xl hover:shadow-2xl transition-all duration-200 hover:scale-[1.02] border-2 border-gray-900/50 hover:border-indigo-500/50"
              onClick={() => vai("impostazioni")}
            >
              <span className="relative z-10">Impostazioni</span>
              <div className="absolute inset-0 bg-gradient-to-r from-indigo-500/0 via-indigo-500/10 to-indigo-500/0 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg"></div>
            </button>
            <p className="text-center text-xs text-neutral-400 pt-2">
              Giochi come <b className="text-neutral-200">{nomeGiocatore}</b> · distanza di vista {impostazioni.vista} chunk
            </p>
          </nav>
        )}

        {schermata === "singolo" && (
          <form onSubmit={avviaSingolo} className="space-y-6" aria-label="Nuovo mondo">
            <h2 className="text-3xl font-bold text-center text-white">Nuovo mondo</h2>
            
            {/* Campo nome mondo */}
            <div>
              <label htmlFor="nome-mondo" className="block text-sm font-medium text-gray-300 mb-2">
                Nome del mondo
              </label>
              <input
                id="nome-mondo"
                type="text"
                maxLength={30}
                autoComplete="off"
                className="w-full bg-gray-900/50 text-white px-4 py-3 border-2 border-gray-700 rounded-lg focus:outline-none focus:border-indigo-500 transition placeholder-gray-500"
                placeholder={`Mondo ${mondi.length + 1}`}
                value={nomeMondo}
                onChange={(e) => setNomeMondo(e.target.value)}
              />
            </div>

            {/* Card modalità migliorate */}
            <fieldset>
              <legend className="text-sm font-medium text-gray-300 mb-3">Modalità di gioco</legend>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(Object.keys(MODALITA) as Modalita[]).map((m) => (
                  <label
                    key={m}
                    className={`group relative flex flex-col gap-2 p-5 cursor-pointer rounded-xl border-3 transition-all duration-200 ${
                      opzioni.modalita === m
                        ? 'bg-indigo-600/20 border-indigo-500 shadow-lg shadow-indigo-500/30 scale-[1.02]'
                        : 'bg-gray-800/40 border-gray-700 hover:bg-gray-800/60 hover:border-gray-600'
                    }`}
                  >
                    <input
                      type="radio"
                      name="modalita"
                      value={m}
                      className="sr-only"
                      checked={opzioni.modalita === m}
                      onChange={() => setOpzioni({ ...opzioni, modalita: m })}
                    />
                    <span className={`font-bold text-lg ${opzioni.modalita === m ? 'text-white' : 'text-gray-200'}`}>
                      {MODALITA[m].nome}
                    </span>
                    <span className={`text-sm leading-relaxed ${opzioni.modalita === m ? 'text-gray-200' : 'text-gray-400'}`}>
                      {MODALITA[m].descrizione}
                    </span>
                    {opzioni.modalita === m && (
                      <div className="absolute top-3 right-3 w-6 h-6 bg-indigo-500 rounded-full flex items-center justify-center">
                        <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                    )}
                  </label>
                ))}
              </div>
            </fieldset>

            {/* Campo seme */}
            <div>
              <label htmlFor="seme" className="block text-sm font-medium text-gray-300 mb-2">
                Seme del mondo
              </label>
              <input
                id="seme"
                type="text"
                maxLength={40}
                autoComplete="off"
                className="w-full bg-gray-900/50 text-white px-4 py-3 border-2 border-gray-700 rounded-lg focus:outline-none focus:border-indigo-500 transition placeholder-gray-500"
                placeholder="Vuoto = mondo casuale"
                value={opzioni.seme}
                onChange={(e) => setOpzioni({ ...opzioni, seme: e.target.value })}
              />
              <p className="text-xs text-gray-400 mt-2">Lo stesso seme crea sempre lo stesso mondo. Puoi scrivere un numero o una parola.</p>
            </div>

            {/* Opzioni */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ora" className="block text-sm font-medium text-gray-300 mb-2">
                  Ora d&apos;inizio
                </label>
                <select
                  id="ora"
                  className="w-full bg-gray-900/50 text-white px-4 py-3 border-2 border-gray-700 rounded-lg focus:outline-none focus:border-indigo-500 transition appearance-none cursor-pointer"
                  value={opzioni.ora}
                  onChange={(e) => setOpzioni({ ...opzioni, ora: e.target.value as OraInizio })}
                >
                  {(Object.keys(ORE) as OraInizio[]).map((k) => (
                    <option key={k} value={k}>
                      {ORE[k].nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="luogo" className="block text-sm font-medium text-gray-300 mb-2">
                  Dove inizi
                </label>
                <select
                  id="luogo"
                  className="w-full bg-gray-900/50 text-white px-4 py-3 border-2 border-gray-700 rounded-lg focus:outline-none focus:border-indigo-500 transition appearance-none cursor-pointer"
                  value={opzioni.luogo}
                  onChange={(e) => setOpzioni({ ...opzioni, luogo: e.target.value as Luogo })}
                >
                  {(Object.keys(LUOGHI) as Luogo[]).map((k) => (
                    <option key={k} value={k}>
                      {LUOGHI[k]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Pulsanti */}
            <div className="flex flex-col gap-3 pt-4">
              <button 
                type="submit" 
                className="group relative bg-gradient-to-b from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white font-bold text-lg py-4 px-6 rounded-lg shadow-xl hover:shadow-2xl transition-all duration-200 hover:scale-[1.02]"
              >
                Crea mondo e gioca
              </button>
              <button 
                type="button" 
                className="bg-gradient-to-b from-gray-700 to-gray-800 hover:from-gray-600 hover:to-gray-700 text-white font-semibold py-3 px-6 rounded-lg shadow-lg hover:shadow-xl transition-all duration-200"
                onClick={() => vai("principale")}
              >
                Indietro
              </button>
            </div>
          </form>
        )}

        {schermata === "carica" && (
          <div className="space-y-6" aria-label="Carica mondo">
            <h2 className="text-3xl font-bold text-center text-white">I tuoi mondi</h2>
            
            {mondi.length === 0 ? (
              <p className="text-center text-gray-400">Nessun mondo salvato</p>
            ) : (
              <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-2">
                {mondi.sort((a, b) => b.ultimoAccesso - a.ultimoAccesso).map((mondo) => (
                  <button
                    key={mondo.id}
                    type="button"
                    onClick={() => caricaMondo(mondo)}
                    className="w-full group relative bg-gray-800/60 hover:bg-gray-800/80 border-2 border-gray-700 hover:border-indigo-500 rounded-xl p-4 transition-all duration-200 hover:scale-[1.01] text-left"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <h3 className="text-lg font-bold text-white mb-1">{mondo.nome}</h3>
                        <div className="flex flex-wrap gap-2 text-xs text-gray-400">
                          <span className="px-2 py-1 bg-gray-900/50 rounded">
                            {MODALITA[mondo.modalita].nome}
                          </span>
                          <span className="px-2 py-1 bg-gray-900/50 rounded">
                            {ORE[mondo.ora].nome}
                          </span>
                          <span className="px-2 py-1 bg-gray-900/50 rounded">
                            {LUOGHI[mondo.luogo]}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 mt-2">
                          Ultimo accesso: {new Date(mondo.ultimoAccesso).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => rimuoviMondo(mondo.id, e)}
                        className="ml-3 w-8 h-8 flex items-center justify-center rounded-lg bg-red-900/30 hover:bg-red-900/50 border border-red-700/50 hover:border-red-600 transition-all"
                        aria-label="Elimina mondo"
                      >
                        <svg className="w-4 h-4 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <button 
              type="button" 
              className="w-full bg-gradient-to-b from-gray-700 to-gray-800 hover:from-gray-600 hover:to-gray-700 text-white font-semibold py-3 px-6 rounded-lg shadow-lg hover:shadow-xl transition-all duration-200"
              onClick={() => vai("principale")}
            >
              Indietro
            </button>
          </div>
        )}

        {schermata === "multi" && (
          <form onSubmit={entraNelServer} className="space-y-4" aria-label="Giocatore multiplo">
            <h2 className="text-xl font-bold text-center">Giocatore multiplo</h2>
            <div>
              <label htmlFor="indirizzo" className={ETICHETTA}>
                Indirizzo del server
              </label>
              <input
                id="indirizzo"
                type="text"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                className={CAMPO}
                value={indirizzo}
                onChange={(e) => {
                  setIndirizzo(e.target.value);
                  setErrore(null); // l'errore riguardava l'indirizzo di prima
                }}
                disabled={connessione}
              />
            </div>
            <div>
              <label htmlFor="nome-multi" className={ETICHETTA}>
                Il tuo nome
              </label>
              <input
                id="nome-multi"
                type="text"
                maxLength={16}
                autoComplete="off"
                className={CAMPO}
                value={impostazioni.nome}
                onChange={(e) => setImpostazioni({ ...impostazioni, nome: e.target.value })}
                disabled={connessione}
              />
            </div>
            {campoModalita}
            {campoOpzioni}
            <details className="text-sm text-neutral-300">
              <summary className="cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-300">
                Seme del mondo (solo per il primo che entra)
              </summary>
              <div className="pt-2">{campoSeme}</div>
            </details>

            {errore && (
              <p role="alert" className="bg-red-900/80 border-2 border-red-400 px-3 py-2 text-sm">
                {errore}
              </p>
            )}
            {connessione && (
              <p role="status" className="bg-black/60 px-3 py-2 text-sm">
                Connessione a {indirizzo}...
              </p>
            )}

            <div className="flex flex-col gap-3 pt-2">
              <button type="submit" className={PULSANTE} disabled={connessione}>
                {connessione ? "Connessione in corso..." : "Entra nel server"}
              </button>
              <button type="button" className={PULSANTE} onClick={() => vai("principale")} disabled={connessione}>
                Indietro
              </button>
            </div>

            <p className="text-xs text-neutral-400 leading-relaxed">
              Per creare un server apri un terminale nella cartella del progetto e scrivi <code className="text-neutral-200">npm run server</code>.
              Per giocare con altri nella stessa rete, loro devono usare l&apos;indirizzo del tuo computer, ad esempio{" "}
              <code className="text-neutral-200">ws://192.168.1.10:8080</code>. Il mondo e i blocchi restano finché il server è acceso.
            </p>
          </form>
        )}

        {schermata === "impostazioni" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              vai("principale");
            }}
            className="space-y-4"
            aria-label="Impostazioni"
          >
            <h2 className="text-xl font-bold text-center">Impostazioni</h2>
            <div>
              <label htmlFor="nome" className={ETICHETTA}>
                Il tuo nome
              </label>
              <input
                id="nome"
                type="text"
                maxLength={16}
                autoComplete="off"
                className={CAMPO}
                value={impostazioni.nome}
                onChange={(e) => setImpostazioni({ ...impostazioni, nome: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="vista" className={ETICHETTA}>
                Distanza di vista: {impostazioni.vista} chunk ({impostazioni.vista * CHUNK} blocchi)
              </label>
              <input
                id="vista"
                type="range"
                min={LIMITI.vista[0]}
                max={LIMITI.vista[1]}
                step={1}
                className="w-full accent-green-500"
                value={impostazioni.vista}
                onChange={(e) => setImpostazioni({ ...impostazioni, vista: Number(e.target.value) })}
              />
              <p className="text-xs text-neutral-400">Più bassa = più fluido sui computer lenti.</p>
            </div>
            <div>
              <label htmlFor="fov" className={ETICHETTA}>
                Campo visivo: {impostazioni.fov}°
              </label>
              <input
                id="fov"
                type="range"
                min={LIMITI.fov[0]}
                max={LIMITI.fov[1]}
                step={1}
                className="w-full accent-green-500"
                value={impostazioni.fov}
                onChange={(e) => setImpostazioni({ ...impostazioni, fov: Number(e.target.value) })}
              />
            </div>
            <div>
              <label htmlFor="sensibilita" className={ETICHETTA}>
                Sensibilità del mouse: {impostazioni.sensibilita.toFixed(1)}×
              </label>
              <input
                id="sensibilita"
                type="range"
                min={LIMITI.sensibilita[0]}
                max={LIMITI.sensibilita[1]}
                step={0.1}
                className="w-full accent-green-500"
                value={impostazioni.sensibilita}
                onChange={(e) => setImpostazioni({ ...impostazioni, sensibilita: Number(e.target.value) })}
              />
            </div>
            <label className="flex items-center gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                className="w-5 h-5 accent-green-500"
                checked={impostazioni.coordinate}
                onChange={(e) => setImpostazioni({ ...impostazioni, coordinate: e.target.checked })}
              />
              Mostra coordinate e ora del giorno
            </label>

            <div className="flex flex-col gap-3 pt-2">
              <button type="submit" className={PULSANTE}>
                Fatto
              </button>
              <button
                type="button"
                className={PULSANTE}
                onClick={() => setImpostazioni({ ...IMPOSTAZIONI_PREDEFINITE, nome: impostazioni.nome })}
              >
                Ripristina i valori predefiniti
              </button>
            </div>
            <p className="text-xs text-neutral-400">Le impostazioni si salvano da sole in questo browser.</p>
          </form>
        )}
      </div>
    </main>
  );
}

// Prima il menu; quando scegli come giocare parte la partita
export default function Scena3D() {
  const [avvio, setAvvio] = useState<Avvio | null>(null);

  const esci = useCallback(() => {
    avvio?.rete?.chiudi(); // lascia il server
    setAvvio(null);
  }, [avvio]);

  if (avvio) return <Partita key={avvio.chiave} avvio={avvio} onEsci={esci} />;
  return <Menu onAvvia={setAvvio} />;
}
