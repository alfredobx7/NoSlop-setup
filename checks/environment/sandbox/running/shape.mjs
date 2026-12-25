export function textOf(value) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

export function entriesOf(list) {
  if (!Array.isArray(list) || list.some((entry) => !entry || typeof entry !== 'object')) {
    throw new TypeError('It is not a list of sandboxes');
  }
  return list;
}
