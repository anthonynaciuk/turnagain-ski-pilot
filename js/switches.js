// The owner's switches for everyone, from switches.txt. Anything unclear counts as off.
const NAMES = { zones: 'DIY zones', forward: 'Forward predictions', backward: 'Backward predictions' };
export const parse = (text) => Object.fromEntries(Object.entries(NAMES).map(([k, name]) => [k, new RegExp(`^\\s*${name}\\s*[:=]\\s*on\\s*$`, 'im').test(text)]));
const read = async () => {
  if (typeof document === 'undefined') return parse(Object.values(NAMES).map((n) => `${n}: on`).join('\n')); // tests and tools
  try {
    const r = await fetch(new URL('../switches.txt', import.meta.url), { cache: 'no-cache', signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`switches.txt answered ${r.status}`);
    return parse(await r.text());
  } catch (e) { console.warn('Switches:', e); return parse(''); }
};
export const SWITCH = await read();
