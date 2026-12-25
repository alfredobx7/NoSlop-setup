const PLACE = 'place-before-reload';
const [attentionOnly, searchBox] = document.querySelectorAll('input');
const headingOf = (element) =>
  element.classList.contains('group') ? element : headingOf(element.previousElementSibling);
const keyOf = (row) =>
  [
    row.closest('section').id,
    headingOf(row).querySelector('b').textContent,
    row.getAttribute('data-key') ?? row.querySelector('.name').textContent,
  ].join('\n');
const openByKey = () =>
  [...document.querySelectorAll('details.row')].map((row) => [keyOf(row), row.hasAttribute('open')]);
const before = JSON.parse(sessionStorage.getItem(PLACE) ?? 'null');
let wasHidden = document.hidden;

if (before) {
  sessionStorage.removeItem(PLACE);
  const wasOpen = new Map(before.rows);
  for (const row of document.querySelectorAll('details.row')) {
    const key = keyOf(row);
    if (wasOpen.has(key)) {
      row.toggleAttribute('open', wasOpen.get(key));
    }
  }
  searchBox.value = before.search;
  attentionOnly.checked = before.attentionOnly;
  searchBox.dispatchEvent(new Event('input'));
  scrollTo(0, before.top);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    wasHidden = true;
  } else if (wasHidden) {
    const place = { top: scrollY, rows: openByKey(), search: searchBox.value, attentionOnly: attentionOnly.checked };
    sessionStorage.setItem(PLACE, JSON.stringify(place));
    location.reload();
  }
});
