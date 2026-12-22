// Appli mobile MEZ : connexion Bluetooth au MEZ-Dash ou au MEZ CAN Hub, données en direct, choix de carto.
import {
  SERVICE_UUID, LIVE_UUID, CMD_UUID, STATUS_UUID, CMD, MAP_FLAG, LIVE_FLAG, SOURCE,
  decodeLive, decodeStatus, encodeCommand, encodeLive, mapAdvice,
} from "./proto.js";
import { evaluate, alertInput } from "./alerts.js";
import { MEASURES, PRESETS, presetLayout, sanitize, toggle, move, setBig, shown } from "./layout.js";

const $ = (id) => document.getElementById(id);
const KEEPALIVE_MS = 500;      // le Dash oublie la demande après 1,5 s sans répétition
const STALE_MS = 1500;         // données affichées en gris au-delà

let device = null, cmdChar = null, seq = 0, wanted = null, keepTimer = null, writing = false;
let live = null, liveAt = 0, demoTimer = null;

function log(text) { $("log").textContent = text; }

function setLink(state, text) {
  $("dot").className = state === "on" ? "chip ok" : state === "sim" ? "chip warn" : "chip";
  $("linkText").textContent = text;
  const up = state !== "";
  $("disconnect").disabled = !up;
  $("connect").disabled = up;
  $("demo").disabled = up;
  // Connecté : seul « Déconnecter » reste, sur toute la largeur.
  $("connect").classList.toggle("hidden", up);
  $("demo").classList.toggle("hidden", up);
  $("map0").disabled = !up;
  $("map1").disabled = !up;
  $("support").classList.toggle("hidden", up);
  $("support").textContent = navigator.bluetooth
    ? "Mettez le contact pour allumer le MEZ-Dash ou le MEZ CAN Hub. La première fois, le téléphone demande le code à 6 chiffres : sur l'écran du Dash, ou sur l'étiquette du Hub (appuyez d'abord sur son bouton APPAIRAGE)."
    : "Ce navigateur n'a pas le Bluetooth web : ouvrez cette page dans Chrome sur Android, ou dans l'appli Bluefy sur iPhone.";
  keepScreenOn(up);
  if (state === "on") { localStorage.setItem("mez.connected", "1"); $("guide").open = false; }
}

// ---------- écran allumé ----------
// Écran éteint = appli en arrière-plan = demande de carto retirée. Tant que le lien est ouvert, l'écran reste donc allumé.
// Le téléphone rend ce verrou dès que l'appli passe en arrière-plan : il est redemandé au retour.
let screenLock = null, screenWanted = false, screenAsking = false;
async function keepScreenOn(on) {
  screenWanted = on;
  if (!on) { const lock = screenLock; screenLock = null; lock?.release().catch(() => {}); return; }
  if (screenLock || screenAsking || document.hidden) return;
  $("screen").textContent = "";
  screenAsking = true;
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (!screenWanted) { lock.release().catch(() => {}); return; }
    screenLock = lock;
    lock.addEventListener("release", () => { if (screenLock === lock) screenLock = null; });
  } catch {
    // Navigateur sans cette fonction, ou refus (économie d'énergie) : on le dit, le reste marche pareil.
    if (screenWanted) $("screen").textContent = "Ce téléphone ne laisse pas l'appli garder l'écran allumé : allongez la mise en veille dans ses réglages, sinon la carto repasse en Roulage quand l'écran s'éteint.";
  } finally { screenAsking = false; }
}

// ---------- affichage ----------
// Virgule décimale et signe moins typographique, comme Studio.
const fmt = (v, d) => (v == null || Number.isNaN(v) ? "—" : v.toFixed(d).replace(".", ",").replace(/^-/, "\u2212"));
function gauge(key, value, unit, fresh, fraction) {
  const el = document.querySelector(`.g[data-k="${key}"]`);
  el.querySelector("b").textContent = value;
  if (unit != null) el.querySelector("i").textContent = unit;
  el.classList.toggle("stale", !fresh);
  const bar = el.querySelector(".bar > div");
  if (bar) bar.style.width = `${Math.max(0, Math.min(1, fraction ?? 0)) * 100}%`;
}

