// Server multigiocatore per Minecraft 3D.
//
// Avvio:  npm run server        (porta 8080)
//
// Variabili d'ambiente facoltative:
//   PORT  porta da usare (predefinita 8080)
//   HOST  127.0.0.1 per accettare solo giocatori dallo stesso computer (predefinito: tutta la rete)
// PowerShell:  $env:PORT = 8081; npm run server
// bash/zsh:    PORT=8081 npm run server
//
// Il server non genera il mondo: tutti i giocatori lo creano da soli con lo stesso "seme".
// Il server si occupa di tre cose:
//   1. dire a ogni giocatore chi c'è e dove si trova (posizioni, entrate e uscite)
//   2. girare a tutti i blocchi piazzati o rotti
//   3. ricordare i blocchi cambiati, così chi entra dopo vede il mondo com'è adesso
//
// Il mondo vive solo in memoria: quando esce l'ultimo giocatore (o spegni il server) si azzera.

import os from "node:os";
import { WebSocketServer } from "ws";

const PORTA = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || "0.0.0.0";
const MAX_GIOCATORI = 16;
const MAX_MODIFICHE = 1_000_000; // blocchi cambiati ricordati
const MAX_BLOCCHI_PER_MESSAGGIO = 600;
const MAX_MESSAGGI_AL_SECONDO = 300; // oltre, i messaggi vengono ignorati
const DURATA_GIORNO = 20 * 60; // secondi (uguale al gioco)
const LIMITE_MONDO = 30_000_000;
const ALTEZZA = 128;
const TEMPO_PER_ENTRARE = 10_000; // ms: chi non manda "entra" entro questo tempo viene scollegato

const wss = new WebSocketServer({ port: PORTA, host: HOST, maxPayload: 64 * 1024 });

/** @type {{ seme: number, tempo0: number, inizio: number, modifiche: Map<string, number> } | null} */
let mondo = null;
/** @type {Map<import("ws").WebSocket, { id: number, nome: string, x: number, y: number, z: number, ry: number, rx: number }>} */
const giocatori = new Map();
let prossimoId = 1;

const ora = () => new Date().toLocaleTimeString("it-IT");
const numero = (v) => typeof v === "number" && Number.isFinite(v);
const intero = (v) => Number.isInteger(v);

function invia(ws, messaggio) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(messaggio));
}

function trasmetti(messaggio, escludi = null) {
  const testo = JSON.stringify(messaggio);
  for (const ws of giocatori.keys()) {
    if (ws !== escludi && ws.readyState === ws.OPEN) ws.send(testo);
  }
}

// Ora del giorno del mondo (0 = alba): continua a scorrere finché il server è acceso
function tempoAttuale() {
  if (!mondo) return 0;
  return (mondo.tempo0 + (Date.now() - mondo.inizio) / 1000 / DURATA_GIORNO) % 1;
}

function pulisciNome(nome) {
  const pulito = typeof nome === "string" ? nome.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 16) : "";
  return pulito || "Giocatore";
}

function gestisciEntra(ws, m) {
  if (giocatori.size >= MAX_GIOCATORI) {
    invia(ws, { t: "errore", messaggio: `Il server è pieno (${MAX_GIOCATORI} giocatori)` });
    ws.close();
    return;
  }

  // Il primo che entra decide il mondo (seme e ora d'inizio)
  if (!mondo) {
    mondo = {
      seme: intero(m.seme) ? m.seme : Math.floor(Math.random() * 1_000_000_000),
      tempo0: numero(m.tempo) && m.tempo >= 0 && m.tempo < 1 ? m.tempo : 0.03,
      inizio: Date.now(),
      modifiche: new Map(),
    };
    console.log(`[${ora()}] Nuovo mondo con seme ${mondo.seme}`);
  }

  const giocatore = { id: prossimoId++, nome: pulisciNome(m.nome), x: 0, y: 0, z: 0, ry: 0, rx: 0 };

  const modifiche = [];
  for (const [chiave, tipo] of mondo.modifiche) {
    const [x, y, z] = chiave.split(",").map(Number);
    modifiche.push(x, y, z, tipo);
  }

  invia(ws, {
    t: "benvenuto",
    id: giocatore.id,
    seme: mondo.seme,
    tempo: tempoAttuale(),
    giocatori: [...giocatori.values()],
    modifiche,
  });

  trasmetti({ t: "entrato", id: giocatore.id, nome: giocatore.nome });
  giocatori.set(ws, giocatore);
  console.log(`[${ora()}] ${giocatore.nome} è entrato (${giocatori.size} online)`);
}

