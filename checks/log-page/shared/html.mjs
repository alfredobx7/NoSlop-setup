const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export class Html {
  constructor(text) {
    this.text = text;
  }
}

const escapeText = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ENTITIES[character]);
const render = (value) =>
  Array.isArray(value) ? value.map(render).join('') : value instanceof Html ? value.text : escapeText(value);

export const html = (parts, ...values) =>
  new Html(parts.reduce((text, part, index) => `${text}${render(values[index - 1])}${part}`));
export const timeOf = (date) => new Date(date).toLocaleString('sv-SE').slice(0, 16);
export const kindOf = (mode) => (mode === 'full' ? 'Push check' : 'Commit check');
export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function alsoRead({ mode, isStaged }) {
  if (mode === 'full') {
    return '';
  }
  return isStaged ? ' and what was staged on top of it' : ' and uncommitted files';
}