function render() {
  const fresh = live && performance.now() - liveAt < STALE_MS;
  const l = live ?? {};
  gauge("rpm", fresh && l.engine ? fmt(l.rpm, 0) : "—", null, fresh && l.engine, (l.rpm ?? 0) / 8000);
  $("rpmArc").style.strokeDashoffset = String(100 - Math.max(0, Math.min(1, fresh && l.engine ? l.rpm / 8000 : 0)) * 100);
  gauge("boost", fresh && l.engine ? fmt(l.mapKpa / 100 - 1.013, 2) : "—", null, fresh && l.engine);
  gauge("lambda", fresh && l.sensors ? fmt(l.lambda, 2) : "—", fresh && l.sensors && l.lambdaTarget ? `(${fmt(l.lambdaTarget, 2)})` : "", fresh && l.sensors);
  gauge("clt", fresh && l.engine ? fmt(l.clt, 0) : "—", null, fresh && l.engine);
  gauge("iat", fresh && l.sensors ? fmt(l.iat, 0) : "—", null, fresh && l.sensors);
  gauge("oil", fresh && l.power ? fmt(l.oilKpa / 100, 1) : "—", null, fresh && l.power);
  gauge("vbat", fresh && l.sensors ? fmt(l.vbat, 1) : "—", null, fresh && l.sensors);
  gauge("advance", fresh && l.engine && !l.sim ? fmt(l.advance, 1) : "—", null, fresh);
  gauge("speed", fresh && l.power ? fmt(l.speed, 0) : "—", null, fresh && l.power);
  gauge("tps", fresh && l.engine ? fmt(l.tps, 0) : "—", null, fresh && l.engine);
  gauge("fuel", fresh && !l.sim && l.fuelKpa ? fmt(l.fuelKpa / 100, 1) : "—", null, fresh);

  const known = fresh && l.mapKnown;
  $("activeMap").textContent = known ? (l.activeMap === 1 ? "Puissance active" : "Roulage actif") : "—";
  $("mapChip").className = known ? (l.activeMap === 1 ? "chip live" : "chip ok") : "chip";
  for (const m of [0, 1]) {
    const b = $(`map${m}`);
    b.classList.toggle("chosen", wanted === m);
    b.classList.toggle("active", known && l.activeMap === m);
    b.classList.toggle("power", m === 1);
  }
  const advice = mapAdvice(fresh ? live : null, wanted);
  $("advice").className = advice.tone;
  $("advice").textContent = advice.text + (known ? ` Source réglée : ${SOURCE[l.mapSource] ?? "?"}.` : "");
}
setInterval(render, 100);

