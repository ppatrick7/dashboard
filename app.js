'use strict';
{
// ---------- Verbindung ----------
const lokal = ['localhost', '127.0.0.1'].includes(location.hostname), frage = new URLSearchParams(location.search);
// Nur auf dem eigenen PC: Testserver und Testdatum.
const API = lokal && frage.has('test') ? '/api/v1/athlete/0' : 'https://intervals.icu/api/v1/athlete/0';
const SPEICHER = 'training.schluessel';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
// Als Datei geoeffnet teilen sich alle HTML-Dateien des PCs einen Speicher. Darum bleiben dort keine Schluessel, es gibt nur den Weg zur Webseite.
if (location.protocol === 'file:') {
  for (const k of [SPEICHER, 'training.todoist', 'training.abgehakt']) try { localStorage.removeItem(k); } catch { }
  $('#keyform').innerHTML = '<h1>My Training</h1><p>The dashboard has moved to its website. Keys saved in this file version have been removed.</p><a class="voll" href="https://ppatrick7.github.io/dashboard/">Open the website</a>';
}
let key = null; try { key = localStorage.getItem(SPEICHER); } catch { }

async function api(pfad, opt = {}, ohneAthlet) {
  const r = await fetch((ohneAthlet ? API.replace('/athlete/0', '') : API) + pfad, { ...opt, cache: 'no-store', headers: { Authorization: 'Basic ' + btoa('API_KEY:' + key), ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { code: r.status });
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
const fehlertext = e => e.code === 401 || e.code === 403 ? 'Intervals.icu rejects this key.' : e.code === 429 ? 'Too many requests. Wait a moment and try again.'
  : e.code ? `Intervals.icu isn’t responding properly right now (${e.code}).` : 'No connection to Intervals.icu.';

// ---------- Datum ----------
const zwei = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
const tag = s => { const [j, m, t] = s.slice(0, 10).split('-').map(Number); return new Date(j, m - 1, t); };
const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const montag = d => plus(d, -((d.getDay() + 6) % 7));
const heute = () => lokal && frage.get('heute') ? tag(frage.get('heute')) : tag(iso(new Date()));
const fmt = (d, o) => new Intl.DateTimeFormat('en-GB', o).format(d);
const kurz = d => fmt(d, { day: 'numeric', month: 'short' });

// ---------- Sportarten ----------
const art = t => /Run/.test(t) ? 'lauf' : /Ride|Cycl/.test(t) ? 'rad' : /Weight|Workout|Strength/.test(t) ? 'kraft' : 'andere';
const NAME = { Soccer: 'Football', OpenWaterSwim: 'Swim', Swim: 'Swim', Walk: 'Walk', Hike: 'Hike' };
const VORLAGE = { Run: ['Base endurance', 'Tempo', 'Intervals 4×4', 'Intervals 5×3', 'Intervals 10×1'], Ride: ['Base endurance', 'Tempo', 'Intervals 4×4', 'Intervals 5×3', 'Intervals 10×1'], WeightTraining: ['Push', 'Pull', 'Upper body', 'Legs', 'Full body'], Soccer: ['Training', 'Match'], Other: [] };
const artname = t => ({ lauf: 'Run', rad: 'Bike', kraft: 'Strength' })[art(t)] || NAME[t] || 'Workout';
const farbe = a => `var(--${a})`;
const min = s => Math.round((s || 0) / 60);
const dauer = s => { const m = min(s); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const km = m => (m / 1000).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' km';
const pace = a => { if (!a.distance || !a.moving_time) return '–'; if (art(a.type) === 'rad') return (a.distance / a.moving_time * 3.6).toFixed(1) + ' km/h'; if (art(a.type) !== 'lauf') return '–'; const s = Math.round(a.moving_time / a.distance * 1000); return `${Math.floor(s / 60)}:${zwei(s % 60)} /km`; };

// ---------- Zustand ----------
let akt = [], plan = [], well = [], maxpuls = 190, ruhepuls = 50, stelle = heute(), geladenVon, geladenBis, geholt, vorname = '';

const FERTIG = ['done', 'erledigt'], erledigt = e => (e.tags || []).some(t => FERTIG.includes(t)) || !!gemacht(e);
// Eine Aktivitaet zaehlt nur fuer eine geplante Einheit: erst feste Verknuepfung, sonst am selben Tag die n-te einer Sportart zur n-ten geplanten.
const fest = e => akt.find(a => a.id === e.paired_activity_id || (a.paired_event_id && a.paired_event_id === e.id));
function gemacht(e) {
  const f = fest(e); if (f) return f;
  const gleich = x => x.start_date_local.slice(0, 10) === e.start_date_local.slice(0, 10) && art(x.type) === art(e.type);
  const p = plan.filter(x => gleich(x) && !fest(x)), frei = akt.filter(x => gleich(x) && !plan.some(y => fest(y) === x)).sort((x, y) => x.start_date_local < y.start_date_local ? -1 : 1);
  // Zu kurz fuer das Geplante (unter der Haelfte) zaehlt nicht als erledigt, sondern als eigenes Training.
  const passt = (x, y) => (y.moving_time || 0) >= Math.max(300, (x.moving_time || 0) / 2), belegt = new Set(); let treffer;
  for (const x of p) { const y = frei.find(z => !belegt.has(z) && passt(x, z)); if (y) belegt.add(y); if (x === e) { treffer = y; break; } }
  return treffer;
}
// Nachgeholt: Eine verpasste Einheit rueckt auf den Tag, an dem in derselben Woche spaeter ein passendes Training ohne eigenen Plan stattfand.
// Das gilt nur fuer die Anzeige, im Kalender bei Intervals.icu bleibt alles, wie es ist.
function nachholen() {
  for (const e of plan) if (e.geplant) { e.start_date_local = e.geplant; e.paired_activity_id = e.paarVorher; delete e.geplant; delete e.paarVorher; }
  const tagVon = x => x.start_date_local.slice(0, 10), h = iso(heute()), belegt = new Set(plan.map(gemacht).filter(Boolean));
  const rueckt = (e, a) => { e.geplant = e.start_date_local; e.paarVorher = e.paired_activity_id; e.start_date_local = tagVon(a) + 'T00:00:00'; e.paired_activity_id = a.id; belegt.add(a); };
  for (const e of [...plan].sort((x, y) => x.start_date_local < y.start_date_local ? -1 : 1)) {
    const d = tagVon(e), f = fest(e); if (f) { if (tagVon(f) !== d) rueckt(e, f); continue; } if (d >= h || erledigt(e)) continue;
    const ende = iso(plus(montag(tag(d)), 6)), a = akt.filter(x => !belegt.has(x) && art(x.type) === art(e.type) && tagVon(x) > d && tagVon(x) <= ende && (x.moving_time || 0) >= Math.max(300, (e.moving_time || 0) / 2)).sort((x, y) => x.start_date_local < y.start_date_local ? -1 : 1)[0];
    if (a) rueckt(e, a);
  }
  plan.sort((x, y) => x.start_date_local < y.start_date_local ? -1 : 1);
}

async function planLaden(von, bis) {
  const neu = await api(`/events?oldest=${iso(von)}&newest=${iso(bis)}&category=WORKOUT`);
  const ids = new Set(neu.map(e => e.id));
  plan = [...plan.filter(e => !ids.has(e.id) && !(e.start_date_local.slice(0, 10) >= iso(von) && e.start_date_local.slice(0, 10) <= iso(bis))), ...neu].sort((a, b) => a.start_date_local < b.start_date_local ? -1 : 1);
  geladenVon = !geladenVon || von < geladenVon ? von : geladenVon; geladenBis = !geladenBis || bis > geladenBis ? bis : geladenBis; if (geholt) nachholen();
}
// Schlaf, HFV, Ruhepuls und Schritte kommen direkt von Garmin, wenn sie auf diesem PC liegen. Intervals.icu fuellt die Luecken.
let wellRoh = [];
function mischen() {
  const g = window.GARMIN && !window.GARMIN.beispiel ? window.GARMIN.tage : {}, m = new Map(wellRoh.map(x => [x.id, x])), h = iso(heute());
  for (const [d, t] of Object.entries(g)) { if (d > h) continue; const x = { ...(m.get(d) || { id: d }) }, s = (t.tief || 0) + (t.kern || 0) + (t.rem || 0); if (s) { x.sleepSecs = s; if (t.score) x.sleepScore = t.score; } if (t.hrv) x.hrv = t.hrv; if (t.rpuls) x.restingHR = t.rpuls; if (t.schritte) x.steps = Math.max(t.schritte, x.steps || 0); m.set(d, x); }
  well = [...m.values()].sort((x, y) => x.id < y.id ? -1 : 1);
}
async function laden() {
  const h = heute(), jahr = iso(plus(h, -365));
  const [p, a, w] = await Promise.all([api(''), api(`/activities?oldest=${jahr}&newest=${iso(plus(h, 1))}`), api(`/wellness?oldest=${jahr}&newest=${iso(h)}`), planLaden(plus(h, -45), plus(h, 75))]);
  const lauf = (p.sportSettings || []).find(s => (s.types || []).includes('Run')); if (lauf && lauf.max_hr) maxpuls = lauf.max_hr; vorname = p.firstname || ''; ruhepuls = p.icu_resting_hr || 50;
  akt = a.filter(x => x.start_date_local && x.type).sort((x, y) => x.start_date_local < y.start_date_local ? 1 : -1); wellRoh = w; garminSetzen(); geholt = new Date(); nachholen();
}

// ---------- Schritte einer Einheit ----------
function schritte(text) {
  const g = []; let akt = null, mal = 1;
  for (const z of (text || '').split('\n').map(s => s.trim())) {
    const w = z.match(/^(?:.*\s)?(\d+)x$/i);
    if (!z) { mal = 1; akt = null; } else if (w) { mal = +w[1]; akt = null; }
    else if (z.startsWith('-')) {
      const s = z.slice(1).trim(), d = s.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?(?=\s|$)/g)?.find(x => x) || '';
      const [, h, m, sek] = d.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/) || [], p = s.match(/(\d+)(?:-(\d+))?%\s*HR/i);
      if (!akt) g.push(akt = { mal, liste: [] });
      akt.liste.push({ name: d ? s.slice(0, s.indexOf(d)).trim() : s, sek: (+h || 0) * 3600 + (+m || 0) * 60 + (+sek || 0), von: p ? +p[1] : null, bis: p ? +(p[2] || p[1]) : null });
    }
  }
  return g;
}
const worte = t => (t || '').split('\n').filter(z => z.trim() && !z.trim().startsWith('-') && !/^\s*\d+x\s*$/i.test(z)).join(' ');
function profil(e) {
  const s = schritte(e.description).flatMap(g => Array.from({ length: g.mal }, () => g.liste).flat()).filter(x => x.sek);
  if (!s.length) return '';
  return `<div class="profil" role="img" aria-label="Workout profile: tall bars are hard">${s.map(x => { const p = x.bis ? (x.von + x.bis) / 2 : 60; return `<i class="${p >= 77 ? 'hart' : p >= 64 ? 'mittel' : ''}" style="--b:${x.sek};height:${Math.max(16, Math.min(100, (p - 45) * 2.3))}%"></i>`; }).join('')}</div>`;
}
// Fuenf Zonen in Zehnerschritten vom Maximalpuls, wie sie Garmin ab Werk nutzt.
const zone = p => p < 60 ? 1 : p < 70 ? 2 : p < 80 ? 3 : p < 90 ? 4 : 5;
// Ein Zielbereich zaehlt zu der Zone, in der er am meisten liegt; bei Gleichstand zur niedrigeren.
const zoneVon = x => [0, 60, 70, 80, 90].map((u, i, l) => Math.min(x.bis, l[i + 1] ?? 101) - Math.max(x.von, u)).reduce((b, w, i, l) => w > l[b] ? i : b, 0) + 1;
const zoneText = x => x?.bis ? `Zone ${zoneVon(x)}` : '';
const puls = x => x.bis ? `${zoneText(x)}, HR ${Math.round(x.von * maxpuls / 100)}–${Math.round(x.bis * maxpuls / 100)}` : '';
const zeit = s => s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)}:${zwei(s % 60)} min` : `${s / 60} min`;
const schrittliste = e => { const g = schritte(e.description); return g.length ? `<ul class="schritte">${g.map(b => (b.mal > 1 ? `<li class="mal">${b.mal} times</li>` : '') + b.liste.map(x => `<li class="${b.mal > 1 ? 'in' : ''}">${esc(x.name || 'Step')}, ${zeit(x.sek)}<span>${puls(x)}</span></li>`).join('')).join('')}</ul>` : ''; };

const HANTEL = '<svg viewBox="0 0 640 260" aria-hidden="true"><g fill="currentColor"><rect x="20" y="122" width="600" height="16" rx="8"/><rect x="92" y="30" width="44" height="200" rx="9"/><rect x="144" y="56" width="32" height="148" rx="8" opacity=".6"/><rect x="50" y="78" width="34" height="104" rx="8" opacity=".35"/><rect x="504" y="30" width="44" height="200" rx="9"/><rect x="464" y="56" width="32" height="148" rx="8" opacity=".6"/><rect x="556" y="78" width="34" height="104" rx="8" opacity=".35"/></g></svg>';
const GEMACHT = '<svg viewBox="0 0 240 120" aria-hidden="true"><circle cx="120" cy="60" r="50" fill="none" stroke="currentColor" stroke-width="9" opacity=".45"/><path d="M97 62l16 16 31-35" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const RUHE = '<svg viewBox="0 0 640 260" aria-hidden="true"><g fill="currentColor"><circle cx="430" cy="170" r="88" opacity=".85"/><path d="M0 260V206q90-46 190-14t210-4q110-30 240 22v50z" opacity=".28"/><path d="M0 260v-22q150-34 320-10t320-12v44z" opacity=".5"/></g></svg>';

// ---------- Einstellungen: bleiben nur in diesem Browser ----------
const EIN = 'training.einstellungen';
const FARBEN = { orange: ['Orange', '#ff8a1f'], gelb: ['Yellow', '#ffd60a'], gruen: ['Green', '#30d158'], tuerkis: ['Cyan', '#5ac8f5'], blau: ['Blue', '#3f9bff'], lila: ['Purple', '#c77dff'], pink: ['Pink', '#ff5c8a'], rot: ['Red', '#ff6259'] };
const KARTEN = { woche: 'This week', training: 'Today', ziele: 'Daily goals', spruch: 'Motivational line' };
const WERTE = { erholung: 'Readiness', vo2: 'VO2max', serie: 'Streak', hfv: 'HRV', rpuls: 'Resting HR', schlaf: 'Sleep', akku: 'Body Battery', stress: 'Stress', fitalter: 'Fitness age', fuenf: '5 km forecast', schritte: 'Steps', ausdauer: 'Endurance this week', fitness: 'Fitness', naechstes: 'Next workout', gewicht: 'Weight', gym: 'Gym this month' };
const STANDARD = { name: '', akzent: 'orange', lauf: 'orange', rad: 'blau', kraft: 'gruen', dunkel: 20, schlaf: 7, schritte: 8000, vergleich: '', karten: Object.keys(KARTEN), werte: Object.keys(WERTE), aus: ['fitalter', 'fuenf', 'schritte', 'ausdauer', 'fitness', 'naechstes', 'gewicht', 'gym'] };
let ein = { ...STANDARD };
try { ein = { ...STANDARD, ...JSON.parse(localStorage.getItem(EIN)) }; } catch { }
// Unbekanntes verwerfen, Neues hinten anfuegen.
for (const [k, alle] of [['karten', KARTEN], ['werte', WERTE]]) ein[k] = [...new Set([...(Array.isArray(ein[k]) ? ein[k] : []).filter(x => x in alle), ...Object.keys(alle)])];
if (!Array.isArray(ein.aus)) ein.aus = STANDARD.aus;
// Neue Kacheln, die es beim letzten Speichern noch nicht gab, bleiben aus.
if (!ein.stand) ein.aus = [...new Set([...ein.aus, 'gewicht', 'gym'])]; if ((ein.stand || 0) < 3) ein.aus = [...new Set([...ein.aus, 'fitalter'])]; ein.stand = 3; for (const k of ['akzent', 'lauf', 'rad', 'kraft']) if (!FARBEN[ein[k]]) ein[k] = STANDARD[k];
const an = id => !ein.aus.includes(id);
function einSetzen(neu) { Object.assign(ein, neu); try { localStorage.setItem(EIN, JSON.stringify(ein)); } catch { melde('The browser isn’t saving your settings.'); } aussehen(); if (geholt) { zeigeHeute(); } }
function aussehen() { const s = document.documentElement.style; for (const k of ['akzent', 'lauf', 'rad', 'kraft']) s.setProperty('--' + k, FARBEN[ein[k]][1]); s.setProperty('--dunkel', ein.dunkel / 100); }
function zeigeEinstellungen() {
  const reihe = (art, namen) => ein[art].map((id, i) => `<div class="reihe"><span>${namen[id]}</span><span class="knoepfe">${id === 'spruch' ? '' : `<button type="button" class="rund" data-rauf="${art}:${id}" aria-label="Move ${namen[id]} up"${i ? '' : ' disabled'}>↑</button><button type="button" class="rund" data-runter="${art}:${id}" aria-label="Move ${namen[id]} down"${i < ein[art].filter(x => x !== 'spruch').length - 1 ? '' : ' disabled'}>↓</button>`}<button type="button" class="schalter" role="switch" data-an="${id}" aria-checked="${an(id)}" aria-label="Show ${namen[id]}"></button></span></div>`).join('');
  $('#e-karten').innerHTML = reihe('karten', KARTEN); $('#e-werte').innerHTML = reihe('werte', WERTE);
  $('#e-farben').innerHTML = [['akzent', 'Accent'], ['lauf', 'Running'], ['rad', 'Cycling'], ['kraft', 'Strength']].map(([k, n]) => `<div class="reihe farbreihe"><span>${n}</span><span class="tupfen" role="group" aria-label="${n}">${Object.entries(FARBEN).map(([f, [t, c]]) => `<button type="button" data-farbe="${k}:${f}" style="background:${c}" aria-label="${t}" aria-pressed="${ein[k] === f}"></button>`).join('')}</span></div>`).join('');
  $('#ab').textContent = 'Sign out'; delete $('#ab').dataset.sicher;
  $('#todoist-an').textContent = tdKey ? 'Todoist, connected' : 'Todoist, connect it in Game Plan'; $('#todoist-ab').hidden = !tdKey; $('#garmin-an').textContent = window.GARMIN && !window.GARMIN.beispiel ? `Garmin, updated ${kurz(tag(window.GARMIN.stand))} ${window.GARMIN.stand.slice(11)}` : 'Garmin, connect it in Recovery'; $('#kalender-an').textContent = kalStand ? `iPhone calendar, updated ${kurz(tag(kalStand))} ${kalStand.slice(11)}` : 'iPhone calendar, not connected';
  $('#e-dunkel').value = ein.dunkel; $('#e-name').value = ein.name || vorname; $('#e-schlaf').value = ein.schlaf; $('#e-schritte').value = ein.schritte;
}
$('#e-dunkel').addEventListener('input', ev => einSetzen({ dunkel: +ev.target.value }));
$('#e-name').addEventListener('change', ev => einSetzen({ name: ev.target.value.trim() }));
for (const [id, k, lo, hi] of [['#e-schlaf', 'schlaf', 4, 12], ['#e-schritte', 'schritte', 1000, 50000]]) $(id).addEventListener('change', ev => { const v = +ev.target.value; if (v) einSetzen({ [k]: Math.max(lo, Math.min(hi, v)) }); ev.target.value = ein[k]; });
$('#vergleich').addEventListener('input', ev => { if (ev.target.value >= '2000' && ev.target.value <= iso(heute())) { einSetzen({ vergleich: ev.target.value }); zeigeFortschritt(); } });
aussehen();

// ---------- Startseite ----------
const amTag = d => plan.filter(e => e.start_date_local.slice(0, 10) === iso(d));
const SPRUCH = {
  hart: ['The last rep makes the difference.', 'Push through now, still run in minute 80.', 'Short and hard. Then it’s done.', 'Today you move your limit.'],
  lauf: ['Run slow to get fast.', 'Heart rate down, fitness up.', 'Every easy kilometre counts.', 'Patience is training too.'],
  rad: ['Today you build the engine.', 'Pedal by pedal, more air.', 'Heart rate down, fitness up.', 'Consistency beats intensity.'],
  kraft: ['Strength comes set by set.', 'Showing up is the hardest part.', 'One more rep than last time.', 'No luck. Just work.'],
  ruhe: ['You get stronger while you rest.', 'Feet up. Fitness follows.', 'Today’s winner sleeps well.', 'Rest is part of the plan.'] };
const istHart = e => schritte(e.description).some(g => g.mal > 1 && g.liste.some(x => x.von >= 77));
// Trainingsart: beim Plan aus den Schritten, sonst aus dem Verlauf (Intervalle) und dem Schnittpuls.
const ARTEN = 'training.types'; let arten = {}; try { arten = JSON.parse(localStorage.getItem(ARTEN)) || {}; } catch { }
function inhalt(e, a) {
  if (e) {
    if (art(e.type) === 'kraft') return e.name;
    if (art(e.type) === 'andere') return e.name.replace(/^(Football|Fußball), /, '');
    const g = schritte(e.description), hart = g.find(b => b.mal > 1 && b.liste.some(x => x.von >= 77));
    if (hart) return `Intervals ${hart.mal}×${min(hart.liste.find(x => x.von >= 77).sek)} min`;
    if (g.some(b => b.mal === 1 && b.liste.some(x => x.von >= 77))) return 'Tempo';
    return g.some(b => b.mal > 1) ? 'Base endurance with strides' : 'Base endurance';
  }
  const p = plan.find(x => gemacht(x) === a); if (p) return inhalt(p);
  if (art(a.type) === 'kraft') return /^(Krafttraining|Kraft)$/.test(a.name) ? 'Strength training' : a.name || '';
  if (!['lauf', 'rad'].includes(art(a.type))) return '';
  if (arten[a.id]) return arten[a.id];
  if (!a.average_heartrate) return '';
  const q = a.average_heartrate / maxpuls; return q <= .74 ? 'Base endurance' : q <= .87 ? 'Tempo' : 'Race pace';
}
// Sucht mindestens drei aehnlich lange harte Stuecke mit Pausen dazwischen. Laufen nach Tempo, Radfahren nach Watt oder Puls.
function intervalle(st, sport) {
  const hol = n => st.find(x => x.type === n)?.data, t = hol('time'), hf = hol('heartrate'), v = hol('velocity_smooth'), wa = hol('watts');
  const mitWatt = sport === 'rad' && wa?.some(x => x > 60), sig = sport === 'lauf' ? v : mitWatt ? wa : hf; if (!t || !sig || t.length < 300) return '';
  const R = 5, n = Math.floor(t[t.length - 1] / R), roh = new Array(n).fill(null); t.forEach((s, i) => { const k = Math.floor(s / R); if (k < n && sig[i] != null && (sport !== 'lauf' || sig[i] > .6)) roh[k] = sig[i]; });
  const w = sport === 'lauf' ? 2 : 1, y = roh.map((_, i) => { const l = roh.slice(Math.max(0, i - w), i + w + 1).filter(x => x != null); return l.length ? mitt(l) : null; }), da = y.filter(x => x != null).sort((p, q) => p - q); if (da.length < 60) return '';
  let c1 = da[Math.floor(da.length * .2)], c2 = da[Math.floor(da.length * .9)];
  for (let i = 0; i < 12; i++) { const m = (c1 + c2) / 2, u = da.filter(x => x <= m), o = da.filter(x => x > m); if (!u.length || !o.length) return ''; c1 = mitt(u); c2 = mitt(o); }
  if (sport === 'lauf' ? c2 / c1 < 1.2 : mitWatt ? c2 / c1 < 1.35 : c2 - c1 < 14 || c2 < maxpuls * .78) return '';
  const g = c2 - c1, m = (c1 + c2) / 2, st2 = []; let an = null;
  y.forEach((x, i) => { if (x == null) return; if (an == null && x > m + g * .1) an = i; else if (an != null && x < m - g * .1) { st2.push([an, i]); an = null; } }); if (an != null) st2.push([an, y.length]);
  const lang = st2.map(([p, q]) => (q - p) * R).filter(s => s >= 15); if (lang.length < 3) return '';
  const med = lang.slice().sort((p, q) => p - q)[Math.floor(lang.length / 2)], gut = lang.filter(s => s > med * .65 && s < med * 1.45);
  if (gut.length < 3 || gut.length < lang.length * .7 || med > 720) return '';
  const s = mitt(gut), hart = !hf || Math.max(...hf) >= maxpuls * .8;
  return hart ? `Intervals ${gut.length}×${s >= 50 ? `${Math.max(1, Math.round(s / 60))} min` : `${Math.round(s / 5) * 5} s`}` : 'Base endurance with strides';
}
// Verlauf jeder Einheit ohne Plan einmal holen und das Ergebnis merken.
async function artenErkennen() {
  const offen = akt.slice(0, 60).filter(a => ['lauf', 'rad'].includes(art(a.type)) && !(a.id in arten) && a.moving_time >= 600 && String(a.source || '') !== 'MANUAL' && !plan.some(e => gemacht(e) === a)); if (!offen.length) return;
  for (const a of offen) try { arten[a.id] = intervalle(await api(`/activity/${encodeURIComponent(a.id)}/streams.json?types=time,heartrate,velocity_smooth,watts`, {}, true), art(a.type)); } catch (e) { if (e.code === 429 || !e.code) break; arten[a.id] = ''; }
  try { localStorage.setItem(ARTEN, JSON.stringify(arten)); } catch { } zeigeWoche(); zeigeLetzte();
}
const kurzart = t => /^Intervals/.test(t) ? 'Intervals' : /^Base/.test(t) ? 'Base' : /tempo|race/i.test(t) ? 'Tempo' : t;
const titel = (e, a) => { const t = e || a, i = inhalt(e, a); return art(t.type) === 'kraft' ? i || 'Strength' : [artname(t.type), i].filter(Boolean).join(', '); };
const spruch = (e, d) => { const l = SPRUCH[!e ? 'ruhe' : art(e.type) === 'kraft' ? 'kraft' : istHart(e) ? 'hart' : art(e.type) === 'rad' ? 'rad' : 'lauf']; return l[Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5) % l.length]; };
const mitt = l => l.reduce((a, b) => a + b, 0) / l.length;
// Erholung 0 bis 100: Schlaf, HFV und Ruhepuls der letzten Nacht gegen den eigenen Schnitt. 70 ist normal.
function erholung(tagD = heute()) {
  const h = iso(tagD), t = well.find(x => x.id === h), frueher = well.filter(x => x.id < h).slice(-60), teile = [];
  const gegen = (k, vz) => { const w = frueher.filter(x => x.sleepSecs && x[k]).map(x => x[k]); if (!t?.[k] || w.length < 7) return null; const m = mitt(w), s = Math.max(m * .04, Math.sqrt(mitt(w.map(v => (v - m) ** 2)))); return { ist: t[k], sonst: m, punkte: Math.max(0, Math.min(100, 70 + vz * 18 * (t[k] - m) / s)) }; };
  const hrv = gegen('hrv', 1), rp = t?.sleepSecs ? gegen('restingHR', -1) : null, sl = t?.sleepSecs ? (t.sleepScore || Math.min(100, t.sleepSecs / 288)) : null;
  if (hrv) teile.push([hrv.punkte, 2]); if (rp) teile.push([rp.punkte, 1]); if (sl != null) teile.push([sl, 2]);
  // Ein einzelner Wert reicht nicht fuer ein Urteil.
  return { t, hrv, rp, sl, wert: teile.length > 1 ? Math.round(teile.reduce((s, [p, g]) => s + p * g, 0) / teile.reduce((s, x) => s + x[1], 0)) : null };
}
// Kleine Verlaufslinie in einer Kachel.
function verlauf(w, f) {
  if (w.length < 2) return '';
  const lo = Math.min(...w), sp = Math.max(...w) - lo || 1, p = w.map((v, i) => `${(i / (w.length - 1) * 100).toFixed(1)} ${(27 - (v - lo) / sp * 22).toFixed(1)}`).join('L');
  return `<svg class="linie" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true"><path d="M0 32L${p}L100 32z" fill="${f}" opacity=".16"/><path d="M${p}" fill="none" stroke="${f}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
// Wie viele geplante Einheiten hintereinander erledigt sind. Heute zaehlt erst mit, wenn es erledigt ist.
function serie() {
  const h = iso(heute()); let n = 0;
  for (const e of plan.filter(e => e.start_date_local.slice(0, 10) <= h).reverse()) { if (erledigt(e)) n++; else if (e.start_date_local.slice(0, 10) < h) break; }
  return n;
}
function zeigeZiele(l, t) {
  const fertig = l.filter(erledigt).length, z = [
    ...(l.length ? [{ n: l.map(e => art(e.type) === 'kraft' ? e.name : artname(e.type)).join(', '), w: fertig === l.length ? 'done' : 'open', p: fertig / l.length, f: 'var(--akzent)' }] : []),
    { n: 'Sleep', w: t?.sleepSecs ? `${Math.floor(Math.round(t.sleepSecs / 60) / 60)}h${zwei(Math.round(t.sleepSecs / 60) % 60)} of ${ein.schlaf.toLocaleString('en-GB')} h` : `– of ${ein.schlaf.toLocaleString('en-GB')} h`, p: (t?.sleepSecs || 0) / 3600 / ein.schlaf, f: '#c77dff' },
    { n: 'Steps', w: t?.steps ? `${t.steps.toLocaleString('en-GB')} of ${ein.schritte.toLocaleString('en-GB')}` : `– of ${ein.schritte.toLocaleString('en-GB')}`, p: (t?.steps || 0) / ein.schritte, f: '#5ac8f5' }];
  const ok = z.filter(x => x.p >= 1).length;
  $('#ziele').innerHTML = `<div class="zeile"><h3>Daily goals</h3><p>${ok} of ${z.length}</p></div><svg class="ringe" viewBox="0 0 140 140" role="img" aria-label="${ok} of ${z.length} goals reached">${z.map((x, i) => { const R = 61 - i * 17; return `<circle cx="70" cy="70" r="${R}" style="stroke:${x.f};opacity:.22"/>${x.p > 0 ? `<circle cx="70" cy="70" r="${R}" pathLength="100" transform="rotate(-90 70 70)" style="stroke:${x.f};stroke-dasharray:${Math.min(100, x.p * 100)} 200"/>` : ''}`; }).join('')}</svg><ul>${z.map(x => `<li><i style="background:${x.f}"></i><span>${esc(x.n)}</span><small>${x.p >= 1 ? '✓ ' : ''}${esc(x.w)}</small></li>`).join('')}</ul>`;
}
// 5-km-Zeit in Sekunden, geschaetzt aus Tempo (Steigung herausgerechnet) und Puls eines Laufs, umgelegt auf 90 % Maximalpuls.
const zeit5 = a => 5000 / ((a.gap || a.distance / a.moving_time) * (maxpuls * .9 - ruhepuls) / (a.average_heartrate - ruhepuls));
const laeufe5 = () => akt.filter(a => art(a.type) === 'lauf' && a.distance >= 3000 && a.moving_time && a.average_heartrate > ruhepuls + 40).map(a => ({ d: tag(a.start_date_local), w: zeit5(a), a })).reverse();
const uhr = s => `${Math.floor(Math.round(s) / 60)}:${zwei(Math.round(s) % 60)}`;
const kachel = (titel, zahl, text, linie = '') => `<h3>${titel}</h3><p class="zahl">${zahl}</p><p>${text}</p>${linie}`;
// Halbkreis mit Zahl; p = Fuellung in Prozent.
const bogen = (name, zahl, p, f) => `<svg viewBox="0 0 120 68" role="img" aria-label="${name} ${zahl ?? 'no value'}"><path d="M10 60a50 50 0 0 1 100 0" class="bogen"/>${zahl == null || p < 1 ? '' : `<path d="M10 60a50 50 0 0 1 100 0" pathLength="100" class="bogen" style="stroke:${f};stroke-dasharray:${Math.min(100, p)} 200"/>`}<text x="60" y="60" text-anchor="middle" class="ring">${zahl ?? '–'}</text></svg>`;
// Fitnessalter von Garmin, aeltester Wert zuerst.
const fitWerte = () => Object.entries(G()).filter(([d, t]) => t.fit?.alter && d <= iso(heute())).sort((x, y) => x[0] < y[0] ? -1 : 1).map(([d, t]) => ({ d: tag(d), w: t.fit.alter, f: t.fit }));
const fitWort = f => { const j = f.echt - f.alter, n = Math.abs(j).toFixed(1); return n < .5 ? 'Matches your age' : `${n} years ${j > 0 ? 'younger' : 'older'}`; };
// Jede Kachel liefert ihren Inhalt; k enthaelt die Werte von heute.
const KACHEL = {
  erholung({ r, e }) {
    const w = r.wert, wort = w == null ? '' : w >= 75 ? 'Well recovered' : w >= 55 ? 'Normal' : 'Tired', rat = w == null ? 'Wear your watch at night to see your score each morning.' : !e ? 'Enjoy the rest day and sleep well.' : w >= 75 ? istHart(e) ? 'You can push hard today.' : 'Ready for your plan.' : w >= 55 ? 'Stick to your plan.' : istHart(e) ? 'Better move the intervals.' : 'Take it easy today.';
    return `${bogen('Readiness', w, w, w >= 75 ? '#30d158' : w >= 55 ? '#ffd60a' : '#ff6259')}<div><h3>Readiness</h3>${wort ? `<p class="stark">${wort}</p>` : ''}<p>${rat}</p></div>`;
  },
  vo2() { const vo = well.filter(x => x.vo2max), v = vo[vo.length - 1]; return kachel('VO2max', v ? Math.round(v.vo2max) : '–', v ? `Measured ${kurz(tag(v.id))}` : 'Comes after a run with heart rate', verlauf(vo.map(x => x.vo2max), '#ff8a1f')); },
  serie() { const s = serie(); return kachel('Streak', s, s ? `${s === 1 ? 'workout' : 'workouts'} in a row` : 'Starts with your next workout'); },
  hfv({ r, naechte }) { return kachel('HRV', r.t?.hrv ? Math.round(r.t.hrv) + '<small> ms</small>' : '–', r.hrv ? `⌀ ${Math.round(r.hrv.sonst)}` : 'No data today', verlauf(naechte.filter(x => x.hrv).map(x => x.hrv), '#30d158')); },
  rpuls({ r, naechte }) { return kachel('Resting HR', r.t?.restingHR ?? '–', r.rp ? `⌀ ${Math.round(r.rp.sonst)}` : r.t?.restingHR ? 'Not measured overnight' : 'No data today', verlauf(naechte.filter(x => x.sleepSecs && x.restingHR).map(x => x.restingHR), '#ff5c8a')); },
  schlaf({ r, h }) {
    const sl = r.t?.sleepSecs, sieben = [6, 5, 4, 3, 2, 1, 0].map(i => { const d = plus(h, -i); return { d, s: well.find(y => y.id === iso(d))?.sleepSecs || 0 }; });
    return `<button type="button" class="flaeche" data-nacht="" aria-label="Open sleep"></button><div>${kachel('Sleep', sl ? `${Math.floor(sl / 3600)}<small> h </small>${zwei(Math.floor(sl % 3600 / 60))}<small> min</small>` : '–', sl ? r.t.sleepScore ? `Sleep Score ${Math.round(r.t.sleepScore)}` : 'Last night' : 'No data today')}</div><div class="naechte">${sieben.map(x => `<div title="${kurz(x.d)}: ${x.s ? dauer(x.s) : 'no data'}"><i class="${x.s >= ein.schlaf * 3600 ? 'gut' : ''}" style="height:${x.s ? Math.max(8, Math.min(100, x.s / 360)) : 3}%"></i><span>${fmt(x.d, { weekday: 'narrow' })}</span></div>`).join('')}</div>`;
  },
  akku() { const t = G()[iso(heute())], l = Object.entries(G()).filter(x => x[1].bmax).slice(-14).map(x => x[1].bmax); return kachel('Body Battery', t?.bjetzt ?? '–', t?.bmax ? `Peak today ${t.bmax}` : 'No data today', verlauf(l, '#5ac8f5')); },
  fitalter() { const l = fitWerte(), v = l[l.length - 1]; return kachel('Fitness age', v ? v.w.toFixed(1) : '–', v ? fitWort(v.f) : 'No data yet', verlauf(l.map(x => x.w), '#ff9f45')); },
  stress() { const t = G()[iso(heute())], l = Object.entries(G()).filter(x => x[1].stress).slice(-14).map(x => x[1].stress); return kachel('Stress', t?.stress ?? '–', t?.stress ? stressWort(t.stress) : 'No data today', verlauf(l, '#ff9f45')); },
  fuenf() { const l = laeufe5(), v = l[l.length - 1]; return kachel('5 km forecast', v ? uhr(v.w) : '–', v ? `Estimated ${kurz(v.d)}` : 'Comes after a run of 3 km or more', verlauf(l.map(x => -x.w), '#5ac8f5')); },
  schritte({ r, naechte }) { return kachel('Steps', r.t?.steps ? r.t.steps.toLocaleString('en-GB') : '–', `Goal ${ein.schritte.toLocaleString('en-GB')}`, verlauf(naechte.filter(x => x.steps).map(x => x.steps), '#5ac8f5')); },
  ausdauer({ woche }) { const w = wochen(), soll = woche.flatMap(amTag).filter(e => art(e.type) !== 'kraft').reduce((s, e) => s + min(e.moving_time), 0); return kachel('Endurance', Math.round(w[11].summe) + '<small> min</small>', soll ? `${soll} min planned` : 'This week', verlauf(w.map(x => x.summe), '#ff8a1f')); },
  fitness() { const c = well.filter(x => x.ctl != null).slice(-90), v = c[c.length - 1]; return kachel('Fitness', v ? Math.round(v.ctl) : '–', 'Rises when you train regularly', verlauf(c.map(x => x.ctl), '#c77dff')); },
  gewicht() { const g = well.filter(x => x.weight), v = g[g.length - 1], alt = g.filter(x => v && x.id <= iso(plus(tag(v.id), -25))).pop(), d = v && alt ? v.weight - alt.weight : null, k1 = x => x.toLocaleString('en-GB', { maximumFractionDigits: 1 }); return kachel('Weight', v ? k1(v.weight) + '<small> kg</small>' : '–', v ? d == null ? `Measured ${kurz(tag(v.id))}` : `${d > 0 ? '+' : d < 0 ? '−' : '±'}${k1(Math.abs(d))} kg since ${kurz(tag(alt.id))}` : 'Enter it in Garmin Connect', verlauf(g.map(x => x.weight), '#5ac8f5')); },
  gym({ h }) { const m = iso(h).slice(0, 7), n = [...(gym?.beispiel ? [] : krafttage())].filter(([d, x]) => d.startsWith(m) && !x.offen).length; return kachel('Gym', n, `${n === 1 ? 'workout' : 'workouts'} in ${fmt(h, { month: 'long' })}`); },
  naechstes({ h }) { const n = plan.find(x => x.start_date_local.slice(0, 10) > iso(h)); return `<h3>Next workout</h3><p class="stark">${n ? esc(titel(n)) : 'Nothing planned'}</p><p>${n ? fmt(tag(n.start_date_local), { weekday: 'long', day: 'numeric', month: 'short' }) : ''}</p>`; }
};
// Woche zum Blaettern. Balkenhoehe = Minuten, Kraft ohne feste Dauer bekommt eine Einheitshoehe.
function zeigeWoche() {
  const h = iso(heute()), m = montag(stelle), tage = [0, 1, 2, 3, 4, 5, 6].map(i => plus(m, i)), alle = tage.flatMap(amTag), fertig = alle.filter(erledigt).length, ab = Math.round((m - montag(heute())) / 6048e5);
  const mins = x => min(x.a?.moving_time || x.e?.moving_time) || 40;
  // Geplantes und dazu Aktivitaeten, die in keinem Plan standen.
  const inhalte = tage.map(d => { const p = amTag(d).map(e => ({ e, a: gemacht(e) })), da = new Set(p.map(x => x.a?.id)); return [...p, ...akt.filter(a => a.start_date_local.slice(0, 10) === iso(d) && !da.has(a.id)).map(a => ({ a }))]; });
  const hoch = Math.max(45, ...inhalte.map(l => l.reduce((s, x) => s + mins(x), 0)));
  const zusatz = inhalte.flat().filter(x => !x.e).length;
  $('#woche').innerHTML = `<div class="zeile"><h3>${{ '-1': 'Last week', 0: 'This week', 1: 'Next week' }[ab] || `${kurz(m)} to ${kurz(plus(m, 6))}`}</h3><span class="blaettern">${ab ? '<button type="button" id="jetzt" class="still">Today</button>' : ''}<button type="button" id="plus" class="pfeil" aria-label="Add workout" title="Add workout">+</button><button type="button" id="zurueck" class="pfeil" aria-label="Previous week">‹</button><button type="button" id="vor" class="pfeil" aria-label="Next week">›</button></span></div><p>${alle.length ? `${fertig} of ${alle.length} done${zusatz ? `, ${zusatz} extra` : ''}` : zusatz ? `${zusatz} done without a plan` : 'Nothing planned'}</p>
    <div id="streifen" style="--z:${Math.max(1, ...inhalte.map(l => l.length))}">${tage.map((d, i) => `<div class="${iso(d) === h ? 'jetzt' : ''}"><div class="turm">${inhalte[i].map(x => { const t = x.e || x.a, ok = !x.e || erledigt(x.e), n = titel(x.e, x.a), kraft = art(t.type) === 'kraft'; return `<button type="button" ${x.e ? `data-auf="${esc(x.e.id)}"` : `data-akt="${esc(x.a.id)}"`} class="${art(t.type)}${ok ? ' fertig' : ''}" style="--h:${mins(x) / hoch}" title="${esc(n)}" aria-label="${esc(n)}${ok ? ', done' : ''}"><b>${kraft ? esc(/^(Upper body|Oberkörper)$/.test(n) ? 'Upper' : n) : artname(t.type)}${kraft ? '' : `<small>${esc(kurzart(inhalt(x.e, x.a)))}</small>`}</b>${ok ? '✓' : ''}</button>`; }).join('') || '<em>Rest<br>Day</em>'}</div><button type="button" class="tagknopf" data-tag="${iso(d)}" aria-label="Open ${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}">${fmt(d, { weekday: 'short' })}<small>${d.getDate()}</small></button></div>`).join('')}</div>${wochenTermine(m)}`;
}
const BREIT = ['erholung', 'schlaf'];
// Der wichtigste Schritt einer Einheit: der mit dem hoechsten Puls.
// Der haerteste Teil einer Einheit; Antritte unter 45 Sekunden zaehlen nicht.
const zielVon = e => { const l = schritte(e.description).flatMap(g => g.liste).filter(x => x.bis), k = l.filter(x => x.sek >= 45); return (k.length ? k : l).sort((a, b) => b.bis - a.bis || b.sek - a.sek)[0]; };
function zeigeHeute() {
  const h = heute(), l = amTag(h), e = l.find(x => !erledigt(x)) || l[0], r = erholung();
  $('#gruss').textContent = `Hi ${ein.name || vorname}`.trim();
  $('#datum').textContent = fmt(h, { weekday: 'long', day: 'numeric', month: 'long' });
  $('#spruch').textContent = spruch(e, h); $('#spruch').hidden = !an('spruch');
  ein.karten.forEach((id, i) => { const k = $('#' + id); if (id !== 'spruch') { k.hidden = !an(id); k.style.order = i; } });
  const n = plan.find(x => x.start_date_local.slice(0, 10) > iso(h)), nd = n && tag(n.start_date_local), wann = n && (iso(nd) === iso(plus(h, 1)) ? 'tomorrow' : fmt(nd, { weekday: 'long' }) + (nd - h > 6 * 864e5 ? ', ' + kurz(nd) : ''));
  const extra = akt.filter(a => a.start_date_local.slice(0, 10) === iso(h) && !l.some(x => gemacht(x) === a)), a0 = !e && extra[0], t0 = e || a0;
  const k = $('#training'); k.className = 'glas ' + (t0 ? art(t0.type) : 'ruhe') + (heuteTodos().length ? ' mittodos' : '');
  const ziel = e && zielVon(e), kraft = t0 && art(t0.type) === 'kraft';
  const oeffner = x => x.name !== undefined && plan.includes(x) ? `data-auf="${esc(x.id)}"` : `data-akt="${esc(x.id)}"`, rest = [...l.filter(x => x !== e), ...extra.filter(x => x !== a0)];
  k.innerHTML = `<div class="zeile"><h3>Today</h3>${t0 ? `<button type="button" class="still" ${oeffner(t0)}>View</button>` : ''}</div><h2>${t0 ? esc(kraft ? titel(e, a0) : artname(t0.type)) : 'Rest Day'}</h2>${t0 && !kraft && inhalt(e, a0) ? `<p class="stark">${esc(inhalt(e, a0))}</p>` : ''}<p>${e ? [e.moving_time ? dauer(e.moving_time) : '', zoneText(ziel), e.indoor && art(e.type) === 'rad' ? 'at the gym' : ''].filter(Boolean).join(', ') : a0 ? [a0.distance ? km(a0.distance) : '', dauer(a0.moving_time), 'done without a plan'].filter(Boolean).join(', ') : ''}</p><div class="bild">${t0 ? e && profil(e) || (kraft ? HANTEL : GEMACHT) : RUHE}</div>
    ${!t0 ? n ? `<button type="button" class="naechst ${art(n.type)}" data-auf="${esc(n.id)}"><small>Next workout: ${wann}</small><b>${esc(titel(n))}</b>${n.moving_time ? `<span>${dauer(n.moving_time)}${zielVon(n) ? `, ${zoneText(zielVon(n))}` : ''}</span>` : ''}</button>` : '<p>Nothing planned yet.</p>' : ''}
    ${rest.length ? `<div class="dazu">${rest.map(x => { const p = plan.includes(x), ok = !p || erledigt(x); return `<button type="button" class="${art(x.type)}" ${oeffner(x)}><i></i>${esc(p ? titel(x) : titel(null, x))}${ok ? '<small>✓</small>' : ''}</button>`; }).join('')}</div>` : ''}
    ${e ? `<button type="button" class="voll" data-haken="${esc(e.id)}">${erledigt(e) ? '✓ Done' : 'Mark as done'}</button>` : ''}${homeTodos()}`;
  const woche = [0, 1, 2, 3, 4, 5, 6].map(i => plus(montag(h), i));
  zeigeWoche();
  zeigeZiele(l, r.t);
  const info = { h, e, r, woche, naechte: well.filter(x => x.id <= iso(h)).slice(-30) }, da = ein.werte.filter(x => an(x) && (!['akku', 'stress', 'fitalter'].includes(x) || (window.GARMIN && !window.GARMIN.beispiel)));
  $('#werte').hidden = !da.length;
  $('#werte').innerHTML = da.map(id => `<section class="glas k-${id}${BREIT.includes(id) ? ' breit' : ''}">${KACHEL[id](info)}</section>`).join('');
}

// ---------- Seiten ----------
// Kein Element darf wie eine Seite heissen (id="kraft"), sonst springt der Browser beim Oeffnen dorthin und die Ueberschrift fehlt.
const SEITEN = ['start', 'plan', 'helfer', 'ausdauer', 'kraft', 'recovery', 'einheiten', 'einstellungen'];
function seite() {
  const s = SEITEN.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'start';
  SEITEN.forEach(x => $('#s-' + x).hidden = x !== s); document.body.dataset.seite = s; if (s === 'einstellungen') zeigeEinstellungen(); if (s === 'plan' && geholt) { zeigePlan(); weltLaden(); } if (s === 'einheiten' && geholt) zeigeLetzte(); if (s === 'helfer' && geholt) { zeigeHelfer(); ekLaden(); }
  document.querySelectorAll('nav a').forEach(a => a.getAttribute('href') === '#' + s ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  scrollTo(0, 0); auftritt();
}
addEventListener('hashchange', seite);

// ---------- Auftritt: Beim Oeffnen einer Seite zaehlen die Werte hoch und die Grafiken bauen sich auf ----------
// Nur beim Wechsel der Seite und beim ersten Laden, nie beim Auffrischen. Wird waehrenddessen neu gezeichnet, geht es an derselben Stelle weiter.
const AUFTRITT = 700, ZAEHLT = '.zahl,.gross,.ring,.saeulen b,.saeulen u,.stapel b,.sw b,.zonen strong,.steig strong,.rang b:nth-last-child(2),.anteile b,.anteile span,#ziele small,.g-rechts b';
const WACHSEN = [
  ['.naechte i,.turm button,.saeulen i,.stapel i,.profil i', { height: 0, minHeight: 0 }, {}],
  ['.rang i,.steig i,.rhythmus i,.rhythmus s', { width: 0 }, {}],
  ['.sz .balken', { transform: 'scaleY(0)' }, {}],
  ['[pathLength]', { strokeDasharray: '0 200' }, {}],
  ['.linie,.anteil,figure svg:not(#g1),.block>svg', { clipPath: 'inset(-12px 100% -12px -12px)' }, { clipPath: 'inset(-12px -12px -12px -12px)' }],
  ['#g1', { clipPath: 'inset(100% -12px -12px -12px)' }, { clipPath: 'inset(-12px -12px -12px -12px)' }]];
// Zahlen nach " of " sind Ziele und bleiben stehen, "Zone 2" ist kein Wert. Minuten in 26:29 und 8h05 bleiben zweistellig.
function teilwert(text, p) {
  if (text.includes('Zone')) return text;
  const [vor, ...ziel] = text.split(' of ');
  return [vor.replace(/\d{1,3}(?:,\d{3})+|\d+\.\d+|\d+/g, (z, i) => {
    const w = parseFloat(z.replace(/,/g, '')) * p;
    if (z.includes(',')) return Math.round(w).toLocaleString('en-GB');
    if (z.includes('.')) return w.toFixed(z.split('.')[1].length);
    return String(Math.round(w)).padStart(z[0] === '0' || /[:h]/.test(vor[i - 1] || '') ? z.length : 1, '0');
  }), ...ziel].join(' of ');
}
// Jeder Bereich laeuft einmal, sobald er ins Bild kommt. Bereiche werden ueber ihre Stelle auf der Seite gemerkt, denn neu gezeichnete sind neue Elemente.
const BEREICH = '#s-start .glas,#g-kopf,.g-sport,#fortschritt>div,figure,.zonen>div,.felder>div,.rang>div,.steig button,.block>svg,.rkopf>*,.gross,.saeulen,.schlafph,.anteil,.anteile,.rhythmus,.sz';
let auftrittAus = null;
function auftritt() {
  auftrittAus?.();
  const m = $('#s-' + document.body.dataset.seite); if (!geholt || !m.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const gesehen = new Set(), laeuft = new Map(), echt = new WeakMap(), bewegt = new WeakSet(), in_ = (b, w) => [...(b.matches(w) ? [b] : []), ...b.querySelectorAll(w)]; let bild = 0;
  const bereiche = () => [...m.querySelectorAll(BEREICH)].filter(b => !b.parentElement.closest(BEREICH));
  const fertig = i => { const l = laeuft.get(i); laeuft.delete(i); l.texte.forEach(n => n.data = echt.get(n)); l.breit.forEach(e => e.style.minWidth = ''); };
  const takt = () => {
    const B = bereiche(), jetzt = performance.now();
    for (const [i, l] of laeuft) {
      const z = jetzt - l.start, p = 1 - (1 - z / AUFTRITT) ** 3, b = B[i]; if (z >= AUFTRITT || !b) { fertig(i); continue; }
      for (const [wahl, von, bis] of WACHSEN) for (const e of in_(b, wahl)) if (!bewegt.has(e)) { bewegt.add(e); e.animate([von, bis], { duration: AUFTRITT, easing: 'cubic-bezier(.2,.8,.2,1)' }).currentTime = z; }
      const werte = in_(b, ZAEHLT);
      // Breite festhalten, sonst brechen Zeilen beim Zaehlen um.
      werte.filter(e => !l.breit.has(e)).map(e => [e, e.getBoundingClientRect().width]).forEach(([e, w]) => { l.breit.add(e); e.style.minWidth = w + 'px'; });
      for (const e of werte) { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const n = w.currentNode; if (n.parentElement.matches('.gross small')) continue; if (!echt.has(n)) echt.set(n, n.data); l.texte.add(n); n.data = teilwert(echt.get(n), p); } }
    }
    cancelAnimationFrame(bild); bild = laeuft.size ? requestAnimationFrame(takt) : 0;
  };
  const sicht = () => {
    const neu = bereiche().map((b, i) => [i, b.getBoundingClientRect()]).filter(([i, r]) => !gesehen.has(i) && r.height && r.top < innerHeight && r.bottom > 0); if (!neu.length) return;
    // Im Hintergrund steht requestAnimationFrame still, dann setzt der Wecker die echten Werte.
    for (const [i] of neu) { gesehen.add(i); laeuft.set(i, { start: performance.now(), texte: new Set(), breit: new Set() }); } takt(); setTimeout(takt, AUFTRITT + 100);
  };
  addEventListener('scroll', sicht, { passive: true });
  auftrittAus = () => { removeEventListener('scroll', sicht); cancelAnimationFrame(bild); [...laeuft.keys()].forEach(fertig); auftrittAus = null; };
  sicht();
}

// ---------- Titelbild: bleibt nur in diesem Browser ----------
const BILD = 'training.titelbild';
const bildZeigen = () => { let b = null; try { b = localStorage.getItem(BILD); } catch { } $('#titelbild').src = b || 'cover.svg'; $('#bildweg').hidden = !b; };
async function bildSetzen(datei) {
  try {
    const q = await createImageBitmap(datei);
    for (const [gross, guete] of [[2200, .84], [1600, .78], [1200, .7]]) {
      const f = Math.min(1, gross / Math.max(q.width, q.height)), c = document.createElement('canvas'); c.width = Math.round(q.width * f); c.height = Math.round(q.height * f); c.getContext('2d').drawImage(q, 0, 0, c.width, c.height);
      try { localStorage.setItem(BILD, c.toDataURL('image/jpeg', guete)); bildZeigen(); return melde(''); } catch { }
    }
    melde('This picture is too large for the browser’s storage.');
  } catch { melde('This picture can’t be opened. Try a JPG or PNG.'); }
}
$('#bildwahl').addEventListener('change', ev => { if (ev.target.files[0]) bildSetzen(ev.target.files[0]); ev.target.value = ''; });
bildZeigen();

async function springe(n) {
  stelle = n ? plus(stelle, 7 * n) : heute(); zeigeWoche(); $(n > 0 ? '#vor' : '#zurueck').focus({ preventScroll: true });
  const von = plus(stelle, -20), bis = plus(stelle, 20);
  if (von < geladenVon || bis > geladenBis) try { await planLaden(von, bis); zeigeWoche(); } catch (e) { melde(fehlertext(e)); }
}

// ---------- Diagramme ----------
const tipp = $('#tipp');
function tippen(el, text) {
  el.setAttribute('tabindex', '0'); el.setAttribute('aria-label', text.replace(/\n/g, ', '));
  const zeig = () => { const r = el.getBoundingClientRect(); tipp.textContent = text; tipp.hidden = false; const b = tipp.getBoundingClientRect(); tipp.style.left = Math.max(8, Math.min(innerWidth - b.width - 8, r.left + r.width / 2 - b.width / 2)) + 'px'; tipp.style.top = Math.max(8, r.top - b.height - 8) + 'px'; };
  el.addEventListener('pointerenter', zeig); el.addEventListener('focus', zeig); el.addEventListener('pointerleave', () => tipp.hidden = true); el.addEventListener('blur', () => tipp.hidden = true);
}
const REIHEN = [['lauf', 'Run'], ['rad', 'Bike'], ['andere', 'Football and other']];
function wochen() {
  const m = montag(heute());
  return Array.from({ length: 12 }, (_, i) => { const von = plus(m, (i - 11) * 7), a = iso(von), b = iso(plus(von, 6)), o = { von, lauf: 0, rad: 0, andere: 0 };
    for (const x of akt) { const t = x.start_date_local.slice(0, 10), k = art(x.type); if (t >= a && t <= b && k !== 'kraft') o[k] += (x.moving_time || 0) / 60; } o.summe = o.lauf + o.rad + o.andere; return o; });
}
function balken(svg, d) {
  const B = svg.clientWidth, H = 230, l = 38, u = 26, o = 20, max = Math.max(60, ...d.map(x => x.summe)), schritt = max > 240 ? 120 : max > 120 ? 60 : 30, top = Math.ceil(max / schritt) * schritt, y = v => H - u - v / top * (H - u - o), w = (B - l) / d.length, b = Math.min(24, w * .6);
  let s = ''; for (let v = 0; v <= top; v += schritt) s += `<line x1="${l}" x2="${B}" y1="${y(v)}" y2="${y(v)}" stroke="var(--${v ? 'linie' : 'achse'})"/><text x="${l - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  s += `<text x="${l}" y="12">Minutes</text>`;
  const hoch = d.reduce((a, x) => x.summe > a.summe ? x : a, d[0]);
  d.forEach((x, i) => { const cx = l + w * i + w / 2; let unten = 0; const teile = REIHEN.filter(([k]) => x[k] > 0);
    s += `<g class="saeule"><rect x="${l + w * i}" y="${o}" width="${w}" height="${H - u - o}" fill="transparent"/>` + teile.map(([k], j) => { const y1 = y(unten), y2 = y(unten += x[k]), hh = Math.max(1, y1 - y2 - (j ? 2 : 0)), r = j === teile.length - 1 ? Math.min(4, hh) : 0; return `<path d="M${cx - b / 2} ${y2 + hh}V${y2 + r}q0-${r} ${r}-${r}h${b - 2 * r}q${r} 0 ${r} ${r}V${y2 + hh}z" fill="${farbe(k)}"/>`; }).join('') + '</g>';
    if (B > 560 || i % 3 === 2) s += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${kurz(x.von)}</text>`;
    if (x === hoch && x.summe) s += `<text class="wert" x="${cx}" y="${y(x.summe) - 7}" text-anchor="middle">${Math.round(x.summe)}</text>`; });
  svg.setAttribute('height', H); svg.innerHTML = s;
  svg.querySelectorAll('.saeule').forEach((g, i) => tippen(g, `Week of ${kurz(d[i].von)}\n${Math.round(d[i].summe)} min in total` + REIHEN.filter(([k]) => d[i][k] > 0).map(([k, n]) => `\n${n}: ${Math.round(d[i][k])} min`).join('')));
}
// Linie ueber echte Zeitabstaende; luecke = Tage, ab denen die Linie unterbrochen wird.
function linie(svg, d, f, { text, stellen = 0, luecke = 1e9, H = 190, zeige, kehr }) {
  const B = svg.clientWidth, l = 46, u = 26, o = 24, r = 44, w = d.map(x => x.w), lo = Math.min(...w), hi = Math.max(...w), sp = (hi - lo) || 1, a = lo - sp * .18, z = hi + sp * .18, t0 = +d[0].d, t1 = +d[d.length - 1].d || 1, x = v => t1 === t0 ? (l + B - r) / 2 : l + (v - t0) / (t1 - t0) * (B - l - r), y = v => H - u - (kehr ? z - v : v - a) / (z - a) * (H - u - o), n = v => zeige ? zeige(v) : v.toLocaleString('en-GB', { minimumFractionDigits: stellen, maximumFractionDigits: stellen });
  let s = ''; for (const v of lo === hi ? [lo] : hi - lo < 2 && !stellen ? [lo, hi] : [lo, (lo + hi) / 2, hi]) s += `<line x1="${l}" x2="${B}" y1="${y(v)}" y2="${y(v)}" stroke="var(--linie)"/><text x="${l - 8}" y="${y(v) + 4}" text-anchor="end">${n(v)}</text>`;
  s += `<path fill="none" stroke="${f}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" d="${d.map((p, i) => `${i && (p.d - d[i - 1].d) / 864e5 <= luecke ? 'L' : 'M'}${x(+p.d)} ${y(p.w)}`).join('')}"/>`;
  s += d.map(p => `<g class="punkt"><circle cx="${x(+p.d)}" cy="${y(p.w)}" r="13" fill="transparent"/><circle cx="${x(+p.d)}" cy="${y(p.w)}" r="${d.length > 12 ? 2.5 : 4.5}" fill="${f}" stroke="var(--bg)" stroke-width="${d.length > 12 ? 0 : 2}"/></g>`).join('');
  const e = d[d.length - 1]; s += `<text class="wert" x="${x(+e.d) + 9}" y="${y(e.w) + 5}">${n(e.w)}</text><text x="${l}" y="${H - 6}">${kurz(d[0].d)}</text><text x="${B - r}" y="${H - 6}" text-anchor="end">${kurz(e.d)}</text>`;
  svg.setAttribute('height', H); svg.innerHTML = s; svg.querySelectorAll('.punkt').forEach((g, i) => tippen(g, text(d[i])));
}
const mittel = l => l.reduce((a, b) => a + b, 0) / l.length;
let zeichner = [], beobachter;
// Vergleicht immer den Stand am gewaehlten Tag (letzter Wert bis dahin, sonst der erste ueberhaupt) mit dem neuesten Wert.
function zeigeFortschritt() {
  const erster = [...akt.map(a => a.start_date_local.slice(0, 10)), iso(heute())].sort()[0], v = ein.vergleich || erster, sd = kurz(tag(v)), bisV = l => l.filter(x => iso(x.d) <= v), nachV = l => l.filter(x => iso(x.d) > v);
  if (document.activeElement !== $('#vergleich')) $('#vergleich').value = v; $('#vergleich').max = iso(heute());
  const paar = l => { const z = l[l.length - 1]; if (!z) return {}; if (iso(z.d) <= v) return { leer: `No new value since ${sd}` }; const a = bisV(l).pop() || l[0]; return a === z ? { leer: 'First value, nothing to compare yet' } : { a: a.w, b: z.w, seit: iso(a.d) > v ? a.d : tag(v), am: a.d }; };
  const satz = (p, [gut, schlecht], kleiner) => { if (p.a == null) return p.leer ? `<p class="gleich">${p.leer}</p>` : ''; const d = (p.b - p.a) / p.a * 100, g = Math.abs(d), ok = kleiner ? d < 0 : d > 0; return g < .5 ? `<p class="gleich">Same as on ${kurz(p.seit)}</p>` : `<p class="${ok ? 'besser' : 'schlechter'}">${d > 0 ? '▲' : '▼'} ${Math.round(g) || 1}% ${ok ? gut : schlecht} than on ${kurz(p.seit)}</p>`; };
  const war = (p, f) => p.a == null ? '' : `, was ${f(p.a)}`, k = (n, z, t, s) => `<div><h3>${n}</h3><p class="zahl">${z}</p>${s}${t ? `<p>${t}</p>` : ''}</div>`, rund = x => String(Math.round(x));
  const f5 = laeufe5(), vo = well.filter(x => x.vo2max).map(x => ({ d: tag(x.id), w: x.vo2max })), rp = well.filter(x => x.sleepSecs && x.restingHR).map(x => ({ d: tag(x.id), w: x.restingHR })), l5 = f5[f5.length - 1], lv = vo[vo.length - 1];
  // Ruhepuls schwankt: bis zu 14 Naechte vor dem Tag gegen bis zu 14 danach, ohne Ueberschneidung.
  const vorher = bisV(rp).slice(-14), nachher = nachV(rp).slice(-14), alt = vorher.length >= 3 ? vorher : nachV(rp).slice(0, 14), neu = vorher.length >= 3 ? nachher : nachV(rp).slice(14).slice(-14), zeig = neu.length ? neu : rp.slice(-14);
  const pr = !rp.length ? {} : !nachher.length ? { leer: `No new night since ${sd}` } : alt.length >= 3 && neu.length ? { a: mitt(alt.map(x => x.w)), b: mitt(neu.map(x => x.w)), seit: vorher.length >= 3 ? tag(v) : alt[0].d } : { leer: 'Not enough nights to compare yet' };
  const hoch = l => l.reduce((x, a) => (a.max_heartrate || 0) > (x?.max_heartrate || 0) ? a : x, null), mp = hoch(akt), mn = hoch(akt.filter(a => a.start_date_local.slice(0, 10) > v));
  const best = l => l.reduce((x, y) => !x || y.w < x.w ? y : x, null), zehn = akt.filter(a => art(a.type) === 'lauf' && a.distance >= 9950 && a.moving_time).map(a => ({ d: tag(a.start_date_local), w: a.moving_time * 1e4 / a.distance })), z = best(zehn), za = best(bisV(zehn)), zn = best(nachV(zehn)), std = s => s >= 3600 ? `${Math.floor(s / 3600)}:${zwei(Math.floor(s % 3600 / 60))}:${zwei(Math.round(s % 60))}` : uhr(s);
  const lang = f => akt.filter(a => art(a.type) === 'lauf' && a.distance && f(a.start_date_local.slice(0, 10))).reduce((x, a) => a.distance > (x?.distance || 0) ? a : x, null), lg = lang(() => true), ln = lang(d => d > v), la = lang(d => d <= v), pv = paar(vo), p5 = paar(f5);
  $('#fortschritt').innerHTML = k('VO2max', lv ? Math.round(lv.w) : '–', lv ? `Measured ${kurz(lv.d)}${war(pv, rund)}` : 'No value yet', satz(pv, ['higher', 'lower']))
    + k('Resting HR', zeig.length ? Math.round(mitt(zeig.map(x => x.w))) : '–', zeig.length ? `⌀ of ${zeig.length} ${zeig.length === 1 ? 'night' : 'nights'}${war(pr, rund)}` : 'Wear your watch at night', satz(pr, ['lower', 'higher'], true))
    + k('Max HR', mp?.max_heartrate || '–', mp ? `${artname(mp.type)} on ${kurz(tag(mp.start_date_local))}` : 'No value yet', mp ? `<p class="gleich">${!mn ? `Nothing recorded since ${sd}` : mn === mp ? `Reached after ${sd}` : `Highest since ${sd}: ${mn.max_heartrate}`}</p>` : '')
    + k('5 km forecast', l5 ? uhr(l5.w) : '–', l5 ? `Estimated ${kurz(l5.d)}${war(p5, uhr)}` : 'No run of 3 km or more yet', satz(p5, ['faster', 'slower'], true))
    + k('10 km best', z ? std(z.w) : '–', z ? `Run on ${kurz(z.d)}` : 'No 10 km run yet', !z ? '' : !zn ? `<p class="gleich">No 10 km run since ${sd}</p>` : !za ? `<p class="gleich">First 10 km after ${sd}</p>` : satz({ a: za.w, b: zn.w, seit: tag(v) }, ['faster', 'slower'], true))
    + k('Longest run', lg ? `${km(lg.distance).replace(' km', '<small> km</small>')}<small class="neben">${dauer(lg.moving_time)}, ⌀ ${pace(lg)}</small>` : '–', lg ? '' : 'No run yet', !lg ? '' : !ln ? `<p class="gleich">No run since ${sd}</p>` : !la ? `<p class="gleich">First run after ${sd}</p>` : ln.distance > la.distance ? `<p class="besser">▲ ${Math.round((ln.distance / la.distance - 1) * 100) || 1}% longer than before (${km(la.distance)})</p>` : `<p class="gleich">Not beaten since ${sd}</p>`);
}
function zeigeForm() {
  zeigeFortschritt();
  const w = wochen(), n2 = (v, s) => v.toLocaleString('en-GB', { minimumFractionDigits: s, maximumFractionDigits: s });
  const seit = iso(plus(heute(), -120)), nah = well.filter(x => x.id >= seit);
  const werte = (k, um = v => v) => nah.filter(x => x[k]).map(x => ({ d: tag(x.id), w: um(x[k]) }));
  // Ruhepuls nur aus Naechten mit Uhr, sonst ist er zu hoch.
  const naechte = nah.filter(x => x.sleepSecs && x.restingHR).map(x => ({ d: tag(x.id), w: x.restingHR })), hrv = werte('hrv'), schlaf = werte('sleepSecs', v => v / 3600);
  const klein = (id, titel, d, einheit, st) => { const l = d.slice(-7); return `<figure class="drittel"><figcaption><h3>${titel}</h3>${l.length ? `<p class="gross"><small>⌀</small> ${n2(mittel(l.map(x => x.w)), st)} <small>${einheit}</small></p>` : '<p class="klein">No values yet.</p>'}</figcaption>${d.length > 1 ? `<svg id="${id}" role="group" aria-label="${titel}"></svg>` : ''}</figure>`; };
  const vo = well.filter(x => x.vo2max).map(x => ({ d: tag(x.id), w: x.vo2max })), f5 = laeufe5(), bild = (id, titel, da, breit) => `<figure${breit ? ' class="breit"' : ''}><figcaption><h3>${titel}</h3></figcaption>${da ? `<svg id="${id}" role="group" aria-label="${titel}"></svg>` : '<p class="klein">Not enough values yet.</p>'}`;
  $('#form').innerHTML = `<div class="karten">${bild('g6', 'VO2max', vo.length > 1, true)}</figure>
    ${bild('g1', 'Training time per week', true, true)}<div class="legende">${REIHEN.map(([k, n]) => `<span><i style="background:${farbe(k)}"></i>${n}</span>`).join('')}</div></figure>
    ${bild('g2', '5 km forecast', f5.length > 1, true)}</figure>
    ${klein('g3', 'Resting HR', naechte, 'bpm', 0)}${klein('g5', 'Sleep', schlaf, 'h', 1)}${klein('g4', 'HRV', hrv, 'ms', 0)}</div>`;
  zeichner = [[$('#g1'), s => balken(s, w)], [$('#g2'), s => linie(s, f5, '#5ac8f5', { zeige: uhr, kehr: true, text: x => `${fmt(x.d, { day: 'numeric', month: 'long' })}\n5 km in ${uhr(x.w)}\nRun: ${km(x.a.distance)}, ${pace(x.a)}, HR ${Math.round(x.a.average_heartrate)}` })], [$('#g6'), s => linie(s, vo, '#ff8a1f', { text: x => `${fmt(x.d, { day: 'numeric', month: 'long' })}\nVO2max ${n2(x.w, 0)}` })],
    ...[['#g3', naechte, 0, 'bpm'], ['#g4', hrv, 0, 'ms'], ['#g5', schlaf, 1, 'h']].map(([id, d, st, e]) => [$(id), s => linie(s, d, 'var(--leise)', { stellen: st, luecke: 5, H: 150, text: x => `${kurz(x.d)}: ${n2(x.w, st)} ${e}` })])].filter(z => z[0]);
  beobachter?.disconnect(); beobachter = new ResizeObserver(l => { for (const e of l) { const z = zeichner.find(q => q[0] === e.target); if (z && e.target.clientWidth && e.target.clientWidth !== z.b) { z.b = e.target.clientWidth; z[1](e.target); } } }); zeichner.forEach(z => beobachter.observe(z[0]));
}

