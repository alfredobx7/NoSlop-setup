import assert from 'node:assert/strict';
import test from 'node:test';
import { problemsIn } from '../skills/noslop-setup/templates/shared/checks/pull-request/description.mjs';
import { otherLanguageIn } from '../skills/noslop-setup/templates/shared/checks/pull-request/language.mjs';

const ENGLISH = { pullRequestLanguage: 'English', hooks: ['ai-names'] };
const BODY =
  "## What's new\n\n- The start page shows the name of the user.\n\n## Why\n\nPeople did not see that they were signed in.\n";

test('lets only English through', () => {
  for (const text of [
    'Startsidan visar nu namnet på användaren och det är en ny knapp för att logga ut',
    'Die Startseite zeigt den Namen und der Knopf ist neu',
    'La page montre le nom et une nouvelle option pour les clients',
    'Добавить новую кнопку на страницу',
  ]) {
    assert.notEqual(otherLanguageIn(text), null, text);
  }
  for (const text of [
    'Show the name of the user on the start page',
    'Fix login',
    'Validate EIN, add MIT licence',
    'Fix op codes, met office feed',
    'Limit requests per user per minute',
    'Look at errors at startup',
    'Run lint on push, on merge',
    'No error, no crash',
    'Log what we send before we send it',
    'Do not count tests as code, as before',
    'Support file types, e.g. PNG, e.g. JPEG',
    'Add Swedish words such as `och det är inte` to the list for the search page',
    'Update Müller and Åsa in the list of names',
    '',
  ]) {
    assert.equal(otherLanguageIn(text), null, text);
  }
});

test('stops a description in another language, unless the user allows it', () => {
  const swedish = {
    title: 'Ny startsida',
    body: "## What's new\n\nSidan visar namnet och det är nytt.\n\n## Why\n\nDet var svårt att se.\n",
  };
  assert.match(problemsIn(swedish, ENGLISH).join('\n'), /Swedish/);
  assert.deepEqual(problemsIn(swedish, { ...ENGLISH, pullRequestLanguage: 'any' }), []);
  assert.deepEqual(problemsIn({ title: 'Show the name', body: BODY }, ENGLISH), []);
});