// ---------- alertes (mêmes règles et textes que Studio) ----------
let alertsShown = "";
function renderAlerts(fresh) {
  const l = fresh ? live : null;
  const list = l ? evaluate(alertInput(l)) : [];
  let none = "Pas de données du boîtier MEZ.";
  if (l && l.faults == null) none = "Aucune alerte de mesure. Les protections du calculateur demandent un boîtier MEZ à jour.";
  else if (l && !l.safety) none = "Protections du calculateur pas reçues : rien à signaler sur les mesures.";
  else if (l) none = "Aucune alerte.";
  const key = JSON.stringify([list.map((x) => x.title + x.action), none]);
  if (key === alertsShown) return;   // pas de redessin à chaque paquet : le texte reste lisible
  alertsShown = key;
  const critical = list.some((x) => x.critical);
  $("alertCount").textContent = l ? (list.length ? `${list.length} active${list.length > 1 ? "s" : ""}` : "Aucun défaut") : "—";
  $("alertCount").className = !l ? "chip" : critical ? "chip bad" : list.length ? "chip warn" : "chip ok";
  const box = $("alertList");
  box.replaceChildren();
  if (!list.length) { const p = document.createElement("p"); p.className = l && l.safety && l.faults != null ? "none" : "none idle"; p.textContent = none; box.append(p); return; }
  for (const x of list) {
    const div = document.createElement("div");
    div.className = x.critical ? "alert critical" : "alert";
    const t = document.createElement("strong"); t.textContent = x.title;
    const p = document.createElement("p"); p.textContent = x.action;
    const w = document.createElement("small"); w.textContent = x.where;
    div.append(t, p, w); box.append(div);
  }
  if (critical && navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
setInterval(() => renderAlerts(live && performance.now() - liveAt < STALE_MS), 250);

function onLive(bytes) {
  const d = decodeLive(bytes);
  if (!d) { log("Paquet du Dash refusé (version inconnue)."); return; }
  live = d; liveAt = performance.now();
}

// ---------- demande de carto ----------
async function send(cmd, arg) {
  if (demoTimer) { demoRequest(cmd, arg); return; }
  if (!cmdChar || writing) return;
  writing = true;
  try {
    seq = (seq + 1) & 0xff;
    await cmdChar.writeValueWithResponse(encodeCommand(cmd, arg, seq));
  } catch (e) {
    log(`Écriture refusée : ${e.message}. Si le téléphone demande un code, tapez celui affiché sur le Dash.`);
  } finally { writing = false; }
}

function choose(map) {
  wanted = map;
  clearInterval(keepTimer);
  send(CMD.MAP, map);
  // Répétition tant que l'appli est au premier plan : sans elle, le calculateur revient en Roulage.
  keepTimer = setInterval(() => send(CMD.MAP, wanted), KEEPALIVE_MS);
  render();
}

function release() {
  clearInterval(keepTimer); keepTimer = null;
  if (wanted != null) send(CMD.RELEASE, 0);
  wanted = null;
}

document.addEventListener("visibilitychange", () => {
  // Appli en arrière-plan ou écran verrouillé : on retire la demande (le calculateur repasse en Roulage).
  if (document.hidden) { release(); render(); } else if (screenWanted) keepScreenOn(true);
});

// ---------- Bluetooth ----------
async function connect() {
  if (!navigator.bluetooth) { log("Ce navigateur n'a pas le Bluetooth web : ouvrez la page dans Chrome sur Android ou dans Bluefy sur iPhone."); return; }
  try {
    device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE_UUID] }] });
    device.addEventListener("gattserverdisconnected", onDisconnected);
    setLink("sim", "Connexion…");
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    const liveChar = await service.getCharacteristic(LIVE_UUID);
    cmdChar = await service.getCharacteristic(CMD_UUID);
    const statusChar = await service.getCharacteristic(STATUS_UUID);
    liveChar.addEventListener("characteristicvaluechanged", (e) => onLive(new Uint8Array(e.target.value.buffer)));
    statusChar.addEventListener("characteristicvaluechanged", (e) => {
      const s = decodeStatus(new Uint8Array(e.target.value.buffer));
      if (s && s.result !== 0) log(`Dash : ${s.resultText}.`);
    });
    await liveChar.startNotifications();
    await statusChar.startNotifications();
    onLive(new Uint8Array((await liveChar.readValue()).buffer));
    setLink("on", device.name || "Boîtier MEZ");
    log("");
    // Premier ping chiffré : déclenche l'appairage (code à 6 chiffres : écran du Dash ou étiquette du Hub) dès la connexion.
    await send(CMD.PING, 0);
  } catch (e) {
    log(`Connexion impossible : ${e.message}`);
    onDisconnected();
  }
}

function onDisconnected() {
  clearInterval(keepTimer); keepTimer = null; wanted = null; cmdChar = null; live = null;
  setLink("", "Non connecté");
  $("screen").textContent = "";
}

function disconnect() {
  if (demoTimer) { stopDemo(); return; }
  release();
  if (device?.gatt?.connected) device.gatt.disconnect();
  onDisconnected();
}

// ---------- affichage personnalisable (gardé sur le téléphone) ----------
const LAYOUT_KEY = "mez.layout";
let layout = sanitize(localStorage.getItem(LAYOUT_KEY));
let editing = false;

function setLayout(next) {
  layout = next;
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  applyLayout();
}

function applyLayout() {
  const grid = $("gauges");
  for (const { k, big } of layout.items) {
    const el = grid.querySelector(`.g[data-k="${k}"]`);
    el.classList.remove("hidden"); el.classList.toggle("big", big);
    grid.append(el);                              // ordre choisi
  }
  for (const m of MEASURES) if (!shown(layout, m.k)) grid.querySelector(`.g[data-k="${m.k}"]`).classList.add("hidden");
  for (const b of $("presets").children) b.setAttribute("aria-pressed", String(b.dataset.p === layout.preset));
  $("viewHint").textContent = layout.preset === "perso"
    ? "Affichage personnalisé, gardé sur ce téléphone. Les alertes et la carto restent toujours visibles."
    : PRESETS[layout.preset].hint;
  $("customize").textContent = editing ? "Terminé" : "Personnaliser";
  $("customize").classList.toggle("primary", editing);
  $("customize").style.width = "auto";
  $("editor").classList.toggle("hidden", !editing);
  if (editing) renderEditor();
}