let sMonat = null;
// Eine durchgehende Liste mit genau einem Monat.
const monatsrand = m => [m, new Date(m.getFullYear(), m.getMonth() + 1, 0)];
function zeigeLetzte() {
  const h = heute(), hi = iso(h), m = sMonat || new Date(h.getFullYear(), h.getMonth(), 1), k = iso(m).slice(0, 7), ende = monatsrand(m)[1], im = x => x.start_date_local.startsWith(k), jetzt = k === hi.slice(0, 7);
  const p = plan.filter(im).map(e => ({ e, a: gemacht(e) })), da = new Set(plan.map(e => gemacht(e)?.id)), l = [...p, ...akt.filter(a => im(a) && !da.has(a.id)).map(a => ({ a }))].map(x => ({ ...x, t: (x.e || x.a).start_date_local.slice(0, 10) })).sort((x, y) => x.t.localeCompare(y.t));
  const ist = x => !x.e || erledigt(x.e), gem = l.filter(ist), echte = l.filter(x => x.a).map(x => x.a), extra = l.length - p.length, summe = f => echte.reduce((s, a) => s + (f(a) || 0), 0), weit = s => summe(a => art(a.type) === s ? a.distance : 0);
  const feld = (n, z, t) => `<div><h3>${n}</h3><p class="zahl">${z}</p><p>${t}</p></div>`, wert = (n, v) => `<span title="${n}"><b>${v}</b></span>`;
  const zeile = x => { const t = x.e || x.a, a = x.a, ok = ist(x), d = tag(x.t), stand = ok ? 'done' : x.t < hi ? 'missed' : x.t === hi ? 'today' : 'planned', z = !ok && zielVon(x.e), name = art(t.type) === 'kraft' ? titel(x.e, a) : artname(t.type), wann = x.e?.geplant ? tag(x.e.geplant) : null;
    return `<li class="sz ${art(t.type)} ${stand}"><button type="button" class="flaeche" ${x.e ? `data-auf="${esc(x.e.id)}"` : `data-akt="${esc(a.id)}"`} aria-label="Open ${esc(name)}, ${kurz(d)}"></button><span class="sd${x.t === hi ? ' jetzt' : ''}"><small>${fmt(d, { weekday: 'short' })}</small><b>${d.getDate()}</b></span><i class="balken"></i><span class="st"><b>${esc(name)}</b><small>${esc(art(t.type) === 'kraft' ? 'Strength' : inhalt(x.e, a) || 'Workout')}${!x.e ? ', extra' : wann ? `, planned for ${fmt(wann, { weekday: 'short' })} ${wann.getDate()}` : ''}</small></span>
      <span class="sw">${a ? (a.distance ? wert('Distance', km(a.distance)) : '') + wert('Time', dauer(a.moving_time)) + (pace(a) !== '–' ? wert(art(a.type) === 'rad' ? 'Average speed' : 'Average pace', '⌀ ' + pace(a)) : '') + (a.average_heartrate ? wert('Average heart rate', `⌀ ${Math.round(a.average_heartrate)} bpm`) : '') : (t.moving_time ? wert('Time', dauer(t.moving_time)) : '') + (z ? wert('Heart rate', zoneText(z)) : '')}</span><span class="se"><em>${{ done: '', missed: 'Missed', today: 'Today', planned: '' }[stand]}</em>${a ? '<span class="haken" role="checkbox" aria-checked="true" aria-disabled="true" aria-label="Done"></span>' : `<button type="button" class="haken" role="checkbox" aria-checked="${ok}" data-haken="${esc(x.e.id)}" aria-label="${esc(name)} done"></button>`}</span></li>`; };
  $('#letzte').innerHTML = `<div class="kopf"><h2>${fmt(m, { month: 'long', ...(m.getFullYear() === h.getFullYear() ? {} : { year: 'numeric' }) })}</h2><span class="blaettern">${jetzt ? '' : '<button type="button" class="still" data-smonat="0">This month</button>'}<button type="button" id="plus2" class="pfeil" aria-label="Add workout" title="Add workout">+</button><button type="button" class="pfeil" data-smonat="-1" aria-label="Previous month">‹</button><button type="button" class="pfeil" data-smonat="1" aria-label="Next month">›</button></span></div>
    ${l.length ? `<div class="felder">${feld('Active days', `${new Set(gem.map(x => x.t)).size}<small> of ${ende.getDate()}</small>`, p.length ? `${gem.length - extra} of ${p.length} workouts done${extra ? `, ${extra} extra` : ''}` : `${gem.length} ${gem.length === 1 ? 'workout' : 'workouts'} done`)}${feld('Time', echte.length ? dauer(summe(a => a.moving_time)).replace(/ (h|min)/g, '<small> $1</small>') : '–', echte.length ? `${echte.length} recorded` : 'Nothing recorded yet')}${feld('Running', weit('lauf') ? km(weit('lauf')).replace(' km', '<small> km</small>') : '–', 'Distance')}${feld('Cycling', weit('rad') ? km(weit('rad')).replace(' km', '<small> km</small>') : '–', 'Distance')}</div>
    <ul class="sitzungen">${l.map(zeile).join('')}</ul>` : '<p class="leer">No sessions in this month.</p>'}`;
}
async function monatSpringen(n) {
  const h = heute(), m = sMonat || new Date(h.getFullYear(), h.getMonth(), 1); sMonat = n ? new Date(m.getFullYear(), m.getMonth() + n, 1) : null; zeigeLetzte(); $(`[data-smonat="${n || 1}"]`)?.focus({ preventScroll: true });
  const [von, bis] = monatsrand(sMonat || m); if (von < geladenVon || bis > geladenBis) try { await planLaden(von, bis); zeigeLetzte(); } catch (e) { melde(fehlertext(e)); }
}
const ZONEN = [['Very easy', 'For warming up, cooling down and recovering.', '#98989d'], ['Base endurance', 'This is where you build endurance. You can talk in full sentences.', '#3f9bff'], ['Tempo', 'Demanding but sustainable. You can manage short sentences.', '#30d158'], ['Hard', 'The zone for intervals like 4×4. Single words only.', '#ff8a1f'], ['Maximum', 'Only for short bursts, final sprints and the end of hard intervals.', '#ff6259']];
function zeigeZonen() {
  const p = x => Math.round(x * maxpuls / 100), hoch = Math.max(0, ...akt.map(a => a.max_heartrate || 0));
  $('#zonen').innerHTML = `<div class="zonen">${ZONEN.map(([n, t, f], i) => `<div style="--z:${f}"><b>Zone ${i + 1}</b><strong>${p(50 + i * 10)}–${i < 4 ? p(60 + i * 10) - 1 : maxpuls}</strong><span>${n}</span><p>${t}</p></div>`).join('')}</div>
    <p class="klein">Garmin’s default zones, based on a max HR of ${maxpuls} from Intervals.icu.${hoch ? ` Your highest measured value is ${hoch}.` : ''}</p>`;
}

