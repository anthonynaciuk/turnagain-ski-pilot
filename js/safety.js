// Three topics to acknowledge before planning. The wording follows the approved mockup.
import { $, el, link } from './dom.js';
const KEY = 'safety-ack-v1';
const TOPICS = [
  { short: 'Survival', title: 'This app doesn’t teach wilderness survival.',
    points: ['Carry what you need to spend a night out if you get hurt or lost.', 'Tell someone your route and when to call for help.', 'Bring a way to call for help where phones don’t work.', 'Know how to navigate if your phone dies in the cold.'],
    ack: 'I understand this app doesn’t teach wilderness survival. I’ll use it to plan trips.' },
  { short: 'Avalanche', title: 'This app doesn’t teach avalanche safety.',
    points: ['Take an avalanche course before you ski or ride avalanche terrain.', 'Carry a beacon, shovel and probe, and practice rescue with your partners.', 'Read the full forecast. The app marks only what the forecast names.', 'No shading is never a green light.'],
    more: ['https://avalanche.org/avalanche-education/', 'Find avalanche training'],
    ack: 'I understand this app doesn’t teach avalanche safety. It shows terrain and the forecast so I can judge my own exposure.' },
  { short: 'Glacier', title: 'This app doesn’t teach glacier travel.',
    points: ['Crevasses hide under snow, often where a glacier steepens or near its toe.', 'Rope up on glaciers and know crevasse rescue before you go.', 'Take a glacier travel course with the partners you travel with.'],
    ack: 'I understand this app doesn’t teach glacier travel. A glacier flag is a reminder, not a map of crevasses.' }
];
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } };
let done = read(), tab = 0;
const all = () => TOPICS.every((_, i) => done[i]);

function draw() {
  $('safety').setAttribute('closedby', all() ? 'closerequest' : 'none'); // newer browsers then ignore Esc and Back altogether; the rest is below
  const t = TOPICS[tab];
  $('safety').replaceChildren(
    el('div.row', el('span.mute', 'BEFORE YOU PLAN'), el('span.mute', `${TOPICS.filter((_, i) => done[i]).length} of 3 acknowledged`)),
    el('div.tabs', { role: 'tablist' }, TOPICS.map((x, i) => {
      const b = el('button', { type: 'button', role: 'tab', onclick: () => { tab = i; draw(); } }, `${done[i] ? '✓' : i + 1} ${x.short}`);
      b.setAttribute('aria-selected', i === tab);
      return b;
    })),
    el('h2', t.title), el('ul', t.points.map((p) => el('li', p))), t.more && link(...t.more) || '',
    el('div.end', el('p.mute', t.ack),
      el('button.main', { type: 'button', onclick: () => {
        if (all()) return $('safety').close();
        done[tab] = true;
        try { localStorage.setItem(KEY, JSON.stringify(done)); } catch { /* asked again next time */ }
        const next = TOPICS.findIndex((_, i) => !done[i]);
        if (next < 0) return $('safety').close();
        tab = next; draw();
      } }, all() ? 'Back to the map' : done[tab] ? 'Next' : 'I understand')));
}
export function openSafety() { tab = Math.max(0, TOPICS.findIndex((_, i) => !done[i])); draw(); $('safety').showModal(); }
// Esc or the Android back button closes it only once all three are acknowledged.
$('safety').addEventListener('cancel', (e) => { if (!all()) e.preventDefault(); });
$('safety').addEventListener('close', () => { if (!all()) $('safety').showModal(); });
$('b-safety').onclick = openSafety;
if (!all()) openSafety();
