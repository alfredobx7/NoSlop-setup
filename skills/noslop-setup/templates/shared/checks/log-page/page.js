const root = document.documentElement;
const rows = [...document.querySelectorAll('main .row')];
const openable = rows.filter((row) => row.matches('details'));
const search = document.querySelector('#search');
const onlyStops = document.querySelector('#only-stops');
const openAll = document.querySelector('#open-all');
const nothing = document.querySelector('#nothing');

function filter() {
  const words = search.value.trim().toLowerCase();
  for (const row of rows) {
    row.hidden =
      !row.textContent.toLowerCase().includes(words) || (onlyStops.checked && row.dataset.state !== 'failed');
  }
  nothing.hidden = rows.some((row) => !row.hidden);
}

search.addEventListener('input', filter);
onlyStops.addEventListener('change', filter);
openAll.addEventListener('click', () => {
  const open = openable.some((row) => !row.open);
  openable.forEach((row) => {
    row.open = open;
  });
  openAll.textContent = open ? 'Close all' : 'Open all';
});
root.dataset.scripts = 'on';