// ---------- Einzelheiten ----------
function oeffne(e, a) {
  const d = $('#detail'), t = e || a, k = art(t.type), ist = e ? gemacht(e) : a, datum = t.start_date_local.slice(0, 10);
  d.innerHTML = `<div class="dk ${k}"><div class="dz"><p>${fmt(tag(datum), { weekday: 'long', day: 'numeric', month: 'long' })}</p><button type="button" data-zu aria-label="Close">×</button></div><h2 id="dtitel">${esc(titel(e, a))}${t.moving_time ? `, ${dauer(t.moving_time)}` : ''}</h2>${e ? profil(e) : ''}</div>
    <div class="di">${e && worte(e.description) ? `<p>${esc(worte(e.description))}</p>` : ''}${e ? schrittliste(e) : ''}
    ${ist ? `<div><h3>Done</h3><p>${[ist.distance ? km(ist.distance) : '', dauer(ist.moving_time), pace(ist) !== '–' ? pace(ist) : '', ist.average_heartrate ? `avg HR ${Math.round(ist.average_heartrate)}` : '', ist.max_heartrate ? `max ${ist.max_heartrate}` : ''].filter(Boolean).join(', ')}</p></div>` : ''}
    ${e ? `<div class="dreihe"><button type="button" class="voll" data-haken="${esc(e.id)}"${ist ? ' disabled' : ''}>${erledigt(e) ? '✓ Done' : 'Mark as done'}</button><label for="neuertag">Other day<input type="date" id="neuertag" value="${datum}"></label><button type="button" data-schieb="${esc(e.id)}">Move</button><button type="button" class="weg-damit" data-loesch="${esc(e.id)}">Delete</button></div>` : ''}<p class="fehler" id="dfehler" role="alert"></p></div>`;
  if (!d.open) d.showModal();
}
// ---------- Kraft: Saetze aus einem Export von Strong oder Hevy, nur in diesem Browser ----------
const GYM = 'training.kraft'; let gym = null, gymMonat = heute(), gymUebung = '', gymZeitraum = 90;
try { gym = JSON.parse(localStorage.getItem(GYM)); if (!Array.isArray(gym?.w)) gym = null; } catch { }
// w = [Tag, Name, Sekunden, [[Uebung, [[kg, Wdh], ...]], ...]]
function csvZeilen(t) {
  t = t.replace(/^\ufeff/, ''); const kopf = t.slice(0, t.search(/\r?\n/)), tr = [';', ',', '\t'].reduce((x, y) => kopf.split(y).length > kopf.split(x).length ? y : x), z = []; let f = '', zeile = [], q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === tr) { zeile.push(f); f = ''; } else if (c === '\n') { zeile.push(f.replace(/\r$/, '')); z.push(zeile); zeile = []; f = ''; } else f += c; }
  if (f || zeile.length) { zeile.push(f.replace(/\r$/, '')); z.push(zeile); } return z.filter(x => x.length > 1);
}
const MON = { jan: 1, feb: 2, mar: 3, mär: 3, mrz: 3, apr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12 };
function csvZeit(s) {
  let m = s.match(/(\d{4})-(\d\d)-(\d\d)(?:[T ](\d{1,2}):(\d\d))?/); if (m) return new Date(m[1], m[2] - 1, m[3], m[4] || 12, m[5] || 0);
  m = s.match(/(\d{1,2})\.?\s+([a-zä]{3})[a-zä]*\.?,?\s+(\d{4})(?:,?\s+(\d{1,2}):(\d\d))?/i); return m && MON[m[2].toLowerCase()] ? new Date(m[3], MON[m[2].toLowerCase()] - 1, m[1], m[4] || 12, m[5] || 0) : null;
}
function gymLesen(text, datei) {
  const z = csvZeilen(text), k = (z.shift() || []).map(x => x.trim().toLowerCase()), sp = (...n) => k.findIndex(x => n.some(y => y instanceof RegExp ? y.test(x) : x === y)), zahl = x => { const v = parseFloat(String(x ?? '').replace(',', '.')); return isFinite(v) ? v : 0; };
  const s = { d: sp('date', 'start_time', 'datum'), e: sp('end_time'), n: sp('workout name', 'title'), u: sp('exercise name', 'exercise_title'), o: sp('set order', 'set_type'), g: sp(/^weight( ?\((kg|lbs?)\)|_kg|_lbs?)?$/), r: sp('reps'), l: sp(/^(workout )?duration/), ei: sp('weight unit') };
  if (s.d < 0 || s.u < 0 || s.g < 0 || s.r < 0) throw new Error('This doesn’t look like an export from Strong or Hevy. The export has to be in English.');
  const pfund = /lb/.test(k[s.g]), map = new Map();
  for (const x of z) {
    const t = csvZeit(x[s.d] || ''), wdh = Math.round(zahl(x[s.r])); if (!t || !x[s.u] || !wdh || /^(w|warm|rest|note)/i.test(x[s.o] || '')) continue;
    const id = x[s.d] + '|' + (x[s.n] || ''); if (!map.has(id)) { const d = x[s.l] || '', e = s.e >= 0 && csvZeit(x[s.e] || ''), h = d.match(/(\d+)\s*h/), m = d.match(/(\d+)\s*m/); map.set(id, { t, w: [iso(t), x[s.n] || 'Workout', e ? Math.max(0, (e - t) / 1000) : h || m ? (h ? h[1] * 3600 : 0) + (m ? m[1] * 60 : 0) : Math.round(zahl(d)), []] }); }
    const w = map.get(id).w; let u = w[3].find(y => y[0] === x[s.u]); if (!u) w[3].push(u = [x[s.u], []]);
    u[1].push([Math.round(zahl(x[s.g]) * (pfund || /lb/i.test(x[s.ei] || '') ? .45359 : 1) * 100) / 100, wdh]);
  }
  if (!map.size) throw new Error('There are no sets in this file.');
  return { quelle: datei, stand: iso(new Date()), w: [...map.values()].sort((p, q) => p.t - q.t).map(x => x.w) };
}
async function gymDatei(f) {
  try { const neu = gymLesen(await f.text(), f.name); try { localStorage.setItem(GYM, JSON.stringify(neu)); } catch { throw new Error('The browser’s storage is full. Use a smaller background picture.'); } gym = neu; gymUebung = ''; zeigeKraft(); zeigeHeute(); melde(''); }
  catch (e) { const p = $('#gymfehler'); if (p) p.textContent = e.message; else melde(e.message); }
}
// Erfundene Beispieldaten, damit man die Seite ohne Export ansehen kann. Werden nie gespeichert.
function gymBeispiel() {
  const plaene = [['Push', [['Bench press', 60, 2.5], ['Shoulder press', 34, 1.2], ['Dips', 0, 0], ['Triceps pushdown', 22, 1]]], ['Pull', [['Pull-ups', 0, 0], ['Barbell row', 55, 2], ['Lat pulldown', 52, 1.4], ['Biceps curls', 12, .5]]], ['Upper body', [['Incline press', 24, .9], ['Lat pulldown', 54, 1.4], ['Lateral raise', 9, .3], ['Bench press', 57, 2.4]]]], w = [], h = heute(); let z = 7; const zufall = () => (z = z * 16807 % 2147483647) / 2147483647;
  for (let i = 150; i >= 1; i--) { const d = plus(h, -i), p = { 1: 0, 3: 1, 5: 2 }[d.getDay()]; if (p == null || (i > 48 && i < 66) || zufall() < .12) continue; const f = (150 - i) / 21; w.push([iso(d), plaene[p][0], Math.round(3300 + zufall() * 1300), plaene[p][1].map(([n, kg, mehr]) => { const g = kg ? Math.round((kg + mehr * f + zufall() * 1.5) / 1.25) * 1.25 : 0; return [n, [0, 1, 2, 3].slice(0, 3 + (zufall() > .5)).map(s => [g, Math.max(4, Math.round((kg ? 9 : 7 + f * .6) - s * .8 + zufall() * 2))])]; })]); }
  return { quelle: 'Example', beispiel: true, w };
}
// Geschaetztes Maximum fuer eine Wiederholung (Epley). Ueber 12 Wiederholungen wird die Formel zu ungenau, daher gedeckelt. Ohne Gewicht zaehlen die Wiederholungen.
const max1 = ([kg, w]) => kg ? kg * (w === 1 ? 1 : 1 + Math.min(w, 12) / 30) : w;
function gymAuswerten() {
  const u = new Map(), rekorde = [], tage = new Map();
  for (const [d, n, sek, ue] of gym?.w || []) {
    let vol = 0, neu = 0, saetze = 0;
    for (const [name, s] of ue) {
      if (!u.has(name)) u.set(name, { name, saetze: 0, vol: 0, best: 0, mal: [], kg: s.some(x => x[0] > 0) }); const x = u.get(name), top = s.reduce((p, q) => max1(q) > max1(p) ? q : p), w = max1(top), v = s.reduce((p, q) => p + q[0] * q[1], 0);
      if (x.mal.length && w > x.best * 1.001) { neu++; rekorde.push({ d, name, top }); } x.best = Math.max(x.best, w); x.saetze += s.length; x.vol += v; x.mal.push({ d, w, top, v }); vol += v; saetze += s.length;
    }
    const t = tage.get(d); tage.set(d, { name: t ? `${t.name}, ${n}` : n, sek: (t?.sek || 0) + sek, vol: (t?.vol || 0) + vol, neu: (t?.neu || 0) + neu, saetze: (t?.saetze || 0) + saetze });
  }
  return { u: [...u.values()], rekorde, tage };
}
// Alle Gym-Tage: Export, Aufzeichnungen der Uhr und Plan zusammen, jeder Tag nur einmal.
function krafttage() {
  const m = new Map(gym ? gymAuswerten().tage : []); if (gym?.beispiel) return m;
  for (const e of plan) if (art(e.type) === 'kraft') { const d = e.start_date_local.slice(0, 10), x = m.get(d), a = gemacht(e); if (x) x.id = e.id; else if (erledigt(e)) m.set(d, { name: e.name, sek: a?.moving_time || 0, id: e.id }); else if (d >= iso(heute())) m.set(d, { name: e.name, id: e.id, offen: true }); }
  for (const a of akt) if (art(a.type) === 'kraft') { const d = a.start_date_local.slice(0, 10), x = m.get(d); if (!x || x.offen) m.set(d, { name: 'Strength', sek: a.moving_time, akt: a.id }); }
  return m;
}
const satzText = ([kg, w]) => kg ? `${kg.toLocaleString('en-GB')} kg × ${w}` : `${w} reps`;
const tonnen = kg => kg >= 1000 ? `${(kg / 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })}<small> t</small>` : `${Math.round(kg)}<small> kg</small>`;
function gymWochen(tage) { const w = new Set([...tage].filter(([, x]) => !x.offen).map(([d]) => iso(montag(tag(d))))); let n = 0, m = montag(heute()); if (!w.has(iso(m))) m = plus(m, -7); while (w.has(iso(m))) { n++; m = plus(m, -7); } let best = 0; for (const x of w) { if (w.has(iso(plus(tag(x), -7)))) continue; let k = 0, y = tag(x); while (w.has(iso(y))) { k++; y = plus(y, 7); } best = Math.max(best, k); } return [n, best]; }
// Steigerung: bestes Ergebnis der ersten zwei gegen das der letzten zwei Trainings im Zeitraum.
function steigerung(u, tageZurueck) { const ab = tageZurueck ? iso(plus(heute(), -tageZurueck)) : '', bester = l => l.reduce((p, q) => q.w > p.w ? q : p); return u.map(x => { const l = x.mal.filter(y => y.d >= ab); if (l.length < 4) return null; const p = bester(l.slice(0, 2)), q = bester(l.slice(-2)); return { x, p, q, pct: (q.w / p.w - 1) * 100 }; }).filter(Boolean).sort((p, q) => q.pct - p.pct); }
const VERGLEICH = [[1500, 'a car', 'cars'], [6000, 'an elephant', 'elephants'], [30000, 'a humpback whale', 'humpback whales'], [150000, 'a blue whale', 'blue whales']];
let gymZeichner = [];
function zeigeKraft() {
  const tage = krafttage(), G = gymAuswerten(), h = heute(), z = $('#k-inhalt'), jm = iso(h).slice(0, 7), vm = iso(new Date(h.getFullYear(), h.getMonth() - 1, 1)).slice(0, 7), im = m => [...tage].filter(([d, x]) => d.startsWith(m) && !x.offen).map(x => x[1]), monat = im(jm), davor = im(vm), summe = (l, k) => l.reduce((s, x) => s + (x[k] || 0), 0), feld = (n, w, t) => `<div><h3>${n}</h3><p class="zahl">${w}</p><p>${t}</p></div>`;
  gymZeichner = [];
  const laden = `<div class="import"><h2>Add your lifts</h2><p>Export your data from Strong or Hevy as CSV and choose the file here. It stays in this browser.</p><div class="knoepfe"><button type="button" class="voll" id="gymwahl">Choose CSV</button>${gym ? '' : '<button type="button" id="gymbeispiel">See example</button>'}</div><p class="fehler" id="gymfehler" role="alert"></p></div>`;
  const hinweis = gym?.beispiel ? '<div class="beispiel"><b>Example data</b><span>These values are made up. They only show what it looks like with your export.</span><button type="button" id="gymweg">Hide</button></div>' : '';
  // Eine Seite: Zahlen, Uebungen und Highlights oben, der Kalender darunter.
  let s = hinweis, kalender = '', gains = '';
  {
    const [n, best] = gymWochen(tage), neu = G.rekorde.filter(x => x.d.startsWith(jm)).length;
    s += `<div class="felder">${feld('Workouts', monat.length, `in ${fmt(h, { month: 'long' })}, ${davor.length} the month before`)}${feld('Weeks in a row', n, best > n ? `Your best: ${best}` : n ? 'Your longest streak yet' : 'Starts with your next workout')}${gym ? feld('Lifted', tonnen(summe(monat, 'vol')), davor.length ? `${tonnen(summe(davor, 'vol'))} the month before` : 'this month') + feld('New records', neu, `in ${fmt(h, { month: 'long' })}`) : ''}</div>`;
    const von = new Date(gymMonat.getFullYear(), gymMonat.getMonth(), 1), bis = new Date(gymMonat.getFullYear(), gymMonat.getMonth() + 1, 0), start = montag(von), zahl = Math.ceil((Math.round((bis - start) / 864e5) + 1) / 7) * 7;
    kalender = `<section class="block"><div class="kopf"><h2>${fmt(von, { month: 'long', year: 'numeric' })}</h2><span class="blaettern"><button type="button" class="pfeil" data-monat="-1" aria-label="Previous month">‹</button><button type="button" class="pfeil" data-monat="1" aria-label="Next month">›</button></span></div><div class="monat">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(t => `<span class="wt">${t}</span>`).join('')}${Array.from({ length: zahl }, (_, i) => { const d = plus(start, i), k = iso(d), x = d >= von && d <= bis && tage.get(k); return `<${x ? `button type="button" data-gymtag="${k}"` : 'div'} class="ztag${d < von || d > bis ? ' fremd' : ''}${x ? x.offen ? ' offen' : ' da' : ''}${k === iso(h) ? ' jetzt' : ''}"${x ? ` aria-label="${kurz(d)}, ${esc(x.name)}${x.offen ? ', planned' : ''}${x.neu ? `, ${x.neu} new records` : ''}"` : ''}><b>${d.getDate()}</b>${x ? `<span>${esc(x.name)}</span>${x.neu ? '<i>★</i>' : ''}` : ''}</${x ? 'button' : 'div'}>`; }).join('')}</div><p class="klein">${gym ? '★ new record. ' : ''}Outlined means planned.</p></section>`;
    if (gym) {
      const st = steigerung(G.u, gymZeitraum).slice(0, 6), hoch = Math.max(1, ...st.map(x => x.pct));
      gains = `<section class="block"><div class="kopf"><h2>Biggest gains</h2><div class="wahl drei" role="group" aria-label="Period">${[[90, '3 months'], [365, '1 year'], [0, 'All time']].map(([t, n]) => `<button type="button" data-zeitraum="${t}" aria-pressed="${gymZeitraum === t}">${n}</button>`).join('')}</div></div>${st.length ? `<div class="steig">${st.map(({ x, p, q, pct }) => `<button type="button" data-uebung="${esc(x.name)}"><b>${esc(x.name)}</b><span>${satzText(p.top)} → ${satzText(q.top)}</span><strong class="${pct >= 0 ? 'besser' : 'schlechter'}">${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(pct > -10 && pct < 10 ? 1 : 0)} %</strong><i style="width:${Math.max(2, pct / hoch * 100)}%"></i></button>`).join('')}</div><p class="klein">Compares your estimated one-rep max from weight and reps.</p>` : '<p class="klein">This needs at least four workouts with the same exercise in this period.</p>'}</section>`;
    }
  }
  if (!gym) s += laden;
  else {
    let ueb, high;
    {
    const l = G.u.slice().sort((p, q) => q.saetze - p.saetze), x = l.find(y => y.name === gymUebung) || l[0], b = x.mal.reduce((p, q) => q.w > p.w ? q : p), sch = x.mal.reduce((p, q) => q.top[0] > p.top[0] ? q : p);
    ueb = `<section class="block" id="g-uebung"><div class="kopf"><h2>Exercises</h2><select id="uebwahl" aria-label="Exercise">${l.map(y => `<option${y === x ? ' selected' : ''}>${esc(y.name)}</option>`).join('')}</select></div>${x.mal.length > 1 ? '<svg id="gu" role="group" aria-label="Exercise trend"></svg>' : '<p class="klein">Not enough workouts yet.</p>'}<div class="felder">${feld(x.kg ? 'Estimated max' : 'Most reps', x.kg ? `${b.w.toFixed(1)}<small> kg</small>` : b.w, `${satzText(b.top)} on ${kurz(tag(b.d))}`)}${x.kg ? feld('Heaviest set', `${sch.top[0].toLocaleString('en-GB')}<small> kg</small>`, `${sch.top[1]} reps on ${kurz(tag(sch.d))}`) : ''}${feld('Workouts', x.mal.length, `${x.saetze} sets`)}${x.kg ? feld('Lifted', tonnen(x.vol), 'with this exercise') : ''}</div>
      <h3 class="wk">Last workouts</h3><div class="rang">${x.mal.slice(-3).reverse().map(y => `<div><span>${kurz(tag(y.d))}</span><b>${satzText(y.top)}${y.v ? `, ${Math.round(y.v).toLocaleString('en-GB')} kg in total` : ''}</b></div>`).join('')}</div></section>`;
    if (x.mal.length > 1) gymZeichner = ['#gu', v => linie(v, x.mal.map(y => ({ d: tag(y.d), w: y.w, y })), 'var(--kraft)', { stellen: x.kg ? 1 : 0, H: 230, text: p => `${fmt(p.d, { day: 'numeric', month: 'long' })}\n${satzText(p.y.top)}${x.kg ? `\nMax about ${p.w.toFixed(1)} kg` : ''}` })];
    }
    const lieb = G.u.slice().sort((p, q) => q.saetze - p.saetze), alle = [...G.tage], vol = G.u.reduce((p, x) => p + x.vol, 0), saetze = lieb.reduce((p, x) => p + x.saetze, 0), v = VERGLEICH.filter(y => vol >= y[0]).pop(), anz = v && Math.floor(vol / v[0]), gross = alle.reduce((p, x) => x[1].vol > (p?.[1].vol || 0) ? x : p, null), lang = alle.reduce((p, x) => x[1].sek > (p?.[1].sek || 0) ? x : p, null), wt = [0, 0, 0, 0, 0, 0, 0]; alle.forEach(([d]) => wt[tag(d).getDay()]++);
    const lt = wt.indexOf(Math.max(...wt)), schwer = G.u.flatMap(x => x.mal.map(y => ({ ...y, n: x.name }))).reduce((p, x) => x.top[0] > (p?.top[0] || 0) ? x : p, null), kg = well.filter(x => x.weight).pop()?.weight, stark = G.u.filter(x => x.kg).sort((p, q) => q.best - p.best)[0], reps = [[1, 5, 'Heavy, 1 to 5'], [6, 12, 'Medium, 6 to 12'], [13, 999, 'Light, 13 or more']].map(([p, q, n]) => [n, gym.w.reduce((s2, w) => s2 + w[3].reduce((s3, u) => s3 + u[1].filter(y => y[1] >= p && y[1] <= q).length, 0), 0)]);
    high = `<section class="block"><h2>Highlights</h2><div class="lieb"><p>Your favourite exercise</p><h2>${esc(lieb[0].name)}</h2><p>${lieb[0].saetze} sets in ${lieb[0].mal.length} workouts</p></div>
      <div class="felder">${feld('Lifted in total', tonnen(vol), v ? `More than ${anz === 1 ? v[1] : `${anz} ${v[2]}`}` : 'Your first car is coming soon')}${schwer?.top[0] ? feld('Heaviest set', `${schwer.top[0].toLocaleString('en-GB')}<small> kg</small>`, `${esc(schwer.n)}, ${kurz(tag(schwer.d))}`) : ''}${stark && kg && !gym.beispiel ? feld('Strength to weight', `${(stark.best / kg).toFixed(2)}<small> ×</small>`, `your body weight, ${esc(stark.name)}`) : ''}${feld('Favourite day', ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][lt], `${wt[lt]} workouts`)}${gross ? feld('Biggest day', tonnen(gross[1].vol), `${esc(gross[1].name)}, ${kurz(tag(gross[0]))}`) : ''}${lang?.[1].sek ? feld('Longest workout', dauer(lang[1].sek), `${esc(lang[1].name)}, ${kurz(tag(lang[0]))}`) : ''}</div></section>`;
    const meist = `<section class="block"><h2>Most trained</h2><div class="rang">${lieb.slice(0, 6).map(x => `<div><span>${esc(x.name)}</span><b>${x.saetze} sets</b><i style="width:${x.saetze / lieb[0].saetze * 100}%"></i></div>`).join('')}</div></section>`, bereiche = `<section class="block"><h2>Rep ranges</h2><div class="rang">${reps.map(([n, c]) => `<div><span>${n}</span><b>${Math.round(c / saetze * 100)} %</b><i style="width:${c / saetze * 100}%"></i></div>`).join('')}</div></section>`, rek = `<section class="block"><h2>Recent records</h2>${G.rekorde.length ? `<div class="rang">${G.rekorde.slice(-6).reverse().map(x => `<div><span>★ ${esc(x.name)}</span><b>${satzText(x.top)}, ${kurz(tag(x.d))}</b></div>`).join('')}</div>` : '<p class="klein">None yet.</p>'}</section>`;
    s += `<div class="paar gym">${ueb}${high}${gains}${rek}${meist}${bereiche}</div>`;
  }
  s += kalender;
  if (gym && !gym.beispiel) s += `<div class="quelle"><span>${gym.w.length} workouts from ${esc(gym.quelle)}, loaded ${kurz(tag(gym.stand))}</span><span class="knoepfe"><button type="button" id="gymwahl">Load new export</button><button type="button" class="weg-damit" id="gymweg">Remove</button></span><p class="fehler" id="gymfehler" role="alert"></p></div>`;
  z.innerHTML = s; if (gymZeichner.length) gymMalen();
}
const gymMalen = () => { const v = gymZeichner.length && $(gymZeichner[0]); if (v && v.clientWidth) gymZeichner[1](v); };
addEventListener('resize', gymMalen); addEventListener('hashchange', gymMalen);
function oeffneGymTag(k) {
  const x = krafttage().get(k), w = (gym?.w || []).filter(y => y[0] === k); if (!x) return; if (!w.length) return x.id ? oeffne(plan.find(e => e.id === x.id)) : oeffne(null, akt.find(a => a.id === x.akt));
  const d = $('#detail'); d.innerHTML = `<div class="dk kraft"><div class="dz"><p>${fmt(tag(k), { weekday: 'long', day: 'numeric', month: 'long' })}</p><button type="button" data-zu aria-label="Close">×</button></div><h2 id="dtitel">${esc(x.name)}${x.sek ? `, ${dauer(x.sek)}` : ''}</h2></div><div class="di"><p>${x.saetze} sets, ${Math.round(x.vol).toLocaleString('en-GB')} kg lifted${x.neu ? `, ${x.neu} ${x.neu === 1 ? 'new record' : 'new records'}` : ''}</p><ul class="schritte">${w.flatMap(y => y[3]).map(([n, s]) => `<li>${esc(n)}<span>${s.map(satzText).join('<br>')}</span></li>`).join('')}</ul></div>`; if (!d.open) d.showModal();
}
$('#gymdatei').addEventListener('change', ev => { if (ev.target.files[0]) gymDatei(ev.target.files[0]); ev.target.value = ''; });
$('#k-inhalt').addEventListener('change', ev => { if (ev.target.id === 'uebwahl') { gymUebung = ev.target.value; zeigeKraft(); $('#uebwahl').focus(); } });

