import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareForNode,
  compareForPoetry,
  compareForPython,
  FITS,
  NOT_COMPARED,
  OTHER,
} from '../skills/noslop-setup/templates/shared/checks/environment/packages/versions.mjs';
import { createWithFiles, openEnvironment } from './environment-dashboard.mjs';

const installed = (version) => JSON.stringify({ version });
const DIST = '.venv/Lib/site-packages';

const check = (compare, cases) => {
  for (const [wanted, version, answer] of cases) {
    assert.equal(compare(wanted, version), answer, `${wanted} with ${version}`);
  }
};

test('ranges of npm are compared as npm does, and the rest is not guessed', () => {
  check(compareForNode, [
    ['^2.0.0', '1.0.0', OTHER],
    ['^0.2.3', '0.3.0', OTHER],
    ['^0.0', '0.0.9', FITS],
    ['~1.2.0', '1.9.0', OTHER],
    ['~1', '1.9.0', FITS],
    ['>1.2', '1.2.9', OTHER],
    ['<=1.2', '1.2.9', FITS],
    ['>=18 <21', '22.14.0', OTHER],
    ['^18.0.0 || >= 20', '22.14.0', FITS],
    ['1.0.0 - 1.2.3', '1.2.4', OTHER],
    ['1.x', '1.10.0', FITS],
    ['*', '9.9.9', FITS],
    ['npm:@other/name@3.0.0', '3.0.1', OTHER],
    ['3.0.0', '3.0.0+build', FITS],
    ['3.0.0-beta.1', '3.0.0', OTHER],
    ['^3.0.0', '3.1.0-rc.1', NOT_COMPARED],
    ['workspace:*', '1.0.0', FITS],
    ['catalog:', '1.0.0', NOT_COMPARED],
    ['latest', '1.0.0', NOT_COMPARED],
    ['github:some/thing', '1.0.0', NOT_COMPARED],
  ]);
});

test('ranges of Python and Poetry are compared by their own rules', () => {
  check(compareForPython, [
    ['>=5,<6', '4.2', OTHER],
    ['[extra]>=5, <6', '5.1.2', FITS],
    ['==5.0', '5.0.0', FITS],
    ['==1.2.*', '1.3', OTHER],
    ['~=1.4.2', '1.5.0', OTHER],
    ['~=1.4', '1.5.0', FITS],
    ['!=1.5', '1.5.0', OTHER],
    ['==2.1.0', '2.1.0+cu118', FITS],
    ['==1.0rc1', '1.0', NOT_COMPARED],
    ['@ https://example.com/a.zip', '1.0', NOT_COMPARED],
    ['', '1.0', FITS],
  ]);
  check(compareForPoetry, [
    ['^3.0', '1.0', OTHER],
    ['~3.1', '3.1.9', FITS],
    ['3.0', '3.1', OTHER],
    ['*', '3.1', FITS],
    ['^1.0 || ^3.0', '3.1', FITS],
  ]);
});

test('an installed version outside the wanted range is a problem, also for the tool itself', async (t) => {
  const project = createWithFiles(t, {
    '.gitignore': 'node_modules/\n.venv/\n',
    'start.js': 'export const start = 1;\n',
    'package.json': { dependencies: { old: '^2.0.0', shared: 'catalog:' }, devDependencies: { eslint: '^9.0.0' } },
    'requirements.txt': 'Django>=5,<6\nnumpy<2 ; python_version < "3.9"\ngone ; sys_platform == "x"\n./bar-1.0.whl\n',
  });
  project.write('node_modules/old/package.json', installed('1.0.0'));
  project.write('node_modules/shared/package.json', installed('1.0.0'));
  project.write('node_modules/eslint/package.json', installed('8.0.0'));
  project.write(`${DIST}/django-4.2.dist-info/METADATA`, 'Name: x\n');
  project.write(`${DIST}/numpy-2.1.0.dist-info/METADATA`, 'Name: x\n');
  const { find } = await openEnvironment(t, project);
  assert.equal(find('package.json', 'old').state, 'failed');
  assert.match(find('package.json', 'old').summary, /Version 1\.0\.0 is installed, but \^2\.0\.0 is wanted/);
  assert.equal(find('package.json', 'shared').state, 'warned');
  assert.equal(find('Lint, JavaScript and TypeScript', 'ESLint').state, 'failed');
  assert.equal(find('requirements.txt', 'Django').state, 'failed');
  assert.equal(find('requirements.txt', 'numpy').state, 'warned');
  assert.equal(find('requirements.txt', 'gone').state, 'warned');
  assert.equal(find('requirements.txt', './bar-1.0.whl').state, 'warned');
});

test('a program of another version than the project asks for is not shown as right', async (t) => {
  const { find } = await openEnvironment(t, createWithFiles(t, { 'package.json': { engines: { node: '>=99' } } }));
  assert.equal(find('Programs', 'Node.js').state, 'warned');
  assert.match(find('Programs', 'Node.js').summary, /another version than the project asks for/);
});

test('groups that include each other are followed, and a group that is missing is named', async (t) => {
  const project = createWithFiles(t, {
    '.gitignore': '.venv/\n',
    'pyproject.toml':
      '[dependency-groups]\ndev = [{ include-group = "test" }, { include-group = "typo" }]\ntest = ["pytest>=8"]\ndocs = ["sphinx"]\n',
  });
  project.write(`${DIST}/other-1.0.dist-info/METADATA`, 'Name: x\n');
  const { find } = await openEnvironment(t, project);
  assert.equal(find('pyproject.toml', 'pytest').state, 'failed');
  assert.equal(find('pyproject.toml', 'sphinx').state, 'skipped');
  assert.match(find('pyproject.toml', 'typo').summary, /it does not exist/);
});

test('a lock file in a folder says which package manager is used', async (t) => {
  const project = createWithFiles(t, { 'web/package.json': {}, 'web/pnpm-lock.yaml': '', 'api/pdm.lock': '' });
  const { find } = await openEnvironment(t, project);
  assert.match(find('Package manager and lock files', 'pnpm').summary, /Known from the lock file/);
  assert.match(find('Package manager and lock files', 'api/pdm.lock').summary, /for PDM/);
});
