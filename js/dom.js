export const $ = (id) => document.getElementById(id);
/** el('p.mute', 'text', child, ...) or el('a', {href}, ...). Text is always set as text, never as HTML. */
export function el(tag, ...kids) {
  const [name, ...cls] = tag.split('.'), e = document.createElement(name);
  if (cls.length) e.className = cls.join(' ');
  for (const k of kids.flat()) {
    if (k === null || k === undefined || k === false) continue;
    if (typeof k === 'object' && !(k instanceof Node)) Object.assign(e, k);
    else e.append(k);
  }
  return e;
}
export const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
export function openSheet(title, ...body) {
  $('s-title').textContent = title;
  $('s-body').replaceChildren(...body.flat().filter(Boolean));
  if (!$('sheet').open) $('sheet').showModal();
  $('sheet').scrollTop = 0;
}