// ---------- Recovery ----------
// Schlafzeiten, Phasen, Stress und Body Battery legt garmin-holen.ps1 auf diesem PC in ../daten/garmin.js ab.
const G = () => window.GARMIN?.tage || {};
let garminStand = '', garminDatei = null;
// Garmin-Werte kommen aus dem privaten Feld GarminDaten bei Intervals.icu (stuendlicher Abruf ueber GitHub), am PC zusaetzlich aus ../daten/garmin.js.
// Gibt es einen Tag doppelt, gewinnt der Stand mit mehr Schritten, denn die wachsen ueber den Tag nur.
function garminSetzen() {
  if (window.GARMIN?.beispiel) return mischen();
  const tage = {}; let stand = garminDatei?.stand || '';
  for (const x of wellRoh) if (x.GarminDaten) try { const t = JSON.parse(x.GarminDaten); if (t && typeof t === 'object') { tage[x.id] = t; if (x.updated) { const u = new Date(x.updated), s = `${iso(u)}T${uhrzeit(u)}`; if (s > stand) stand = s; } } } catch { }
  for (const [d, t] of Object.entries(garminDatei?.tage || {})) tage[d] = (t.schritte || 0) > (tage[d]?.schritte || 0) ? { ...tage[d], ...t } : { ...t, ...tage[d] };
  const k = Object.keys(tage).sort(); window.GARMIN = k.length ? { stand, tage: Object.fromEntries(k.map(d => [d, tage[d]])) } : undefined; mischen();
}
function garminLaden() {
  if (!lokal || window.GARMIN?.beispiel) return;
  const s = document.createElement('script'); s.src = '../daten/garmin.js?' + Date.now();
  s.onload = () => { s.remove(); garminDatei = window.GARMIN; garminSetzen(); if (garminDatei?.stand !== garminStand) { garminStand = garminDatei?.stand; zeigeRecovery(); zeigeHeute(); zeigeForm(); } }; s.onerror = () => s.remove(); document.head.append(s);
}
const PHASEN = [['tief', 'Deep', '#5e5ce6'], ['kern', 'Light', '#5ac8f5'], ['rem', 'REM', '#c77dff'], ['wach', 'Awake', '#8e8e93']], STRESS = [['sruhe', 'Rest', '#3f9bff'], ['sleicht', 'Low', '#ffd60a'], ['smittel', 'Medium', '#ff9f45'], ['shoch', 'High', '#ff6259']];
const stressWort = v => v <= 25 ? 'Rest range' : v <= 50 ? 'Low' : v <= 75 ? 'Medium' : 'High';
// Ein Balken mit Anteilen und darunter die Werte. teiler: Sekunden oder Minuten.
function anteile(t, l, sek) { const da = l.filter(([k]) => t[k] > 0), ges = da.reduce((s, [k]) => s + t[k], 0); return ges ? `<div class="anteil" aria-hidden="true">${da.map(([k, , f]) => `<i style="flex:${t[k]};background:${f}"></i>`).join('')}</div><ul class="anteile">${da.map(([k, n, f]) => `<li><i style="background:${f}"></i>${n}<b>${dauer(t[k] * sek)}</b><span>${Math.round(t[k] / ges * 100)}%</span></li>`).join('')}</ul>` : ''; }
const phasen = t => anteile(t, PHASEN, 1);
// Schwebende Balken fuer die letzten 14 Tage, von lo bis hi auf einer Skala von 0 bis 100.
const saeulen = (l, f, name) => `<div class="saeulen" style="--f:${f}">${l.map(x => `<div title="${kurz(x.d)}: ${x.hi == null ? 'no data' : x.lo ? `${x.lo} to ${x.hi}` : x.hi}" aria-label="${kurz(x.d)}, ${name} ${x.hi == null ? 'no data' : x.lo ? `${x.lo} to ${x.hi}` : x.hi}" role="img"><span>${x.hi == null ? '' : `<i style="bottom:${x.lo || 0}%;height:${Math.max(3, x.hi - (x.lo || 0))}%${x.f ? `;background:${x.f}` : ''}">${x.hi - (x.lo || 0) >= (x.lo ? 34 : 18) ? `<b>${Math.round(x.hi)}</b>${x.lo ? `<b>${Math.round(x.lo)}</b>` : ''}` : ''}</i>${x.hi - (x.lo || 0) >= (x.lo ? 34 : 18) ? '' : `<u style="bottom:${x.hi}%">${Math.round(x.hi)}</u>`}`}</span><small>${x.d.getDate()}</small></div>`).join('')}</div>`;
// Minuten ab Mitternacht des Aufwachtags, am Vorabend negativ.
const abMitternacht = (s, d) => Math.round((tag(s) - d) / 864e5) * 1440 + +s.slice(11, 13) * 60 + +s.slice(14, 16), alsUhr = m => { m = (Math.round(m) % 1440 + 1440) % 1440; return `${zwei(Math.floor(m / 60))}:${zwei(m % 60)}`; };
function rhythmus() {
  const h = heute(), l = [6, 5, 4, 3, 2, 1, 0].map(i => { const d = plus(h, -i), t = G()[iso(d)]; return { d, t, a: t?.von ? abMitternacht(t.von, d) : null, b: t?.bis ? abMitternacht(t.bis, d) : null }; }), da = l.filter(x => x.a != null); if (!da.length) return '<p class="klein">No sleep times in the last 7 nights.</p>';
  const lo = Math.floor((Math.min(...da.map(x => x.a)) - 20) / 60) * 60, hi = Math.ceil((Math.max(...da.map(x => x.b)) + 20) / 60) * 60, p = m => (m - lo) / (hi - lo) * 100, ma = mitt(da.map(x => x.a)), mb = mitt(da.map(x => x.b)), streu = Math.round(mitt(da.map(x => Math.abs(x.a - ma)))), marken = [], takt = hi - lo > 960 ? 240 : 120; for (let m = Math.ceil(lo / takt) * takt; m <= hi; m += takt) marken.push(m);
  const band = da.length > 1 ? `<s style="left:${p(ma)}%;width:${p(mb) - p(ma)}%"></s>` : '';
  const worte = s => { const m = Math.round(s / 60), st = Math.floor(m / 60), r = m % 60, t = (n, w) => `${n}<small> ${w}${n === 1 ? '' : 's'}</small>`; return [st ? t(st, 'hour') : '', r || !st ? t(r, 'minute') : ''].filter(Boolean).join('<small> and </small>'); };
  const feld = (n, z, u) => `<div><h3>${n}</h3><p class="zahl">${z}</p><p>${u}</p></div>`, von = `Average of ${da.length} ${da.length === 1 ? 'night' : 'nights'}`;
  return `<div class="felder drei3">${feld('Sleep', worte(mitt(da.map(x => (x.t.tief || 0) + (x.t.kern || 0) + (x.t.rem || 0)))), von)}${feld('Awake at night', worte(mitt(da.map(x => x.t.wach || 0))), von)}${feld('Bedtime', da.length < 3 ? '–' : `± ${worte(streu * 60)}`, da.length < 3 ? 'Needs a few more nights' : streu <= 30 ? 'Very steady' : streu <= 60 ? 'Fairly steady' : 'Varies a lot')}</div>
    <div class="rhythmus">${l.map(x => `<button type="button" ${x.a != null && well.some(w => w.id === iso(x.d) && w.sleepSecs) ? `data-nacht="${iso(x.d)}"` : 'disabled'} aria-label="${fmt(x.d, { weekday: 'long' })}, ${x.a == null ? 'no data' : `${x.t.von.slice(11)} to ${x.t.bis.slice(11)}`}"><b>${fmt(x.d, { weekday: 'short' })}</b><span>${marken.map(m => `<u style="left:${p(m)}%"></u>`).join('')}${band}${x.a == null ? '' : `<i style="left:${p(x.a)}%;width:${p(x.b) - p(x.a)}%"></i>`}</span><small>${x.a == null ? 'no data' : `${x.t.von.slice(11)}–${x.t.bis.slice(11)}`}</small></button>`).join('')}${da.length > 1 ? `<div class="skala schnitt"><b>Avg</b><span>${marken.map(m => `<u style="left:${p(m)}%"></u>`).join('')}<i style="left:${p(ma)}%;width:${p(mb) - p(ma)}%"></i></span><small>${alsUhr(ma)}–${alsUhr(mb)}</small></div>` : ''}<div class="skala" aria-hidden="true"><b></b><span>${marken.map(m => `<em style="left:${p(m)}%">${alsUhr(m)}</em>`).join('')}</span><small></small></div></div>`;
}
// Erfundene Beispieldaten, werden nie gespeichert.
function garminBeispiel() {
  const tage = {}, h = heute(); let z = 11; const zu = () => (z = z * 16807 % 2147483647) / 2147483647;
  for (let i = 20; i >= 0; i--) { const d = plus(h, -i), a = new Date(plus(d, -1)); a.setMinutes(23 * 60 + 10 + Math.round((zu() - .5) * 80)); const s = Math.round(24600 + zu() * 5000), wach = Math.round(600 + zu() * 1500), b = new Date(+a + (s + wach) * 1000), f = x => `${iso(x)}T${zwei(x.getHours())}:${zwei(x.getMinutes())}`, tief = Math.round(s * (.15 + zu() * .07)), rem = Math.round(s * (.19 + zu() * .06)), st = Math.round(24 + zu() * 22), mx = Math.round(70 + zu() * 28);
    tage[iso(d)] = { von: f(a), bis: f(b), tief, rem, kern: s - tief - rem, wach, stress: st, smax: 80 + Math.round(zu() * 15), sruhe: Math.round(620 - st * 6), sleicht: Math.round(150 + st * 3), smittel: Math.round(20 + st * 1.6), shoch: Math.round(zu() * 30), bmin: Math.round(12 + zu() * 22), bmax: mx, bjetzt: Math.round(mx * .7), fit: { alter: +(33.6 - (20 - i) * .06).toFixed(1), echt: 35, best: 29, min: [40, 75], tage: [1.5, 3], puls: [60, null], bmi: [25, 22] } }; }
  return { beispiel: true, stand: iso(h) + 'T08:00', tage };
}
// Schlafphasen je Nacht. Garmin liefert nur die Dauer je Phase, keine Uhrzeiten. Ohne Auswahl zeigt die Liste den Schnitt.
let phTag = null;
function schlafphasen() {
  const h = heute(), l = [6, 5, 4, 3, 2, 1, 0].map(i => { const d = plus(h, -i), t = G()[iso(d)]; return { k: iso(d), n: fmt(d, { weekday: 'short' }), lang: fmt(d, { weekday: 'long' }), t: t?.kern ? t : null }; }), da = l.filter(x => x.t); if (!da.length) return '<p class="klein">No sleep stages in the last 7 nights.</p>';
  const schnitt = { k: '', n: 'Avg', lang: 'Average', t: Object.fromEntries(PHASEN.map(([k]) => [k, mitt(da.map(x => x.t[k] || 0))])) }, alle = [...l, schnitt], schlaf = t => (t.tief || 0) + (t.kern || 0) + (t.rem || 0), hoch = Math.ceil(Math.max(...da.map(x => schlaf(x.t) + (x.t.wach || 0))) / 7200) * 7200, w = da.find(x => x.k === phTag) || schnitt, kurzD = s => { const m = Math.round(s / 60); return `${Math.floor(m / 60)}h${zwei(m % 60)}`; };
  const wertung = x => x.t.score || well.find(y => y.id === x.k)?.sleepScore, punkte = (w === schnitt ? da : [w]).map(wertung).filter(Boolean), score = punkte.length ? Math.round(mitt(punkte)) : null;
  const linien = []; for (let s = 0; s <= hoch; s += hoch > 28800 ? 14400 : 7200) linien.push(s);
  return `<div class="schlafph"><div class="stapel"><div class="linien" aria-hidden="true">${linien.map(s => `<u style="bottom:${s / hoch * 100}%"><em>${s / 3600}h</em></u>`).join('')}</div>${alle.map(x => `<button type="button" data-phase="${x.k}" ${x.t ? '' : 'disabled'} aria-pressed="${x === w}" class="${x === schnitt ? 'avg' : ''}" aria-label="${x.lang}, ${x.t ? `${dauer(schlaf(x.t))} asleep` : 'no data'}"><span>${x.t ? `<b>${kurzD(schlaf(x.t))}</b>${[...PHASEN].reverse().filter(([k]) => x.t[k] > 0).map(([k, , f]) => `<i style="height:${x.t[k] / hoch * 100}%;background:${f}"></i>`).join('')}` : ''}</span><small>${x.n}</small></button>`).join('')}</div>
    <div class="phliste"><h3>${w === schnitt ? `Average of ${da.length} ${da.length === 1 ? 'night' : 'nights'}` : `${w.lang}, ${w.t.von.slice(11)} to ${w.t.bis.slice(11)}`}</h3><div class="phkopf"><p class="zahl">${dauer(schlaf(w.t)).replace(/ (h|min)/g, '<small> $1</small>')}</p>${score ? `<p class="zahl">${score}<small> Sleep Score</small></p>` : ''}</div>${anteile(w.t, PHASEN, 1).replace(/<div class="anteil".*?<\/div>/, '')}</div></div>`;
}
// Fitnessalter im Detail: Verlauf und Garmins vier Einfluesse.
function oeffneFitalter() {
  const l = fitWerte(), v = l[l.length - 1], d = $('#detail'); if (!v) return;
  const zeilen = [['min', 'Vigorous minutes per week'], ['tage', 'Vigorous days per week'], ['puls', 'Resting HR'], ['bmi', 'BMI'], ['fett', 'Body fat, %']].filter(([k]) => v.f[k]);
  d.innerHTML = `<div class="dk alter"><div class="dz"><p>Fitness age</p><button type="button" data-zu aria-label="Close">×</button></div><h2 id="dtitel">${v.w.toFixed(1)}</h2></div><div class="di">${l.length > 1 ? '<svg id="g-alter" role="img" aria-label="Fitness age over time"></svg>' : ''}
    <table class="einfluss"><thead><tr><th>Based on</th><th>You</th><th>Garmin’s goal</th></tr></thead><tbody>${zeilen.map(([k, n]) => `<tr><td>${n}</td><td><b>${v.f[k][0]}</b></td><td>${v.f[k][1] ?? '–'}</td></tr>`).join('')}</tbody></table></div>`;
  if (!d.open) d.showModal(); const g = $('#g-alter'); if (g) linie(g, l, '#ff9f45', { stellen: 1, luecke: 10, text: x => `${fmt(x.d, { day: 'numeric', month: 'long' })}\nFitness age ${x.w.toFixed(1)}` });
}
function zeigeRecovery() {
  const h = heute(), r = erholung(), e = amTag(h)[0], w = r.wert, vier = Array.from({ length: 14 }, (_, i) => plus(h, i - 13)), g = G(), t = g[iso(h)] || {}, da = !!window.GARMIN, f = v => v >= 75 ? '#30d158' : v >= 55 ? '#ffd60a' : '#ff6259';
  const fit = fitWerte().pop(), alt = fit && (h - fit.d) / 864e5 > 7 ? `, updated ${kurz(fit.d)}` : '', bjetzt = t.bjetzt ?? null, stufe = bjetzt > 75 ? 'Very high' : bjetzt > 50 ? 'High' : bjetzt > 25 ? 'Medium' : 'Low';
  let s = window.GARMIN?.beispiel ? '<div class="beispiel"><b>Example data</b><span>The Garmin values here are made up. They only show what it looks like once Garmin is connected.</span><button type="button" id="garminweg">Hide</button></div>' : '';
  s += `<section class="rkopf">
      <div class="glas-in k-erholung k-akku">${bogen('Body Battery', bjetzt, bjetzt, '#5ac8f5')}<div><h3>Body Battery</h3>${bjetzt == null ? '<p>Shows up once your watch has synced today.</p>' : `<p class="stark">${stufe}</p><p>${t.bmin} to ${t.bmax} today</p>`}</div></div>
      <div class="glas-in k-erholung">${KACHEL.erholung({ r, e })}</div>
      <div class="glas-in k-erholung k-fitalter">${bogen('Fitness age', fit ? fit.w.toFixed(1) : null, fit ? Math.max(0, (fit.f.echt - fit.w) / Math.max(1, fit.f.echt - fit.f.best) * 100) : 0, '#ff9f45')}<div><h3>Fitness age</h3>${fit ? `<p class="stark">${fitWort(fit.f)}</p><p>Best possible: ${fit.f.best}${alt}</p>` : '<p>Comes from Garmin with the next update.</p>'}</div>${fit ? '<button type="button" class="flaeche" data-fitalter aria-label="Open fitness age"></button>' : ''}</div></section>
    <section class="block"><h2>Readiness, last 14 days</h2>${saeulen(vier.map(d => { const v = erholung(d).wert; return { d, hi: v, f: v == null ? '' : f(v) }; }), '#30d158', 'readiness')}</section>`;
  if (!da) s += `<div class="import garmin"><h2>Add sleep times, sleep stages, stress and Body Battery</h2><p>Garmin offers these through its official Personal API. An hourly job saves them in a private field at Intervals.icu, and this page reads them from there.</p><p>If they are missing for longer, the job has stopped or the <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noopener noreferrer">Garmin key</a> has expired.</p><button type="button" id="garminbeispiel">See example</button></div>`;
  else {
    const bb = vier.map(d => ({ d, lo: g[iso(d)]?.bmin, hi: g[iso(d)]?.bmax })), st = vier.map(d => ({ d, hi: g[iso(d)]?.stress })), stw = st.filter(x => x.hi).map(x => x.hi);
    s += `<section class="block"><h2>Sleep stages, last 7 nights</h2>${schlafphasen()}</section>
      <div class="paar"><section class="block"><h2>Stress</h2><p class="gross">${t.stress ?? '–'} <small>${t.stress ? `${stressWort(t.stress)}${stw.length > 3 ? `, ⌀ ${Math.round(mitt(stw))}` : ''}` : 'no data today'}</small></p>${anteile(t, STRESS, 60)}${saeulen(st, '#ff9f45', 'stress')}</section>
      <section class="block"><h2>Body Battery</h2><p class="gross">${t.bjetzt ?? '–'} <small>${t.bmax ? `now, ${t.bmin} to ${t.bmax} today` : 'no data today'}</small></p>${saeulen(bb, '#5ac8f5', 'Body Battery')}<p class="klein">Each bar runs from the day’s lowest to its highest value.</p></section></div>
      <section class="block"><h2>Sleep rhythm, last 7 nights</h2>${rhythmus()}</section>`;
  }
  $('#r-inhalt').innerHTML = s;
}

