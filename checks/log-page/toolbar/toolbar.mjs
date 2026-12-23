import { readFileSync } from 'node:fs';
import { html } from '../shared/html.mjs';

export const SCRIPT = readFileSync(new URL('./toolbar.js', import.meta.url), 'utf8');

export const jump = (id, name, count) =>
  html`<a href="#${id}">${name}${count === undefined ? '' : html` <span class="count">${count}</span>`}</a>`;

export const toolbar = (jumps, { filter, search }) =>
  html`<div class="top"><div class="jumps">${jumps}</div><div class="tools"><label><input id="only-stops" type="checkbox"> ${filter}</label><button id="open-all" type="button">Open all</button><input id="search" type="search" aria-label="Search" placeholder="${search}"></div></div>`;
