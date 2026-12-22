// Appli mobile MEZ — protocole Bluetooth du MEZ Dash (miroir de include/mez_ble_proto.hpp).
// Recoupé avec le C++ du Dash par tests/test_app_proto.mjs (vecteurs générés par tests/export_ble_vectors.cpp).
export const SERVICE_UUID = "6d657a01-5d1a-4c3e-9f00-6d657a646173";
export const LIVE_UUID = "6d657a02-5d1a-4c3e-9f00-6d657a646173";
export const CMD_UUID = "6d657a03-5d1a-4c3e-9f00-6d657a646173";
export const STATUS_UUID = "6d657a04-5d1a-4c3e-9f00-6d657a646173";
export const VERSION = 1;
export const LIVE_BYTES = 36;          // 32 jusqu'au 22/12/2026 (sans les protections) : encore accepté
export const LIVE_BYTES_V1 = 32;
export const CMD = { PING: 0, MAP: 1, RELEASE: 2 };
export const RESULT = { 0: "ok", 1: "trame refusée", 2: "relais désactivé sur le Dash", 3: "calculateur absent" };
export const LIVE_FLAG = { ENGINE: 1, SENSORS: 2, POWER: 4, SAFETY: 8, MAP: 16, RELAY_ON: 32, SIM: 64 };
export const MAP_FLAG = { ARMED: 1, PHONE_FRESH: 2, PHONE_MAP2: 4, SWITCH_ON: 8, PENDING: 16, PROTECTION: 32 };
export const SOURCE = { 0: "aucune", 1: "interrupteur", 2: "téléphone", 3: "interrupteur et téléphone" };

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const s16 = (b, o) => { const v = u16(b, o); return v & 0x8000 ? v - 0x10000 : v; };

// bytes : Uint8Array de 36 octets (ou 32, Dash d'avant le 22/12 : faults = null). null si la version ou la taille ne conviennent pas.
export function decodeLive(bytes) {
  if (!bytes || (bytes.length !== LIVE_BYTES && bytes.length !== LIVE_BYTES_V1) || bytes[0] !== VERSION) return null;
  const f = bytes[1];
  return {
    flags: f,
    engine: !!(f & LIVE_FLAG.ENGINE), sensors: !!(f & LIVE_FLAG.SENSORS), power: !!(f & LIVE_FLAG.POWER),
    safety: !!(f & LIVE_FLAG.SAFETY), mapKnown: !!(f & LIVE_FLAG.MAP), relayOn: !!(f & LIVE_FLAG.RELAY_ON), sim: !!(f & LIVE_FLAG.SIM),
    rpm: u16(bytes, 2), mapKpa: u16(bytes, 4) / 10, tps: u16(bytes, 6) / 10, clt: s16(bytes, 8) / 10,
    iat: s16(bytes, 10) / 10, lambda: u16(bytes, 12) / 1000, lambdaTarget: u16(bytes, 14) / 1000, vbat: u16(bytes, 16) / 1000,
    advance: s16(bytes, 18) / 10, oilKpa: u16(bytes, 20), fuelKpa: u16(bytes, 22), speed: u16(bytes, 24) / 10,
    engineState: bytes[26], severity: bytes[27], activeMap: bytes[28], mapFlags: bytes[29], mapSource: bytes[30],
    relayed: bytes[31] === 0xff ? null : bytes[31],
    faults: bytes.length === LIVE_BYTES ? (u16(bytes, 32) | (u16(bytes, 34) << 16)) >>> 0 : null,
  };
}

// Paquet LIVE à partir de valeurs (mode démo de l'appli, et recoupement avec le C++).
export function encodeLive(v) {
  const b = new Uint8Array(LIVE_BYTES);
  const p16 = (o, x) => { const n = Math.round(x) & 0xffff; b[o] = n & 0xff; b[o + 1] = n >> 8; };
  b[0] = VERSION; b[1] = v.flags ?? 0;
  p16(2, v.rpm ?? 0); p16(4, (v.mapKpa ?? 0) * 10); p16(6, (v.tps ?? 0) * 10); p16(8, (v.clt ?? 0) * 10);
  p16(10, (v.iat ?? 0) * 10); p16(12, (v.lambda ?? 0) * 1000); p16(14, (v.lambdaTarget ?? 0) * 1000); p16(16, (v.vbat ?? 0) * 1000);
  p16(18, (v.advance ?? 0) * 10); p16(20, v.oilKpa ?? 0); p16(22, v.fuelKpa ?? 0); p16(24, (v.speed ?? 0) * 10);
  b[26] = v.engineState ?? 0; b[27] = v.severity ?? 0; b[28] = v.activeMap ?? 0; b[29] = v.mapFlags ?? 0;
  b[30] = v.mapSource ?? 0; b[31] = v.relayed == null ? 0xff : v.relayed;
  const faults = (v.faults ?? 0) >>> 0; p16(32, faults & 0xffff); p16(34, faults >>> 16);
  return b;
}

export function encodeCommand(cmd, arg, seq) { return new Uint8Array([VERSION, cmd & 0xff, arg & 0xff, seq & 0xff]); }

export function decodeStatus(bytes) {
  if (!bytes || bytes.length !== 4 || bytes[0] !== VERSION) return null;
  return { seq: bytes[1], result: bytes[2], resultText: RESULT[bytes[2]] ?? `code ${bytes[2]}`, relayed: bytes[3] === 0xff ? null : bytes[3] };
}

// Ce que l'appli dit au conducteur sur la carto, à partir du paquet LIVE et de son propre choix.
export function mapAdvice(live, wanted) {
  if (!live) return { tone: "idle", text: "Pas de données du boîtier MEZ." };
  if (live.sim) return { tone: "idle", text: "Le Dash est en simulation : rien n'est envoyé au calculateur." };
  if (!live.relayOn) return { tone: "warn", text: "Le Dash ne relaie pas les demandes de carto (calculateur non relié)." };
  if (!live.mapKnown) return { tone: "warn", text: "Le calculateur n'annonce pas deux cartos : dans Studio, Stratégies › Carto puissance, choisissez la source « Téléphone »." };
  if (live.mapSource === 1) return { tone: "warn", text: "Source réglée sur l'interrupteur : le téléphone ne peut pas changer de carto." };
  const f = live.mapFlags;
  if (f & MAP_FLAG.PROTECTION) return { tone: "alert", text: "Protection active : carto 1 imposée par le calculateur." };
  if (wanted === 1 && live.activeMap === 1) return { tone: "ok", text: "Carto puissance active." };
  if (wanted === 1 && !(f & MAP_FLAG.ARMED)) return { tone: "warn", text: "Carto puissance pas encore armée : choisissez Roulage, puis Puissance." };
  if (wanted === 1 && live.mapSource === 3 && !(f & MAP_FLAG.SWITCH_ON)) return { tone: "warn", text: "Mettez aussi l'interrupteur sur ON : il autorise la carto puissance." };
  if (wanted === 1) return { tone: "warn", text: "Puissance demandée : levez le pied (papillon sous 20 %) pour basculer." };
  return { tone: "ok", text: "Carto roulage active." };
}