// ---------- iPhone-Kalender: kalender-holen.ps1 legt die freigegebenen Kalender auf diesem PC in ../daten/kalender.js ab ----------
let kalStand = '', kalListe = [];
function kalenderLaden() {
  if (!lokal) return;
  const s = document.createElement('script'); s.src = '../daten/kalender.js?' + Date.now();
  s.onload = () => { s.remove(); const k = window.KALENDER; if (!k || k.stand === kalStand) return; kalStand = k.stand; try { kalListe = (k.kalender || []).flatMap(icsLesen); } catch (e) { console.error(e); kalListe = []; } zeigeHeute(); zeigePlan(); }; s.onerror = () => s.remove(); document.head.append(s);
}
// anfang ics
const ORTSZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
function inOrtszeit(j, mo, t, st, mi, zone) {
  if (!zone || zone === ORTSZONE) return new Date(j, mo, t, st, mi);
  try { const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }), soll = Date.UTC(j, mo, t, st, mi); let z = soll;
    for (let i = 0; i < 2; i++) { const p = Object.fromEntries(f.formatToParts(new Date(z)).map(x => [x.type, +x.value])); z += soll - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); } return new Date(z); } catch { return new Date(j, mo, t, st, mi); }
}
function icsZeit(w, zone) { const m = w.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d*(Z)?)?/); if (!m) return null; const [, j, mo, t, st, mi, z] = m; return st == null ? { d: new Date(+j, mo - 1, +t), ganz: true } : { d: z ? new Date(Date.UTC(+j, mo - 1, +t, +st, +mi)) : inOrtszeit(+j, mo - 1, +t, +st, +mi, zone), ganz: false }; }
function icsLesen(text) {
  const l = []; let e = null, tief = 0; const frei = s => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
  for (const z of String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (z === 'BEGIN:VEVENT') { e = { aus: new Set() }; continue; } if (!e) continue; if (z.startsWith('BEGIN:')) { tief++; continue; } if (tief) { if (z.startsWith('END:')) tief--; continue; }
    if (z === 'END:VEVENT') { if (e.start && e.status !== 'CANCELLED' || e.neu) l.push(e); e = null; continue; }
    const m = z.match(/^([A-Z-]+)((?:;(?:[^:"]|"[^"]*")*)?):(.*)$/); if (!m) continue; const [, n, p, w] = m, zone = p.match(/TZID="?([^;"]+)/)?.[1];
    if (n === 'SUMMARY') e.titel = frei(w); else if (n === 'LOCATION') e.ort = frei(w); else if (n === 'UID') e.uid = w; else if (n === 'STATUS') e.status = w; else if (n === 'DTSTART') e.start = icsZeit(w, zone); else if (n === 'DTEND') e.ende = icsZeit(w, zone);
    else if (n === 'DURATION') { const q = w.match(/P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/); if (q) e.lang = ((+q[1] || 0) * 10080 + (+q[2] || 0) * 1440 + (+q[3] || 0) * 60 + (+q[4] || 0)) * 6e4; }
    else if (n === 'RRULE') e.regel = Object.fromEntries(w.split(';').map(x => x.split('='))); else if (n === 'EXDATE') w.split(',').forEach(x => { const t = icsZeit(x, zone); if (t) e.aus.add(+t.d); }); else if (n === 'RECURRENCE-ID') e.neu = icsZeit(w, zone);
  }
  // Geaenderte Einzeltermine ersetzen den Termin aus der Serie.
  for (const x of l) if (x.neu) l.filter(y => y.regel && y.uid === x.uid).forEach(y => y.aus.add(+x.neu.d));
  return l.filter(x => x.start && x.status !== 'CANCELLED').map(x => ({ ...x, lang: x.ende ? x.ende.d - x.start.d : x.lang ?? (x.start.ganz ? 864e5 : 0) }));
}
const WT = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
// Alle Anfaenge eines Termins, die den Zeitraum beruehren.
function icsAnfaenge(e, von, bis) {
  const s = e.start.d, R = e.regel, mitZeit = d => new Date(d.getFullYear(), d.getMonth(), d.getDate(), s.getHours(), s.getMinutes()), da = d => +d + Math.max(e.lang, 1) > +von && d < bis; if (!R) return da(s) ? [s] : [];
  const n = Math.max(1, +R.INTERVAL || 1), max = +R.COUNT || Infinity, u = R.UNTIL && icsZeit(R.UNTIL), ende = u ? u.ganz ? plus(u.d, 1) - 1 : +u.d : Infinity, tage = (R.BYDAY || '').split(',').filter(Boolean).map(x => { const m = x.match(/^([+-]?\d+)?([A-Z]{2})$/); return m && { nr: +m[1] || 0, wt: WT.indexOf(m[2]) }; }).filter(Boolean), mt = (R.BYMONTHDAY || '').split(',').filter(Boolean).map(Number), mon = (R.BYMONTH || '').split(',').filter(Boolean).map(x => x - 1), pos = (R.BYSETPOS || '').split(',').filter(Boolean).map(Number), aus = []; let zahl = 0;
  const imMonat = (j, m) => { const letzter = new Date(j, m + 1, 0).getDate(), erster = new Date(j, m, 1).getMonth(); if (erster !== ((m % 12) + 12) % 12) return []; let l = [];
    if (tage.length) { for (let t = 1; t <= letzter; t++) { const w = new Date(j, m, t).getDay(); if (tage.some(x => x.wt === w && (!x.nr || x.nr === Math.ceil(t / 7) || x.nr === -Math.ceil((letzter - t + 1) / 7))) && (!mt.length || mt.includes(t))) l.push(t); } } else l = (mt.length ? mt : [s.getDate()]).map(t => t < 0 ? letzter + t + 1 : t).filter(t => t >= 1 && t <= letzter).sort((x, y) => x - y);
    if (pos.length) l = pos.map(p => l[p > 0 ? p - 1 : l.length + p]).filter(Boolean).sort((x, y) => x - y); return l.map(t => new Date(j, m, t)); };
  for (let i = 0; i < 20000; i++) {
    let l;
    if (R.FREQ === 'DAILY') { const d = plus(s, i * n); l = tage.length && !tage.some(x => x.wt === d.getDay()) || mon.length && !mon.includes(d.getMonth()) ? [] : [d]; if (d > bis) break; }
    else if (R.FREQ === 'WEEKLY') { const w = plus(montag(s), i * n * 7); if (w > bis) break; l = (tage.length ? tage.map(x => (x.wt + 6) % 7).sort((x, y) => x - y) : [(s.getDay() + 6) % 7]).map(x => plus(w, x)); }
    else if (R.FREQ === 'MONTHLY') { const w = new Date(s.getFullYear(), s.getMonth() + i * n, 1); if (w > bis) break; l = mon.length && !mon.includes(w.getMonth()) ? [] : imMonat(w.getFullYear(), w.getMonth()); }
    else if (R.FREQ === 'YEARLY') { const j = s.getFullYear() + i * n; if (new Date(j, 0, 1) > bis) break; l = (mon.length ? mon : [s.getMonth()]).flatMap(m => imMonat(j, m)); }
    else return da(s) ? [s] : [];
    for (const d of l.map(mitZeit)) { if (d < s) continue; if (+d > ende || ++zahl > max) return aus; if (da(d) && !e.aus.has(+d)) aus.push(d); }
  }
  return aus;
}
function icsAm(liste, d) {
  const bis = plus(d, 1), aus = [];
  for (const e of liste) for (const s of icsAnfaenge(e, d, bis)) { const f = new Date(+s + e.lang), beginnt = s >= d, endet = f <= bis; if (!e.start.ganz && !beginnt && f <= d) continue;
    aus.push({ titel: e.titel || 'Event', ort: e.ort || '', von: e.start.ganz || !beginnt && !endet ? '' : beginnt ? uhrzeit(s) : '00:00', bis: e.start.ganz || !endet || !e.lang ? '' : uhrzeit(f), ab: e.start.ganz ? -1 : +s }); }
  return aus.sort((x, y) => (x.von ? 1 : 0) - (y.von ? 1 : 0) || x.ab - y.ab || x.titel.localeCompare(y.titel));
}
// ende ics
let kalMerk = {}, kalMerkStand = '';
const termineAm = d => { if (kalMerkStand !== kalStand) { kalMerk = {}; kalMerkStand = kalStand; } return kalMerk[iso(d)] ??= icsAm(kalListe, d); };
function wochenTermine(m) {
  const h = heute(), l = [0, 1, 2, 3, 4, 5, 6].map(i => plus(m, i)).filter(d => d >= h || plus(m, 6) < h).flatMap(d => termineAm(d).map(x => ({ ...x, d }))); if (!l.length) return '';
  return `<ul class="termine">${l.slice(0, l.length > 3 ? 2 : 3).map(x => `<li><button type="button" data-tag="${iso(x.d)}"><b>${iso(x.d) === iso(h) ? 'Today' : fmt(x.d, { weekday: 'short' })}</b><span>${esc(x.titel)}</span><small>${x.von || 'all day'}</small></button></li>`).join('')}${l.length > 3 ? `<li><button type="button" data-tag="${iso(l[2].d)}"><b></b><span class="mehr">${l.length - 2} more this week</span></button></li>` : ''}</ul>`;
}

