// Afdelingen/diensttypes met kleur (huisstijl) en overige vaste waarden.

export const TYPES = {
  agenda:       { key: 'agenda',       label: 'Agenda',        color: '#F2C230', hint: true },
  bediening:    { key: 'bediening',    label: 'Bediening',     color: '#5BB5F0', hint: true },
  keuken:       { key: 'keuken',       label: 'Keuken',        color: '#1F5FBF', hint: true },
  spoelkeuken:  { key: 'spoelkeuken',  label: 'Spoelkeuken',   color: '#2BA6A0', hint: true },
  improductief: { key: 'improductief', label: 'Improductief',  color: '#E8505B', hint: true },
  beschikbaar:  { key: 'beschikbaar',  label: 'Beschikbaar',   color: '#9ED9A8', hint: true },
  onbeschikbaar:{ key: 'onbeschikbaar',label: 'Onbeschikbaar', color: '#C4141C', hint: true },
};
export const TYPE_ORDER = ['agenda', 'bediening', 'keuken', 'spoelkeuken', 'improductief', 'beschikbaar', 'onbeschikbaar'];
/** Soorten diensten waarvoor uren worden geschreven en die geruild kunnen worden. */
export const WORK_TYPES = ['bediening', 'keuken', 'spoelkeuken', 'improductief'];

export const ROLES = { medewerker: 'Medewerker', manager: 'Bedrijfsmanager' };
export const DEPTS = { bediening: 'Bediening', keuken: 'Keuken', spoelkeuken: 'Spoelkeuken' };

// Statussen van aanvragen
export const ST = { WACHT: 'in_afwachting', OK: 'goedgekeurd', NEE: 'afgewezen' };
export const ST_LABEL = { in_afwachting: 'In afwachting', goedgekeurd: 'Goedgekeurd', afgewezen: 'Afgewezen' };
// Ruilstatussen: Aangeboden → Geaccepteerd door collega → Goedgekeurd of Afgewezen
export const SWAP = { OFFER: 'aangeboden', ACCEPTED: 'geaccepteerd', OK: 'goedgekeurd', NEE: 'afgewezen' };
export const SWAP_LABEL = { aangeboden: 'Aangeboden', geaccepteerd: 'Geaccepteerd door collega', goedgekeurd: 'Goedgekeurd', afgewezen: 'Afgewezen' };

export const HINT_TEXT = 'Je kan het rooster tot maximaal 2 uur';