function gestisciPosizione(ws, g, m) {
  if (![m.x, m.y, m.z, m.ry, m.rx].every(numero)) return;
  if (Math.abs(m.x) > LIMITE_MONDO || Math.abs(m.z) > LIMITE_MONDO || m.y < -64 || m.y > ALTEZZA + 512) return;
  g.x = m.x;
  g.y = m.y;
  g.z = m.z;
  g.ry = m.ry;
  g.rx = m.rx;
  trasmetti({ t: "pos", id: g.id, x: g.x, y: g.y, z: g.z, ry: g.ry, rx: g.rx }, ws);
}

function gestisciBlocchi(ws, m) {
  if (!Array.isArray(m.l) || !mondo) return;
  const valide = [];
  for (let i = 0; i + 3 < m.l.length && valide.length < MAX_BLOCCHI_PER_MESSAGGIO * 4; i += 4) {
    const [x, y, z, tipo] = [m.l[i], m.l[i + 1], m.l[i + 2], m.l[i + 3]];
    if (![x, y, z, tipo].every(intero)) continue;
    if (Math.abs(x) >= LIMITE_MONDO || Math.abs(z) >= LIMITE_MONDO || y < 0 || y >= ALTEZZA || tipo < 0 || tipo > 255) continue;
    const chiave = `${x},${y},${z}`;
    if (mondo.modifiche.size >= MAX_MODIFICHE && !mondo.modifiche.has(chiave)) continue;
    mondo.modifiche.set(chiave, tipo);
    valide.push(x, y, z, tipo);
  }
  if (valide.length > 0) trasmetti({ t: "blocchi", l: valide }, ws);
}

wss.on("connection", (ws) => {
  ws.vivo = true;
  ws.on("pong", () => (ws.vivo = true));
  ws.on("error", () => {}); // gli errori di rete chiudono la connessione: ci pensa "close"

  // Chi non completa l'ingresso in tempo viene scollegato
  const scadenza = setTimeout(() => {
    if (!giocatori.has(ws)) ws.terminate();
  }, TEMPO_PER_ENTRARE);

  let finestra = Date.now();
  let conteggio = 0;

  ws.on("message", (dati, binario) => {
    if (binario) return;

    // Limite di messaggi al secondo, contro chi inonda il server
    const adesso = Date.now();
    if (adesso - finestra >= 1000) {
      finestra = adesso;
      conteggio = 0;
    }
    if (++conteggio > MAX_MESSAGGI_AL_SECONDO) return;

    let m;
    try {
      m = JSON.parse(dati.toString());
    } catch {
      return;
    }
    if (typeof m !== "object" || m === null) return;

    const g = giocatori.get(ws);
    if (!g) {
      if (m.t === "entra") gestisciEntra(ws, m);
      return;
    }
    if (m.t === "pos") gestisciPosizione(ws, g, m);
    else if (m.t === "blocchi") gestisciBlocchi(ws, m);
  });

  ws.on("close", () => {
    clearTimeout(scadenza);
    const g = giocatori.get(ws);
    if (!g) return;
    giocatori.delete(ws);
    trasmetti({ t: "uscito", id: g.id, nome: g.nome });
    console.log(`[${ora()}] ${g.nome} è uscito (${giocatori.size} online)`);
    if (giocatori.size === 0) {
      mondo = null; // senza giocatori il mondo si azzera: il prossimo sceglie un seme nuovo
      console.log(`[${ora()}] Nessuno online: il mondo è stato azzerato`);
    }
  });
});

// Elimina le connessioni cadute senza avviso (wifi spento, computer in sospensione...)
const controllo = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.vivo) {
      ws.terminate();
      continue;
    }
    ws.vivo = false;
    ws.ping();
  }
}, 30_000);
wss.on("close", () => clearInterval(controllo));

wss.on("listening", () => {
  console.log(`Server multigiocatore acceso sulla porta ${PORTA}`);
  console.log(`  su questo computer:  ws://localhost:${PORTA}`);
  if (HOST === "0.0.0.0") {
    for (const reti of Object.values(os.networkInterfaces())) {
      for (const r of reti ?? []) {
        if (r.family === "IPv4" && !r.internal) console.log(`  in rete locale:      ws://${r.address}:${PORTA}`);
      }
    }
  }
  console.log("Premi Ctrl+C per spegnerlo.");
});

wss.on("error", (errore) => {
  console.error(
    errore.code === "EADDRINUSE"
      ? `La porta ${PORTA} è già in uso (forse il server è già acceso?). Per usarne un'altra imposta la variabile PORT, ad esempio in PowerShell: $env:PORT = 8081; npm run server`
      : errore
  );
  process.exit(1);
});

for (const segnale of ["SIGINT", "SIGTERM"]) {
  process.on(segnale, () => {
    console.log("\nServer spento.");
    wss.close();
    for (const ws of wss.clients) ws.terminate();
    process.exit(0);
  });
}