// ---------- Game Plan: Aufgaben direkt aus Todoist ----------
const TD = API.startsWith('/') ? '/todoist/api/v1' : 'https://api.todoist.com/api/v1', TDKEY = 'training.todoist';
let tdKey = null, todos = null, tdFehler = '', tatUhr; try { tdKey = localStorage.getItem(TDKEY); } catch { }
async function td(pfad, opt = {}, k = tdKey) {
  const r = await fetch(TD + pfad, { ...opt, cache: 'no-store', headers: { Authorization: 'Bearer ' + k, ...(opt.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { code: r.status }); const t = await r.text(); return t ? JSON.parse(t) : null;
}
const tdText = e => e.code === 401 || e.code === 403 ? 'Todoist rejects this token.' : e.code === 429 ? 'Too many requests to Todoist. Wait a moment.' : e.code ? `Todoist isn’t responding properly right now (${e.code}).` : 'No connection to Todoist.';
// Dieselben Marken wie im Widget. In Todoist heissen sie dort deutsch.
const MARKEN = { important: ['Important', 'Wichtig', '#ff9f0a'], urgent: ['Urgent', 'Dringend', '#ff5c7a'], today: ['Today', 'Heute', '#3f9bff'], soon: ['Soon', 'Bald', '#30d158'] };
const marke = l => Object.keys(MARKEN).find(k => [k, MARKEN[k][1]].some(n => n.toLowerCase() === String(l).toLowerCase()));
const uhrzeit = d => `${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
function todoLesen(x) {
  const s = x.due?.date || '', z = s.length > 10 && s.endsWith('Z') ? new Date(s) : null, l = (x.labels || []).map(String);
  return { id: String(x.id), roh: String(x.content || ''), text: String(x.content || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|__/g, ''), notiz: String(x.description || ''), due: x.due || null, tag: z ? iso(z) : s.slice(0, 10), uhr: z ? uhrzeit(z) : s.slice(11, 16), wieder: !!x.due?.is_recurring, prio: x.priority || 1, labels: l, marken: [...new Set(l.map(marke).filter(Boolean))], folge: x.child_order || 0, fertig: x.completed_at ? iso(new Date(x.completed_at)) : '' };
}
// Wiederkehrende Aufgaben meldet Todoist nach dem Abhaken nicht als erledigt. Darum merkt sich dieser Browser sie bis zum Tagesende.
const TDFERTIG = 'training.abgehakt'; let abgehakt = []; try { abgehakt = JSON.parse(localStorage.getItem(TDFERTIG)) || []; } catch { }
const abgehaktMerken = () => { abgehakt = abgehakt.filter(x => x.fertig >= iso(heute())); try { localStorage.setItem(TDFERTIG, JSON.stringify(abgehakt.filter(x => x.wieder))); } catch { } };
const wichtig = x => x.marken.includes('urgent') ? 2 : x.marken.includes('important') ? 1 : 0;
const ordnung = (a, b) => (a.tag || '9').localeCompare(b.tag || '9') || (a.uhr || '99').localeCompare(b.uhr || '99') || b.marken.includes('urgent') - a.marken.includes('urgent') || b.marken.includes('important') - a.marken.includes('important') || b.prio - a.prio || a.folge - b.folge || a.id.localeCompare(b.id);
// Holt alle Seiten einer Liste.
const tdAlle = async (pfad, feld = 'results') => { const l = []; let c = null; do { const r = await td(pfad + (c ? '&cursor=' + encodeURIComponent(c) : '')); l.push(...(r[feld] || [])); c = r.next_cursor; } while (c && l.length < 2000); return l; };
async function todosLaden() {
  if (!tdKey) return;
  try {
    const [o, f] = await Promise.all([tdAlle('/tasks?limit=200'), tdAlle(`/tasks/completed/by_completion_date?limit=200&since=${plus(new Date(), -14).toISOString().slice(0, 19)}Z&until=${plus(new Date(), 1).toISOString().slice(0, 19)}Z`, 'items').catch(() => [])]);
    const offen = o.filter(x => !x.checked && !x.is_deleted).map(todoLesen), ids = new Set(offen.map(x => x.id)), fertig = f.map(todoLesen).filter(x => !ids.has(x.id)), fid = new Set(fertig.map(x => x.id));
    abgehakt = abgehakt.filter(x => x.fertig === iso(heute()) && (x.wieder ? !offen.some(y => y.id === x.id && y.tag === x.tag) : !ids.has(x.id) && !fid.has(x.id)));
    todos = [...offen, ...fertig, ...abgehakt].sort(ordnung); tdFehler = '';
  } catch (e) { tdFehler = tdText(e); }
  if (geholt) todoNeuMalen();
}
// Heute dran: faellig, ueberfaellig oder mit der Marke "Heute". Erledigtes bleibt bis Mitternacht abgehakt stehen.
const nochDa = x => !x.fertig || x.fertig === iso(heute()), istHeute = x => x.tag ? x.tag <= iso(heute()) : x.marken.includes('today');
const heuteTodos = () => (todos || []).filter(x => nochDa(x) && istHeute(x));
const haken = x => { const u = x.marken.includes('urgent') ? '#ff5c7a' : x.marken.includes('important') ? '#ff9f0a' : { 4: '#ff6259', 3: '#ff9f45', 2: '#3f9bff' }[x.prio]; return `<button type="button" class="haken" role="checkbox" aria-checked="${!!x.fertig}" data-todo="${esc(x.id)}" data-tdtag="${x.tag}"${u ? ` style="--p:${u}"` : ''} aria-label="${esc(x.text)}"></button>`; };
const wannText = (x, amTagSelbst) => { const h = iso(heute()); return !x.tag ? '' : [x.tag < h && !x.fertig ? 'overdue' : amTagSelbst || x.tag === h ? '' : x.tag === iso(plus(heute(), 1)) ? 'tomorrow' : kurz(tag(x.tag)), x.uhr].filter(Boolean).join(' '); };
function homeTodos() {
  if (!tdKey) return '<div class="htodo"><div class="zeile"><h3>To-do</h3></div><a href="#plan" class="verbinden">Connect Todoist</a></div>';
  const l = heuteTodos(), auf = l.filter(x => !x.fertig).length;
  return `<div class="htodo"><div class="zeile"><h3><a href="#plan">To-do</a>${l.length ? `<small>${auf ? `${auf} open` : 'all done'}</small>` : ''}</h3><button type="button" class="pfeil" data-tdneu="${iso(heute())}" aria-label="Add task" title="Add task">+</button></div>${l.length ? `<ul>${l.map(x => `<li class="${x.fertig ? 'erl' : ''}">${haken(x)}<button type="button" class="text" data-tedit="${esc(x.id)}">${esc(x.text)}</button><small class="${x.tag && x.tag < iso(heute()) && !x.fertig ? 'spaet' : ''}">${wannText(x)}</small></li>`).join('')}</ul>` : `<p>${todos ? 'Nothing due today.' : tdFehler ? esc(tdFehler) : 'Loading …'}</p>`}</div>`;
}

// ---------- Game Plan: ein Tag mit Training, Terminen und Aufgaben ----------
let planTag = null;
function zeigePlan() {
  const h = heute(), hi = iso(h), d = planTag || h, di = iso(d), istH = di === hi, m = montag(d), T = todos || [], tl = amTag(d), te = termineAm(d);
  const extra = akt.filter(a => a.start_date_local.slice(0, 10) === di && !tl.some(x => gemacht(x) === a));
  const auf = istH ? heuteTodos() : T.filter(x => x.tag === di || (x.fertig === di && x.fertig !== hi)), zahl = tl.length + auf.length, ok = tl.filter(erledigt).length + auf.filter(x => x.fertig).length;
  const wort = istH ? 'Today' : di === iso(plus(h, 1)) ? 'Tomorrow' : di === iso(plus(h, -1)) ? 'Yesterday' : fmt(d, { weekday: 'long' });
  $('#g-kopf').innerHTML = `<div><h1>${wort}</h1><p>${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}</p></div><div class="g-rechts">${zahl ? `<svg viewBox="0 0 44 44" role="img" aria-label="${ok} of ${zahl} done"><circle cx="22" cy="22" r="18"/><circle cx="22" cy="22" r="18" pathLength="100" transform="rotate(-90 22 22)" class="ist" style="stroke-dasharray:${ok / zahl * 100} 200${ok ? '' : ';display:none'}"/></svg><p><b>${ok} of ${zahl}</b><br>done</p>` : ''}${tdKey ? `<button type="button" class="voll" data-tdneu="${di}">+ Add task</button>` : ''}</div>`;
  $('#g-woche').innerHTML = `<button type="button" class="pfeil" data-pwoche="-7" aria-label="Previous week">‹</button><div>${[0, 1, 2, 3, 4, 5, 6].map(i => { const x = plus(m, i), xi = iso(x), sp = [...new Set([...amTag(x), ...akt.filter(a => a.start_date_local.slice(0, 10) === xi)].map(e => art(e.type)))]; return `<button type="button" data-ptag="${xi}" aria-pressed="${xi === di}" class="${xi === hi ? 'jetzt' : ''}" aria-label="${fmt(x, { weekday: 'long', day: 'numeric', month: 'long' })}"><small>${fmt(x, { weekday: 'short' })}</small><b>${x.getDate()}</b><span>${sp.map(s => `<i class="${s}"></i>`).join('')}${termineAm(x).length ? '<i class="termin"></i>' : ''}${T.some(y => y.tag === xi && !y.fertig) ? '<i class="aufg"></i>' : ''}</span></button>`; }).join('')}</div><button type="button" class="pfeil" data-pwoche="7" aria-label="Next week">›</button>`;
  const sport = [...tl.map(e => ({ e, a: gemacht(e) })), ...extra.map(a => ({ a }))].map(({ e, a }) => { const t = e || a, k = art(t.type), z = e && zielVon(e), f = !e || erledigt(e); return `<section class="g-sport ${k}${f ? ' erl' : ''}"><button type="button" class="flaeche" ${e ? `data-auf="${esc(e.id)}"` : `data-akt="${esc(a.id)}"`} aria-label="Open ${esc(titel(e, a))}"></button><div><h3>Workout</h3><h2>${esc(k === 'kraft' ? titel(e, a) : artname(t.type))}</h2><p>${[k === 'kraft' ? '' : inhalt(e, a), t.moving_time ? dauer(t.moving_time) : '', !f ? zoneText(z) : '', a?.distance ? km(a.distance) : ''].filter(Boolean).map(esc).join(', ') || 'Pick your own exercises'}</p></div>${e && profil(e) || (k === 'kraft' ? HANTEL : '')}${e ? `<button type="button" class="haken gross-h" role="checkbox" aria-checked="${f}" data-haken="${esc(e.id)}" aria-label="${esc(titel(e))} done"></button>` : ''}</section>`; }).join('');
  const reihe = (x, amT, hell) => `<li ${hell && wichtig(x) && !x.fertig ? `class="vorn" style="--m:${MARKEN[wichtig(x) > 1 ? 'urgent' : 'important'][2]}"` : `class="${x.fertig ? 'erl' : ''}"`}>${haken(x)}<button type="button" class="text" data-tedit="${esc(x.id)}">${esc(x.text)}${x.notiz ? `<em>${esc(x.notiz.split('\n')[0])}</em>` : ''}</button><span class="chips">${x.marken.filter(k => k !== 'today').map(k => `<i style="--m:${MARKEN[k][2]}">${MARKEN[k][0]}</i>`).join('')}</span><small class="${x.tag && x.tag < hi && !x.fertig ? 'spaet' : ''}">${wannText(x, amT)}${x.wieder ? ' ↻' : ''}</small></li>`;
  const karte = (n, l, amT, hell) => l.length ? `<section class="g-karte"><h3>${n}<small>${l.filter(x => !x.fertig).length || '✓'}</small></h3><ul class="todos">${l.map(x => reihe(x, amT, hell)).join('')}</ul></section>` : '';
  const form = `<form id="todoistform" class="g-karte"><h2>Connect your to-do list</h2><p>The dashboard then uses the same list as your widget.</p><ol><li>Open <a href="https://app.todoist.com/app/settings/integrations/developer" target="_blank" rel="noopener noreferrer">Todoist, Integrations, Developer</a> and copy your API token.</li><li>Paste it here.</li></ol><label for="tdtoken">Todoist API token</label><input id="tdtoken" type="password" autocomplete="off" spellcheck="false" required><p class="fehler" id="tdfehler" role="alert"></p><button class="voll">Connect</button><p class="klein">The token stays in this browser and is only sent to Todoist.</p></form>`;
  $('#g-tag').innerHTML = `${sport || `<section class="g-sport ruhe"><div><h3>Workout</h3><h2>${di < hi ? 'No workout' : 'Rest Day'}</h2><p>${istH ? 'Nothing planned for today.' : 'Nothing planned for this day.'}</p></div>${RUHE}</section>`}
    ${te.length ? `<section class="g-karte"><h3>Calendar</h3><ul class="g-termine">${te.map(x => `<li><b>${x.von || 'All day'}</b><i></i><span>${esc(x.titel)}${x.ort || x.bis ? `<em>${[x.von && x.bis ? `until ${x.bis}` : '', esc(x.ort)].filter(Boolean).join(', ')}</em>` : ''}</span></li>`).join('')}</ul></section>` : ''}
    ${!tdKey ? '' : auf.length ? karte('To-do', auf, true) : `<section class="g-karte"><h3>To-do</h3><p>${todos ? istH ? 'Nothing due today.' : 'No tasks on this day.' : tdFehler ? '' : 'Loading …'}</p></section>`}${tdKey && tdFehler ? `<p class="fehler">${esc(tdFehler)}</p>` : ''}`;
  // "More to do": alles ohne Datum, davor Wichtiges und Dringendes, auch wenn es erst spaeter in dieser Woche faellig ist.
  const so = iso(plus(montag(h), 6)), eilt = x => wichtig(x) && x.tag > hi && x.tag <= so, mehr = T.filter(x => nochDa(x) && x.tag !== di && (x.tag ? eilt(x) : !(istH && istHeute(x)))).sort((a, b) => wichtig(b) - wichtig(a)), nah = T.filter(x => nochDa(x) && x.tag > hi && x.tag !== di && x.tag <= iso(plus(h, 14)) && !eilt(x)), spaeter = T.filter(x => nochDa(x) && x.tag > iso(plus(h, 14)) && x.tag !== di);
  const rest = $('#g-rest'), hat = !!$('#todoistform');
  if (tdKey) rest.innerHTML = karte('More to do', mehr, false, true) + karte('Coming up', nah) + karte('Later', spaeter); else rest.innerHTML = '';
  if (tdKey) $('#g-todoist').innerHTML = ''; else if (!hat) $('#g-todoist').innerHTML = form;
  rest.hidden = !rest.innerHTML; zeigeWissen();
}
function meldung(t) { clearTimeout(tatUhr); $('#toast').innerHTML = `<span>${esc(t)}</span>`; $('#toast').hidden = false; tatUhr = setTimeout(() => $('#toast').hidden = true, 5000); }
const todoNeuMalen = () => { const f = document.activeElement?.dataset?.todo; zeigeHeute(); zeigePlan(); if (f) document.querySelector(`main:not([hidden]) [data-todo="${CSS.escape(f)}"]`)?.focus({ preventScroll: true }); };
async function todoFertig(id, t) {
  const x = todos?.find(y => y.id === id && y.tag === t); if (!x) return;
  if (x.fertig && x.wieder) return meldung('This task repeats and has already moved to its next date.');
  const war = x.fertig; x.fertig = war ? '' : iso(heute()); abgehakt = abgehakt.filter(y => y !== x && !(y.id === id && y.tag === t)); if (!war) abgehakt.push(x); todoNeuMalen();
  try { await td(`/tasks/${encodeURIComponent(id)}/${war ? 'reopen' : 'close'}`, { method: 'POST' }); abgehaktMerken(); if (x.wieder) todosLaden(); }
  catch (e) { x.fertig = war; abgehakt = abgehakt.filter(y => y !== x); todoNeuMalen(); meldung('Not saved. ' + tdText(e)); }
}

// ---------- Aufgabe anlegen oder aendern: dieselben Felder wie im Widget ----------
let te = null;
// Erst nur ansehen, bearbeiten ueber den Knopf. Erledigtes laesst sich nur ansehen.
function todoAnsehen(id) {
  const x = todos?.find(y => y.id === id && !y.fertig) || todos?.find(y => y.id === id); if (!x) return;
  const wann = x.tag && `${fmt(tag(x.tag), { weekday: 'short', day: 'numeric', month: 'short', ...(x.tag.slice(0, 4) === iso(heute()).slice(0, 4) ? {} : { year: 'numeric' }) })}${x.uhr ? `, ${x.uhr}` : ''}`;
  const chips = [...(wann ? [[`Deadline: ${wann}`, '#ff6259']] : []), ...x.marken.map(k => [MARKEN[k][0], MARKEN[k][2]])], d = $('#detail');
  d.innerHTML = `<div class="di tansicht"><div class="dz"><h2 id="dtitel">Task</h2><button type="button" data-zu aria-label="Close">×</button></div>
    <div class="tfeld"><p class="${x.fertig ? 'erl' : ''}">${esc(x.text)}</p>${x.notiz ? `<p>${esc(x.notiz)}</p>` : ''}</div>${chips.length ? `<div class="tchips">${chips.map(([t, f]) => `<span style="--m:${f}">${t}</span>`).join('')}</div>` : ''}
    ${x.wieder ? '<p class="klein">This task repeats.</p>' : ''}${x.fertig ? '<p class="klein">Done</p>' : `<div class="tknoepfe eins"><button type="button" class="voll" data-tbearb="${esc(x.id)}">Edit</button></div>`}</div>`;
  if (!d.open) d.showModal();
}
function todoOeffnen(id, amT) {
  const x = id && todos.find(y => y.id === id && !y.fertig); if (id && !x) return;
  const t = x?.tag || amT || iso(heute()); te = { x, tag: t, monat: tag(t), frist: !!x?.tag, marken: new Set(x?.marken || []) };
  const d = $('#detail'); d.innerHTML = `<form id="todoform" class="di" method="dialog"><div class="dz"><h2 id="dtitel">${x ? 'Edit task' : 'New task'}</h2><button type="button" data-zu aria-label="Close">×</button></div>
    <div class="tfeld"><input id="t-titel" maxlength="500" placeholder="Title" aria-label="Title" autocomplete="off" value="${esc(x?.roh)}"><textarea id="t-notiz" maxlength="2000" rows="3" placeholder="Description" aria-label="Description">${esc(x?.notiz)}</textarea></div>
    <div id="t-marken" role="group" aria-label="Tags"></div><div id="t-frist"><div id="t-kal"></div><div class="reihe"><label for="t-uhr">Time (optional)</label><input type="time" id="t-uhr" value="${x?.uhr || ''}"></div></div>
    ${x?.wieder ? '<p class="klein">This task repeats. A new date only moves the next one.</p>' : ''}<p class="fehler" id="dfehler" role="alert"></p>
    <div class="tknoepfe">${x ? '<button type="button" class="weg-damit" id="t-weg">Delete</button>' : '<button type="button" data-zu>Cancel</button>'}<button class="voll">${x ? 'Save' : 'Add task'}</button></div></form>`;
  todoMalen(); if (!d.open) d.showModal(); $('#t-titel').focus();
}
function todoMalen() {
  const m = new Date(te.monat.getFullYear(), te.monat.getMonth(), 1), hi = iso(heute()), leer = (m.getDay() + 6) % 7, n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  $('#t-marken').innerHTML = [['deadline', 'Deadline', '#ff6259'], ...Object.entries(MARKEN).map(([k, v]) => [k, v[0], v[2]])].map(([k, t, f]) => `<button type="button" data-tmarke="${k}" style="--m:${f}" aria-pressed="${k === 'deadline' ? te.frist : te.marken.has(k)}">${t}</button>`).join('');
  $('#t-frist').hidden = !te.frist;
  $('#t-kal').innerHTML = `<div class="zeile"><b>${fmt(m, { month: 'long', year: 'numeric' })}</b><span class="blaettern"><button type="button" class="pfeil" data-tmonat="-1" aria-label="Previous month">‹</button><button type="button" class="pfeil" data-tmonat="1" aria-label="Next month">›</button></span></div><div class="tkal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => `<small>${w}</small>`).join('')}${'<span></span>'.repeat(leer)}${Array.from({ length: n }, (_, i) => { const k = iso(plus(m, i)); return `<button type="button" data-ttag="${k}" aria-pressed="${k === te.tag}" class="${k === hi ? 'jetzt' : k < hi ? 'alt' : ''}" aria-label="${fmt(plus(m, i), { weekday: 'long', day: 'numeric', month: 'long' })}">${i + 1}</button>`; }).join('')}</div>`;
}
// Schreibt ueber denselben Weg wie das Widget (Sync-Befehle), damit Uhrzeiten und Wiederholungen gleich bleiben.
async function tdBefehl(type, args) {
  const uuid = crypto.randomUUID(), r = await td('/sync', { method: 'POST', body: JSON.stringify({ commands: [{ type, uuid, ...(type === 'item_add' ? { temp_id: crypto.randomUUID() } : {}), args }] }) }), s = r?.sync_status?.[uuid];
  if (s !== 'ok') throw Object.assign(new Error(s?.error || 'sync'), { code: s?.http_code || 400 });
}
async function todoSpeichern() {
  const x = te.x, titelT = $('#t-titel').value.trim(), f = $('#dfehler'), b = $('#todoform .voll'), u = $('#t-uhr').value; if (!titelT) { f.textContent = 'Please enter a title.'; return $('#t-titel').focus(); }
  const labels = [...(x?.labels || []).filter(l => !marke(l) || te.marken.has(marke(l)))]; for (const k of te.marken) if (!labels.some(l => marke(l) === k)) labels.push(MARKEN[k][1]);
  const args = { content: titelT, description: $('#t-notiz').value.trim(), labels }, anders = !x || te.frist !== !!x.tag || (te.frist && (te.tag !== x.tag || u !== x.uhr));
  if (anders && (te.frist || x)) args.due = te.frist ? { date: te.tag + (u ? `T${u}:00` : ''), ...(x?.wieder ? { string: x.due.string, lang: x.due.lang, is_recurring: true } : {}) } : null;
  b.disabled = true; f.textContent = '';
  try { await tdBefehl(x ? 'item_update' : 'item_add', x ? { id: x.id, ...args } : args); $('#detail').close(); await todosLaden(); meldung(x ? 'Task saved.' : 'Task added.'); }
  catch (e) { b.disabled = false; f.textContent = 'Not saved. ' + tdText(e); }
}
async function todoLoeschen(b) {
  if (!('sicher' in b.dataset)) { b.dataset.sicher = ''; b.textContent = 'Really delete?'; return; } b.disabled = true;
  try { await td(`/tasks/${encodeURIComponent(te.x.id)}`, { method: 'DELETE' }); $('#detail').close(); await todosLaden(); meldung('Task deleted.'); } catch (e) { b.disabled = false; $('#dfehler').textContent = 'Not deleted. ' + tdText(e); }
}
async function todoistVerbinden() {
  const f = $('#tdtoken'), k = f.value.replace(/\s/g, ''), b = $('#todoistform button'); if (!/^[\x21-\x7e]{16,}$/.test(k)) return $('#tdfehler').textContent = 'This doesn’t look like a Todoist token.'; b.disabled = true;
  try { await td('/tasks?limit=1', {}, k); tdKey = k; try { localStorage.setItem(TDKEY, k); } catch { } $('#g-todoist').innerHTML = ''; zeigeHeute(); zeigePlan(); await todosLaden(); } catch (e) { $('#tdfehler').textContent = tdText(e); b.disabled = false; }
}

// ---------- Daily Helper: Einkaufsliste ----------
// Liegt als Kommentare in einem eigenen Todoist-Projekt: auf allen Geraeten gleich, aber nicht zwischen den Aufgaben im Widget. Abgehaktes beginnt mit einem Haken.
const EKNAME = 'Shopping list', EKOK = '✓ '; let ek = null, ekId = '', ekFehler = '', ekOffen = 0, ekKette = Promise.resolve();
const ekText = e => e.projekt ? 'Todoist can’t create the list. Your plan may have reached its project limit.' : tdText(e);
// Geschaefte: Name, Adresse bei marktguru, Farbe. Dahinter liegt immer das aktuelle Flugblatt.
const LAEDEN = [['Billa', 'billa', '#ffd60a'], ['Billa Plus', 'billa-plus', '#ff9f45'], ['Spar', 'spar', '#30d158'], ['Eurospar', 'eurospar', '#4cd9b0'], ['Interspar', 'interspar', '#a5e05a'], ['Hofer', 'hofer', '#5ac8f5'], ['Lidl', 'lidl', '#6aa8ff'], ['dm', 'dm', '#c77dff']];
$('#prospekte').innerHTML = LAEDEN.map(([n, s, f]) => `<a href="https://www.marktguru.at/rp/${s}-prospekte" target="_blank" rel="noopener noreferrer" style="--m:${f}"><i></i>${n}<span aria-hidden="true">↗</span></a>`).join('');
// Sucht nur nach dem Artikel, ohne Menge: "2x Milch" und "Mehl 1 kg" werden zu "Milch" und "Mehl".
const MENGE = '\\d+(?:[.,]\\d+)?\\s*(?:x|kg|dag|g|l|ml|stk\\.?|pkg\\.?)?', ekSuche = t => 'https://www.marktguru.at/search/' + encodeURIComponent(t.replace(new RegExp(`^${MENGE}\\s+`, 'i'), '').replace(new RegExp(`\\s+${MENGE}$`, 'i'), '') || t);
// Ein Rabatt steht hinter dem Namen: "Butter | Hofer | 2+2 gratis | 34 % | until JJJJ-MM-TT". Pflicht ist nur das Geschaeft.
// Das Angebot ist freier Text, deshalb werden Datum und Prozent von hinten gelesen.
function ekLesen(c) {
  const [text, laden, ...r] = c.split(' | '), letzt = m => { const w = r.at(-1)?.match(m)?.[1]; if (w) r.pop(); return w || ''; }; if (!LAEDEN.some(l => l[0] === laden)) return { text: c };
  const bis = letzt(/^until (\d{4}-\d\d-\d\d)$/), prozent = letzt(/^(\d{1,2}) %$/); return { text, rabatt: { laden, angebot: r.join(' '), prozent, bis: bis && !isNaN(tag(bis)) ? bis : '' } };
}
const ekInhalt = ({ ok, text, rabatt: r }) => (ok ? EKOK : '') + [text, ...(r ? [r.laden, r.angebot, r.prozent && r.prozent + ' %', r.bis && 'until ' + r.bis] : [])].filter(Boolean).join(' | ');
async function ekProjekt(neu) {
  if (!ekId) ekId = String((await tdAlle('/projects?limit=200')).find(p => p.name === EKNAME && !p.is_archived && !p.is_deleted)?.id || '');
  if (!ekId && neu) try { ekId = String((await td('/projects', { method: 'POST', body: JSON.stringify({ name: EKNAME }) })).id); } catch (e) { if ([400, 403].includes(e.code)) e.projekt = true; throw e; }
  return ekId;
}
async function ekHolen() {
  const p = await ekProjekt(); if (!p) return [];
  const l = await tdAlle(`/comments?project_id=${encodeURIComponent(p)}&limit=200`);
  return l.filter(x => !x.is_deleted && String(x.content || '').trim()).sort((a, b) => String(a.posted_at || '').localeCompare(String(b.posted_at || ''))).map(x => { const c = String(x.content), ok = c.startsWith(EKOK); return { id: String(x.id), ok, ...ekLesen(ok ? c.slice(EKOK.length) : c) }; });
}
async function ekLaden() {
  if (!tdKey || ekOffen) return;
  try { let l; try { l = await ekHolen(); } catch (e) { if (e.code !== 404) throw e; ekId = ''; l = await ekHolen(); } if (ekOffen || !tdKey) return; ek = l; ekFehler = ''; } catch (e) { ekFehler = ekText(e); }
  zeigeHelfer();
}
// Aenderungen sofort zeigen und der Reihe nach speichern. Klappt es nicht, kommt der alte Stand zurueck.
function ekTun(tun, zurueck) {
  ekOffen++; zeigeHelfer();
  ekKette = ekKette.then(tun).catch(e => { zurueck(); meldung('Not saved. ' + ekText(e)); }).then(() => { ekOffen--; zeigeHelfer(); });
}
const ekSenden = (pfad, daten) => td('/comments' + pfad, { method: 'POST', body: JSON.stringify(daten) });
const ekSichern = (x, zurueck) => { const content = ekInhalt(x); ekTun(() => x.id && ekSenden('/' + encodeURIComponent(x.id), { content }), zurueck); };
function ekHaken(x) { const ok = x.ok = !x.ok; ekSichern(x, () => { x.ok = !ok; }); }
function ekNeu(roh) {
  const t = roh.replace(/\|/g, '/').replace(/\s+/g, ' ').replace(/^[\s✓]+/, '').trim(); if (!t || !ek) return;
  const da = ek.find(x => x.text.toLowerCase() === t.toLowerCase()); if (da) return da.ok ? ekHaken(da) : meldung(`${da.text} is already on the list.`);
  const x = { id: '', text: t, ok: false }; ek.push(x); ekTun(async () => { x.id = String((await ekSenden('', { project_id: await ekProjekt(true), content: t })).id); }, () => { ek = ek.filter(y => y !== x); });
}
function ekWeg(l) { for (const x of l) { const i = ek.indexOf(x); ek.splice(i, 1); ekTun(() => x.id && td('/comments/' + encodeURIComponent(x.id), { method: 'DELETE' }), () => ek.splice(i, 0, x)); } }
// Rabatt zu einem Artikel eintragen, aendern oder entfernen.
let ekAuf = null;
function ekOeffnen(x) {
  const r = x.rabatt || {}, d = $('#detail'); ekAuf = x;
  d.innerHTML = `<form id="ekrabatt" class="di"><div class="dz"><h2 id="dtitel">${esc(x.text)}</h2><button type="button" data-zu aria-label="Close">×</button></div>
    <a class="suchen" href="${esc(ekSuche(x.text))}" target="_blank" rel="noopener noreferrer">${LUPE}Find deals</a>
    <div class="laeden" role="group" aria-label="Store">${LAEDEN.map(([n, , f]) => `<button type="button" data-ekladen="${n}" style="--m:${f}" aria-pressed="${r.laden === n}">${n}</button>`).join('')}</div>
    <div class="rfelder"><div class="reihe"><label for="r-angebot">Deal</label><input id="r-angebot" maxlength="60" autocomplete="off" placeholder="0.99 or 2+2 free" value="${esc(r.angebot)}"></div><div class="reihe"><label for="r-prozent">Discount in %</label><input id="r-prozent" inputmode="numeric" maxlength="5" autocomplete="off" value="${r.prozent || ''}"></div><div class="reihe"><label for="r-bis">Valid until</label><input type="date" id="r-bis" value="${r.bis || ''}"></div></div>
    <p class="fehler" id="dfehler" role="alert"></p><div class="tknoepfe">${x.rabatt ? '<button type="button" class="weg-damit" id="r-weg">Remove deal</button>' : '<button type="button" data-zu>Cancel</button>'}<button class="voll">Save</button></div></form>`;
  if (!d.open) d.showModal();
}
function ekRabatt(weg) {
  const wert = id => $(id).value.replace(/[\s€%−-]/g, '').replace(',', '.'), nein = (t, id) => { $('#dfehler').textContent = t; $(id)?.focus(); }; let neu;
  if (!weg) {
    const laden = $('[data-ekladen][aria-pressed=true]')?.dataset.ekladen, roh = $('#r-angebot').value.replace(/\|/g, '/').replace(/\s+/g, ' ').trim(), bis = $('#r-bis').value; let angebot = roh, prozent = wert('#r-prozent');
    // Nur eine Zahl ist ein Preis, nur Prozent gehoert ins Prozentfeld, alles andere bleibt, wie es ist.
    const geld = roh.match(/^€? ?(\d{1,4})(?:[.,](\d{1,2}))? ?€?$/), proz = roh.match(/^[-−–]? ?(\d{1,2}) ?%$/);
    if (geld) angebot = `${+geld[1]}.${(geld[2] || '').padEnd(2, '0')} €`; else if (proz && !prozent) { angebot = ''; prozent = proz[1]; }
    if (!laden) return nein('Please choose a store.', '[data-ekladen]');
    if (prozent && !(/^\d{1,2}$/.test(prozent) && +prozent)) return nein('Please enter a discount from 1 to 99.', '#r-prozent');
    if ($('#r-bis').validity.badInput) return nein('Please enter the full date.', '#r-bis');
    if (bis && bis < iso(heute())) return nein('This date has already passed.', '#r-bis');
    neu = { laden, angebot, prozent: prozent && String(+prozent), bis };
  }
  $('#detail').close();
  // Die Liste kann inzwischen neu geladen sein, deshalb den Artikel noch einmal suchen.
  const x = ek?.find(y => y === ekAuf || (y.id && y.id === ekAuf.id)); if (!x) return meldung('This item is no longer on the list.');
  const alt = x.rabatt; x.rabatt = neu; ekSichern(x, () => { x.rabatt = alt; });
}
const LUPE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6"/><path d="M15 15l5 5"/></svg>';
const rabattText = r => { const hi = iso(heute()); return [r.angebot && r.angebot.replace(/^(\d+\.\d\d) €$/, '€$1'), r.prozent && `−${r.prozent}%`, r.bis && (r.bis < hi ? `ended ${kurz(tag(r.bis))}` : r.bis === hi ? 'ends today' : `until ${kurz(tag(r.bis))}`).replace(/ /g, '\u00a0')].filter(Boolean).join(', '); };
function zeigeHelfer() {
  const l = ek || [], auf = l.filter(x => !x.ok), ok = l.filter(x => x.ok), { ek: f, ekauf: g } = document.activeElement?.dataset || {};
  const reihe = x => { const i = l.indexOf(x); const r = x.rabatt; return `<li class="${x.ok ? 'erl' : ''}"><button type="button" role="checkbox" aria-checked="${x.ok}" aria-label="${esc(x.text)}" data-ek="${i}"><span class="haken${x.ok ? ' an' : ''}"></span></button><button type="button" class="text" data-ekauf="${i}">${esc(x.text)}${r ? `<small class="${r.bis && r.bis < iso(heute()) ? 'vorbei' : ''}" style="--m:${LAEDEN.find(l => l[0] === r.laden)[2]}"><i>${r.laden}</i>${esc(rabattText(r))}</small>` : ''}</button><a href="${esc(ekSuche(x.text))}" target="_blank" rel="noopener noreferrer" aria-label="Find deals for ${esc(x.text)}" title="Find deals">${LUPE}</a><button type="button" data-ekweg="${i}" aria-label="Remove ${esc(x.text)}" title="Remove">×</button></li>`; };
  $('#ekform').hidden = !tdKey || !ek; $('#ek-zahl').textContent = !l.length ? '' : auf.length ? `${auf.length} open` : 'all done';
  $('#ek-liste').innerHTML = !tdKey ? '<p>The list is saved in your Todoist, so it is the same on every device.</p><a href="#plan" class="verbinden">Connect Todoist</a>' : `${ekFehler ? `<p class="fehler">${esc(ekFehler)}</p>` : ''}${l.length ? `<ul class="ek">${[...auf, ...ok].map(reihe).join('')}</ul>${ok.length ? `<button type="button" class="still" id="ek-raus">Remove ${ok.length} ticked</button>` : ''}` : ek ? '<p>Nothing on the list.</p>' : ekFehler ? '' : '<p>Loading …</p>'}`;
  if (f || g) $(f ? `[data-ek="${f}"]` : `[data-ekauf="${g}"]`)?.focus({ preventScroll: true });
}

// ---------- Game Plan: Zitat, Welt und Wissen ----------
// Nachrichten kommen von der Startseite der englischen Wikipedia und werden nur als reiner Text angezeigt.
const W = 'https://en.wikipedia.org/', dreh = {}; let welt = null, weltZeit = 0, weltFehler = false, offen = false;
const nurText = h => { const d = new DOMParser().parseFromString(String(h || ''), 'text/html'); d.querySelectorAll('style,script,sup').forEach(x => x.remove()); return d.body.textContent.replace(/\s*\((?:pictured|shown|[^)]*pictured)\)/gi, '').replace(/\s+/g, ' ').trim(); };
const nurWiki = u => typeof u === 'string' && u.startsWith(W) ? u : W;
async function weltLaden() {
  zeigeWissen(); if (Date.now() - weltZeit < 36e5) return; weltZeit = Date.now();
  const n = new Date(), hol = async d => { const r = await fetch(`${W}api/rest_v1/feed/featured/${d.getFullYear()}/${zwei(d.getMonth() + 1)}/${zwei(d.getDate())}`, { credentials: 'omit' }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  try { let j = await hol(n); if (!j.news?.length) j = { ...j, news: (await hol(plus(n, -1)).catch(() => ({}))).news };
    welt = { news: (j.news || []).map(x => ({ t: nurText(x.story), u: nurWiki(x.links?.[0]?.content_urls?.desktop?.page) })).filter(x => x.t), tag: (j.onthisday || []).map(x => ({ j: x.year, t: nurText(x.text), u: nurWiki(x.pages?.[0]?.content_urls?.desktop?.page) })).filter(x => x.t) }; weltFehler = false; }
  catch { weltFehler = true; weltZeit = 0; }
  zeigeWissen();
}
function zeigeWissen() {
  const I = window.INHALTE, h = heute(), nr = Math.floor(Date.UTC(h.getFullYear(), h.getMonth(), h.getDate()) / 864e5), nimm = (l, k, mal = 1) => l[(((nr * mal + (dreh[k] || 0)) % l.length) + l.length) % l.length], q = nimm(I.quotes, 'quote'), f = nimm(I.facts, 'fact'), c = nimm(I.capitals, 'cap', 7), i = k => { const l = welt?.[k] || []; return l.length ? l[(((dreh[k] || 0) % l.length) + l.length) % l.length] : null; }, n = i('news'), t = i('tag');
  const pfeile = (k, l) => l > 1 ? `<span class="blaettern"><button type="button" class="pfeil" data-noch="${k}" data-um="-1" aria-label="Previous">‹</button><button type="button" class="pfeil" data-noch="${k}" data-um="1" aria-label="Next">›</button></span>` : '', leer = weltFehler ? '<p>Wikipedia isn’t reachable right now.</p>' : welt ? '<p>Nothing new today.</p>' : '<p>Loading …</p>';
  $('#g-zitat').innerHTML = `<blockquote>${esc(q[0])}</blockquote><p>${esc(q[1])}</p><button type="button" class="pfeil" data-noch="quote" aria-label="Another quote" title="Another quote">›</button>`;
  $('#g-wissen').innerHTML = `<h2>Daily brief</h2><div>
    <section style="--w:#ff6259"><div class="zeile"><h3>In the news</h3>${pfeile('news', welt?.news.length)}</div>${n ? `<p class="satz">${esc(n.t)}</p><a href="${esc(n.u)}" target="_blank" rel="noopener noreferrer">Read more</a>` : leer}</section>
    <section style="--w:#ffd60a"><div class="zeile"><h3>${esc(f[0])}</h3>${pfeile('fact', I.facts.length)}</div><p class="satz">${esc(f[1])}</p></section>
    <section style="--w:#30d158"><div class="zeile"><h3>Capital quiz</h3>${pfeile('cap', I.capitals.length)}</div><p class="satz">What is the capital of ${esc(/^(Philippines|Maldives|United Arab Emirates|Dominican Republic)$/.test(c[0]) ? 'the ' + c[0] : c[0])}?</p>${offen ? `<p class="stark">${esc(c[1])}</p>` : '<button type="button" class="still" id="loesung">Show answer</button>'}</section>
    <section style="--w:#c77dff"><div class="zeile"><h3>On this day${t ? `, ${esc(t.j)}` : ''}</h3>${pfeile('tag', welt?.tag.length)}</div>${t ? `<p class="satz">${esc(t.t)}</p><a href="${esc(t.u)}" target="_blank" rel="noopener noreferrer">Read more</a>` : leer}</section></div>
    <p class="klein">News and history: Wikipedia, CC BY-SA 4.0</p>`;
}

// ---------- Nachtansicht ----------
// Ohne Garmin-Werte fuer diese Nacht fehlen nur Uhrzeiten und Phasen.
function oeffneNacht(id) {
  const l = well.filter(x => x.sleepSecs && x.id <= iso(heute())), i = Math.max(0, id ? l.findIndex(x => x.id === id) : l.length - 1), x = l[i], d = $('#detail'); if (!x) return melde('No night with your watch yet.');
  const vor = l.slice(Math.max(0, i - 30), i), schnitt = k => { const w = vor.filter(y => y[k]).map(y => y[k]); return w.length >= 5 ? mitt(w) : null; }, s = schnitt('sleepSecs'), diff = s && Math.round((x.sleepSecs - s) / 60);
  const bis = Math.min(l.length, Math.max(14, i + 4)), zeig = l.slice(Math.max(0, bis - 14), bis), hoch = Math.max(ein.schlaf * 3600, ...zeig.map(y => y.sleepSecs)) * 1.05;
  const zeile = (n, k, e = '') => `<li>${n}<span>${x[k] ? `<b>${Math.round(x[k])}${e}</b>` : '–'}${schnitt(k) ? ` ⌀ ${Math.round(schnitt(k))}` : ''}</span></li>`;
  d.innerHTML = `<div class="dk nacht"><div class="dz"><p>Night to ${fmt(tag(x.id), { weekday: 'long', day: 'numeric', month: 'long' })}</p><button type="button" data-zu aria-label="Close">×</button></div>
    <div class="nachtkopf"><button type="button" class="pfeil" data-nacht="${i ? l[i - 1].id : ''}" aria-label="Previous night"${i ? '' : ' disabled'}>‹</button><div><h2 id="dtitel">${dauer(x.sleepSecs)}</h2><p>${diff == null ? 'Time asleep' : Math.abs(diff) < 10 ? 'As much as usual' : `${dauer(Math.abs(diff) * 60)} ${diff > 0 ? 'more' : 'less'} than usual`}</p></div><button type="button" class="pfeil" data-nacht="${l[i + 1]?.id || ''}" aria-label="Next night"${l[i + 1] ? '' : ' disabled'}>›</button></div></div>
    <div class="di"><div class="nachtreihe" style="--ziel:${ein.schlaf * 3600 / hoch}">${zeig.map(y => `<button type="button" data-nacht="${y.id}" aria-label="${kurz(tag(y.id))}, ${dauer(y.sleepSecs)}"${y === x ? ' aria-current="true"' : ''}><span><i style="height:${y.sleepSecs / hoch * 100}%"></i></span><small>${tag(y.id).getDate()}</small></button>`).join('')}</div>
    <ul class="schritte">${zeile('Sleep Score', 'sleepScore')}${zeile('HRV', 'hrv', ' ms')}${zeile('Resting HR', 'restingHR')}</ul>
    ${G()[x.id]?.von ? `<div><h3>${G()[x.id].von.slice(11)} to ${G()[x.id].bis.slice(11)}</h3>${phasen(G()[x.id])}</div>` : ''}</div>`;
  if (!d.open) d.showModal();
}

// ---------- Training eintragen ----------
function neuOeffnen() {
  const d = $('#detail'), h = iso(heute()), start = iso(montag(stelle)) > h ? iso(montag(stelle)) : h;
  d.innerHTML = `<form id="neuform" class="di" method="dialog"><div class="dz"><h2 id="dtitel">Add workout</h2><button type="button" data-zu aria-label="Close">×</button></div>
    <label>Sport<select id="n-sport"><option value="Run">Running</option><option value="Ride">Cycling</option><option value="WeightTraining">Strength</option><option value="Soccer">Football</option><option value="Other">Other</option></select></label>
    <label id="n-artfeld">Workout<select id="n-art"></select></label><label id="n-namefeld" hidden>Name<input id="n-name" maxlength="60"></label>
    <div class="zwei"><label>Day<input type="date" id="n-tag" value="${start}" required></label><label>Minutes<input type="number" id="n-min" min="5" max="600" value="40"></label></div>
    <div class="wahl" role="group" aria-label="Status"><button type="button" data-status="plan" aria-pressed="true">Planned</button><button type="button" data-status="ist" aria-pressed="false">Already done</button></div>
    <p class="klein" id="n-text"></p><p class="fehler" id="dfehler" role="alert"></p><button class="voll">Add</button></form>`;
  neuAnpassen(true); if (!d.open) d.showModal();
}
const nStatus = () => $('[data-status="ist"]').getAttribute('aria-pressed') === 'true' ? 'ist' : 'plan';
function neuAnpassen(sport) {
  const t = $('#n-sport').value, v = VORLAGE[t];
  if (sport) { $('#n-art').innerHTML = v.map(x => `<option>${x}</option>`).join(''); $('#n-artfeld').hidden = !v.length; $('#n-namefeld').hidden = !!v.length; $('#n-min').value = t === 'WeightTraining' ? 60 : t === 'Soccer' ? 90 : 40; }
  const iv = $('#n-art').value.match(/(\d+)×(\d+)/), ist = nStatus() === 'ist'; $('#n-min').disabled = !!iv && !ist;
  if (iv && !ist) $('#n-min').value = 15 + iv[1] * (+iv[2] + Math.min(3, +iv[2]));
  $('#n-tag').max = ist ? iso(heute()) : ''; if (ist && $('#n-tag').value > iso(heute())) $('#n-tag').value = iso(heute());
  $('#n-text').textContent = ist ? 'Only needed if you didn’t wear your watch. Recorded workouts show up on their own.' : 'Also goes into your Intervals.icu calendar.';
}
// Schritte im selben Aufbau wie im Trainingsplan, damit die Uhr sie versteht.
function neuText(t, was, m) {
  if (!['Run', 'Ride'].includes(t)) return '';
  const rad = t === 'Ride', iv = was.match(/(\d+)×(\d+)/), ein = 'Warm-up', aus = rad ? 'Cool-down 5m 50-60% HR' : 'Cool-down 5m 55-68% HR';
  if (iv) return `Keep every rep equally strong. The last one should still feel clean.\n\n- ${ein} 10m 55-70% HR\n\n${iv[1]}x\n- Hard ${iv[2]}m ${rad ? '84-92' : '87-93'}% HR\n- ${rad ? 'Easy' : 'Jog'} ${Math.min(3, +iv[2])}m 58-73% HR\n\n- ${aus}`;
  if (/tempo/i.test(was) && m >= 20) return `Brisk but steady. Short sentences only.\n\n- ${ein} 10m 55-70% HR\n- Tempo ${m - 15}m 78-86% HR\n- ${aus}`;
  return `Keep it easy. You can talk in full sentences.\n\n` + (m > 14 ? `- ${ein} 5m 55-70% HR\n- ${rad ? 'Easy' : 'Run'} ${m - 10}m 61-73% HR\n- ${aus}` : `- ${rad ? 'Easy' : 'Run'} ${m}m 61-73% HR`);
}
async function neuSpeichern() {
  const t = $('#n-sport').value, was = VORLAGE[t].length ? $('#n-art').value : $('#n-name').value.trim(), d = $('#n-tag').value, m = Math.round(+$('#n-min').value), ist = nStatus() === 'ist', f = $('#dfehler'), b = $('#neuform .voll');
  if (!was) return f.textContent = 'Give the workout a name.'; if (!/^\d{4}-\d\d-\d\d$/.test(d)) return f.textContent = 'Please choose a day.'; if (!(m >= 5 && m <= 600)) return f.textContent = 'The duration has to be between 5 and 600 minutes.';
  if (ist && d > iso(heute())) return f.textContent = 'That day is in the future.';
  const name = t === 'Run' ? `Run, ${was}` : t === 'Ride' ? `Bike, ${was}` : t === 'Soccer' ? `Football, ${was}` : was; b.disabled = true; f.textContent = '';
  try {
    if (ist) { akt.push(await api('/activities/manual', { method: 'POST', body: JSON.stringify({ type: t, name, start_date_local: `${d}T12:00:00`, moving_time: m * 60 }) })); akt.sort((x, y) => x.start_date_local < y.start_date_local ? 1 : -1); }
    else plan.push(await api('/events', { method: 'POST', body: JSON.stringify({ category: 'WORKOUT', type: t, name, start_date_local: `${d}T00:00:00`, moving_time: m * 60, description: neuText(t, was, m), ...(t === 'Ride' ? { indoor: true } : {}) }) }));
    $('#detail').close(); stelle = tag(d); malen(); zeigeForm(); zeigeLetzte();
  } catch (e) { b.disabled = false; f.textContent = 'Not saved. ' + fehlertext(e); }
}
$('#detail').addEventListener('submit', ev => { ev.preventDefault(); if (ev.target.id === 'todoform') todoSpeichern(); else if (ev.target.id === 'ekrabatt') ekRabatt(); else neuSpeichern(); });
$('#ekform').addEventListener('submit', ev => { ev.preventDefault(); const f = $('#ek-neu'); ekNeu(f.value); f.value = ''; f.focus(); });
$('#g-todoist').addEventListener('submit', ev => { ev.preventDefault(); todoistVerbinden(); });
$('#detail').addEventListener('change', ev => { if (ev.target.id === 'n-sport') neuAnpassen(true); else if (ev.target.id === 'n-art') neuAnpassen(); });

async function aendern(id, neu) {
  const e = plan.find(x => String(x.id) === id); if (!e) return;
  const alt = {}; for (const k in neu) alt[k] = e[k]; if ('start_date_local' in neu && e.geplant) { e.paired_activity_id = e.paarVorher; delete e.geplant; delete e.paarVorher; } Object.assign(e, neu); malen();
  try { Object.assign(e, await api(`/events/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(neu) })); nachholen(); return true; }
  catch (f) { Object.assign(e, alt); malen(); const t = 'Not saved. ' + fehlertext(f); if ($('#detail').open) $('#dfehler').textContent = t; else melde(t); return false; }
}
const melde = t => { $('#hinweis').textContent = t; $('#hinweis').hidden = !t; };
const malen = () => { if (geholt) { nachholen(); zeigeKraft(); } plan.sort((a, b) => a.start_date_local < b.start_date_local ? -1 : 1); zeigeHeute(); zeigePlan(); zeigeLetzte(); };

document.addEventListener('click', async ev => {
  const b = ev.target.closest('button'); if (!b) { if (ev.target === $('#detail')) $('#detail').close(); return; }
  const s = b.dataset;
  if (s.auf) oeffne(plan.find(e => String(e.id) === s.auf));
  else if (s.akt) oeffne(null, akt.find(a => String(a.id) === s.akt));
  else if ('zu' in s) $('#detail').close();
  else if ('fitalter' in s) oeffneFitalter();
  else if (s.haken) { const e = plan.find(x => String(x.id) === s.haken); if (gemacht(e)) return; const an = (e.tags || []).some(t => FERTIG.includes(t)); const ok = await aendern(s.haken, { tags: an ? e.tags.filter(t => !FERTIG.includes(t)) : [...(e.tags || []), 'done'] }); if (ok && $('#detail').open) oeffne(e); }
  else if (s.schieb) { const w = $('#neuertag').value; if (!/^\d{4}-\d\d-\d\d$/.test(w)) { $('#dfehler').textContent = 'Please choose a day.'; return; } if (await aendern(s.schieb, { start_date_local: w + 'T00:00:00' })) { $('#detail').close(); stelle = tag(w); malen(); } }
  else if (s.an) { einSetzen({ aus: an(s.an) ? [...ein.aus, s.an] : ein.aus.filter(x => x !== s.an) }); zeigeEinstellungen(); $(`[data-an="${s.an}"]`).focus(); }
  else if (s.farbe) { const [k, f] = s.farbe.split(':'); einSetzen({ [k]: f }); zeigeEinstellungen(); $(`[data-farbe="${s.farbe}"]`).focus(); }
  else if (s.rauf || s.runter) { const [k, id] = (s.rauf || s.runter).split(':'), l = ein[k].slice(), i = l.indexOf(id), j = i + (s.rauf ? -1 : 1); [l[i], l[j]] = [l[j], l[i]]; einSetzen({ [k]: l }); zeigeEinstellungen(); const b2 = $(`[data-${s.rauf ? 'rauf' : 'runter'}="${k}:${id}"]`); (b2.disabled ? $(`[data-an="${id}"]`) : b2).focus(); }
  else if (b.id === 'e-standard') { einSetzen({ ...STANDARD, name: ein.name }); zeigeEinstellungen(); }
  else if (s.gymtag) oeffneGymTag(s.gymtag);
  else if (s.uebung) { gymUebung = s.uebung; zeigeKraft(); $('#g-uebung').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); $('#uebwahl').focus({ preventScroll: true }); }
  else if (s.zeitraum) { gymZeitraum = +s.zeitraum; zeigeKraft(); $(`[data-zeitraum="${s.zeitraum}"]`).focus({ preventScroll: true }); }
  else if (s.monat) { gymMonat = new Date(gymMonat.getFullYear(), gymMonat.getMonth() + +s.monat, 1); zeigeKraft(); $(`[data-monat="${s.monat}"]`).focus({ preventScroll: true }); const bis = new Date(gymMonat.getFullYear(), gymMonat.getMonth() + 1, 0); if (gymMonat < geladenVon || bis > geladenBis) try { await planLaden(gymMonat, bis); zeigeKraft(); } catch (e) { melde(fehlertext(e)); } }
  else if (b.id === 'gymwahl') $('#gymdatei').click();
  else if (b.id === 'gymbeispiel') { gym = gymBeispiel(); zeigeKraft(); }
  else if (b.id === 'gymweg') { if (!gym.beispiel) { if (!('sicher' in s)) { s.sicher = ''; b.textContent = 'Really remove?'; return; } try { localStorage.removeItem(GYM); } catch { } } gym = null; gymUebung = ''; zeigeKraft(); zeigeHeute(); }
  else if ('phase' in s) { phTag = s.phase || null; zeigeRecovery(); $(`[data-phase="${s.phase}"]`)?.focus({ preventScroll: true }); }
  else if ('nacht' in s) { const zurueck = b.getAttribute('aria-label'); oeffneNacht(s.nacht); if (b.classList.contains('pfeil')) { const n = $(`#detail [aria-label="${zurueck}"]`); if (n && !n.disabled) n.focus(); } }
  else if (s.loesch) { if (!('sicher' in s)) { s.sicher = ''; b.textContent = 'Really delete?'; return; } b.disabled = true; try { await api(`/events/${encodeURIComponent(s.loesch)}`, { method: 'DELETE' }); plan = plan.filter(x => String(x.id) !== s.loesch); $('#detail').close(); malen(); } catch (e) { b.disabled = false; $('#dfehler').textContent = 'Not deleted. ' + fehlertext(e); } }
  else if (s.status) { document.querySelectorAll('[data-status]').forEach(x => x.setAttribute('aria-pressed', x === b)); neuAnpassen(); }
  else if (b.id === 'plus' || b.id === 'plus2') neuOeffnen();
  else if (b.id === 'vor') springe(1); else if (b.id === 'zurueck') springe(-1); else if (b.id === 'jetzt') springe(0);
  else if (b.id === 'neu') starten(); else if (b.id === 'bildneu') $('#bildwahl').click();
  else if (b.id === 'bildweg') { try { localStorage.removeItem(BILD); } catch { } bildZeigen(); }
  else if (s.ek) ekHaken(ek[+s.ek]);
  else if (s.ekweg) ekWeg([ek[+s.ekweg]]);
  else if (s.ekauf) ekOeffnen(ek[+s.ekauf]);
  else if (s.ekladen) document.querySelectorAll('[data-ekladen]').forEach(x => x.setAttribute('aria-pressed', x === b && b.getAttribute('aria-pressed') !== 'true'));
  else if (b.id === 'r-weg') ekRabatt(true);
  else if (b.id === 'ek-raus') ekWeg(ek.filter(x => x.ok));
  else if (s.todo) todoFertig(s.todo, s.tdtag);
  else if (s.tedit) todoAnsehen(s.tedit);
  else if (s.tbearb) todoOeffnen(s.tbearb);
  else if (s.tdneu) todoOeffnen(null, s.tdneu);
  else if (s.tmarke) { if (s.tmarke === 'deadline') te.frist = !te.frist; else te.marken.has(s.tmarke) ? te.marken.delete(s.tmarke) : te.marken.add(s.tmarke); todoMalen(); $(`[data-tmarke="${s.tmarke}"]`).focus(); }
  else if (s.tmonat) { te.monat = new Date(te.monat.getFullYear(), te.monat.getMonth() + +s.tmonat, 1); todoMalen(); $(`[data-tmonat="${s.tmonat}"]`).focus(); }
  else if (s.ttag) { te.tag = s.ttag; todoMalen(); $(`[data-ttag="${s.ttag}"]`).focus(); }
  else if (b.id === 't-weg') todoLoeschen(b);
  else if (s.tag) { planTag = s.tag === iso(heute()) ? null : tag(s.tag); location.hash = '#plan'; }
  else if (s.ptag) { planTag = s.ptag === iso(heute()) ? null : tag(s.ptag); zeigePlan(); $(`[data-ptag="${s.ptag}"]`).focus({ preventScroll: true }); }
  else if (s.pwoche) { const d = plus(planTag || heute(), +s.pwoche); planTag = iso(d) === iso(heute()) ? null : d; zeigePlan(); $(`[data-pwoche="${s.pwoche}"]`).focus({ preventScroll: true }); if (plus(d, -7) < geladenVon || plus(d, 7) > geladenBis) try { await planLaden(plus(d, -14), plus(d, 14)); zeigePlan(); } catch (e) { melde(fehlertext(e)); } }
  else if (s.smonat) monatSpringen(+s.smonat);
  else if (b.id === 'todoist-ab') { try { localStorage.removeItem(TDKEY); } catch { } localStorage.removeItem(TDFERTIG); tdKey = null; todos = null; abgehakt = []; ek = null; ekId = ekFehler = ''; zeigePlan(); zeigeHeute(); zeigeEinstellungen(); }
  else if (s.noch) { dreh[s.noch] = (dreh[s.noch] || 0) + (s.um ? +s.um : 1); if (s.noch === 'cap') offen = false; zeigeWissen(); $(`[data-noch="${s.noch}"]${s.um ? `[data-um="${s.um}"]` : ''}`)?.focus(); }
  else if (b.id === 'loesung') { offen = true; zeigeWissen(); $('[data-noch="cap"]').focus(); }
  else if (b.id === 'garminbeispiel') { window.GARMIN = garminBeispiel(); zeigeRecovery(); }
  else if (b.id === 'garminweg') { window.GARMIN = undefined; garminSetzen(); zeigeRecovery(); }
  else if (b.id === 'ab') { if (!('sicher' in s)) { s.sicher = ''; b.textContent = 'Sign out and clear all?'; return; } try { Object.keys(localStorage).filter(k => k.startsWith('training.')).forEach(k => localStorage.removeItem(k)); } catch { } location.reload(); }
});
$('#keyform').addEventListener('submit', async ev => {
  ev.preventDefault(); const b = ev.target.querySelector('button'), f = $('#key'); key = f.value.replace(/\s/g, ''); $('#keyfehler').textContent = '';
  if (!/^[\x21-\x7e]{8,}$/.test(key)) { $('#keyfehler').textContent = 'This doesn’t look like an API key.'; return; }
  b.disabled = true; try { await api(''); try { localStorage.setItem(SPEICHER, key); } catch { } f.value = ''; await starten(); } catch (e) { $('#keyfehler').textContent = fehlertext(e); key = null; } b.disabled = false;
});

async function starten() {
  const erstes = !geholt;
  $('#anmelden').hidden = !!key; $('#app').hidden = !key; if (!key) return;
  const b = $('#neu'); b.disabled = true; b.classList.add('dreht'); if (!geholt) $('#spruch').textContent = 'Loading …';
  try { await laden(); melde(''); malen(); zeigeForm(); if (document.body.dataset.seite === 'einstellungen') zeigeEinstellungen(); zeigeLetzte(); zeigeZonen(); zeigeKraft(); zeigeRecovery(); if (erstes) auftritt(); artenErkennen(); garminLaden(); kalenderLaden(); todosLaden(); if (document.body.dataset.seite === 'plan') weltLaden(); if (document.body.dataset.seite === 'helfer') { zeigeHelfer(); ekLaden(); } $('#fuss').textContent = `Intervals.icu, updated ${fmt(geholt, { hour: '2-digit', minute: '2-digit' })}`; }
  catch (e) { if (e.code === 401 || e.code === 403) { key = null; $('#app').hidden = true; $('#anmelden').hidden = false; $('#keyfehler').textContent = fehlertext(e); }
    if (!e.code && !(e instanceof TypeError)) console.error(e); melde(fehlertext(e)); if (!geholt) $('#spruch').textContent = 'No data'; }
  b.disabled = false; b.classList.remove('dreht');
}
// Neue Aufzeichnungen und den neuen Tag von selbst holen: beim Zurueckkommen und alle 3 Minuten, nie waehrend etwas offen ist.
const frisch = () => { if (document.hidden || !key || !geholt || $('#detail').open || document.body.dataset.seite === 'einstellungen' || (Date.now() - geholt < 18e4 && iso(geholt) === iso(new Date()))) return; if (iso(geholt) !== iso(new Date())) stelle = heute(); starten(); };
document.addEventListener('visibilitychange', frisch); setInterval(frisch, 6e4);
if (API.startsWith('/')) { const v = document.createElement('div'); v.id = 'vorschau'; v.textContent = `Preview, test day ${kurz(heute())}`; document.body.append(v); }
seite(); starten();
}