function renderEditor() {
  const box = $("editor");
  box.replaceChildren();
  const order = [...layout.items.map((x) => x.k), ...MEASURES.map((m) => m.k).filter((k) => !shown(layout, k))];
  for (const k of order) {
    const m = MEASURES.find((x) => x.k === k), on = shown(layout, k), item = layout.items.find((x) => x.k === k);
    const row = document.createElement("div"); row.className = on ? "erow" : "erow off"; row.dataset.k = k;
    const sw = document.createElement("input"); sw.type = "checkbox"; sw.className = "sw"; sw.checked = on;
    sw.setAttribute("aria-label", `Afficher ${m.label}`); sw.addEventListener("change", () => setLayout(toggle(layout, k)));
    const name = document.createElement("span"); name.className = "name"; name.textContent = m.label;
    const btn = (text, label, fn, disabled, cls) => {
      const b = document.createElement("button"); b.textContent = text; b.setAttribute("aria-label", label);
      b.disabled = disabled; if (cls) b.className = cls; b.addEventListener("click", fn); return b;
    };
    const i = layout.items.findIndex((x) => x.k === k);
    row.append(sw, name,
      btn("Grand", `${m.label} en grand`, () => setLayout(setBig(layout, k, !item.big)), !on, item?.big ? "on" : ""),
      btn("↑", `Monter ${m.label}`, () => setLayout(move(layout, k, -1)), !on || i === 0),
      btn("↓", `Descendre ${m.label}`, () => setLayout(move(layout, k, 1)), !on || i === layout.items.length - 1));
    box.append(row);
  }
}

for (const [p, def] of Object.entries(PRESETS)) {
  const b = document.createElement("button"); b.textContent = def.label; b.dataset.p = p;
  b.addEventListener("click", () => setLayout(presetLayout(p)));
  $("presets").append(b);
}
$("customize").addEventListener("click", () => { editing = !editing; applyLayout(); });
applyLayout();

// ---------- démo (sans matériel) : même logique de bascule que le calculateur, simulée ----------
const demo = { armed: true, active: 0, phone: null, phoneAt: 0 };
function demoRequest(cmd, arg) {
  if (cmd === CMD.MAP) { demo.phone = arg; demo.phoneAt = performance.now(); }
  if (cmd === CMD.RELEASE) demo.phone = null;
}
function startDemo() {
  setLink("sim", "Démo");
  demoTimer = setInterval(() => {
    const t = performance.now() / 1000;
    const tps = 50 + 50 * Math.sin(t * 0.5);
    const fresh = demo.phone != null && performance.now() - demo.phoneAt < 1500;
    const req = fresh && demo.phone === 1;
    if (!req) { demo.armed = true; demo.active = 0; } else if (demo.armed && tps < 20) demo.active = 1;
    let flags = (demo.armed ? MAP_FLAG.ARMED : 0) | (fresh ? MAP_FLAG.PHONE_FRESH : 0) | (req ? MAP_FLAG.PHONE_MAP2 : 0);
    if (req && !demo.active) flags |= MAP_FLAG.PENDING;
    const boost = demo.active ? 0.8 : 0.5;
    // Démo : l'eau chauffe quelques secondes toutes les 40 s, pour voir une alerte.
    const hot = t % 40 > 32;
    onLive(encodeLive({
      flags: LIVE_FLAG.ENGINE | LIVE_FLAG.SENSORS | LIVE_FLAG.POWER | LIVE_FLAG.SAFETY | LIVE_FLAG.MAP | LIVE_FLAG.RELAY_ON,
      rpm: 1500 + 45 * tps, mapKpa: 101.3 + (tps / 100) * boost * 100, tps, clt: hot ? 104 : 88 + 2 * Math.sin(t / 9), iat: 31,
      lambda: tps > 60 ? 0.82 : 1.0, lambdaTarget: tps > 60 ? 0.8 : 1.0, vbat: 14.1, advance: 22 - tps / 10,
      oilKpa: 250 + 2 * tps, fuelKpa: 400, speed: 60 + 40 * Math.sin(t * 0.2), engineState: 2,
      activeMap: demo.active, mapFlags: flags, mapSource: 2, relayed: fresh ? demo.phone : null, faults: hot ? 1 << 8 : 0,
    }));
  }, 100);
}
function stopDemo() { clearInterval(demoTimer); demoTimer = null; onDisconnected(); }

// ---------- démarrage ----------
$("connect").addEventListener("click", connect);
$("disconnect").addEventListener("click", disconnect);
$("demo").addEventListener("click", startDemo);
$("map0").addEventListener("click", () => choose(0));
$("map1").addEventListener("click", () => choose(1));
setLink("", "Non connecté");
$("guide").open = !localStorage.getItem("mez.connected");   // ouvert tant que le Dash n'a jamais été connecté
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
