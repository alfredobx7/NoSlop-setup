import { findTools } from '../templates/shared/checks/environment/tools/find-tools.mjs';

const MOST_PLACES = 3;
const shorten = (places) =>
  `${places.slice(0, MOST_PLACES).join(', ')}${places.length > MOST_PLACES ? ` and ${places.length - MOST_PLACES} more` : ''}`;

export function describeEnvironment(files, read) {
  const areas = findTools(files, read);
  const line = ({ name, found }) =>
    `  ${name}: ${found.map((tool) => `${tool.name} (${shorten(tool.places)})`).join(', ')}`;
  const here = areas.filter(({ found }) => found.length > 0);
  const missing = areas.filter(({ found }) => found.length === 0);
  return [
    'What the project already has. Show this to the user first:',
    ...(here.length > 0 ? here.map(line) : ['  nothing was found']),
    '',
    'Not found. Look for it yourself before you call it missing. We recommend:',
    ...(missing.length > 0
      ? missing.map(({ name, recommended }) => `  ${name}: ${recommended}`)
      : ['  nothing, every area is covered']),
  ];
}
