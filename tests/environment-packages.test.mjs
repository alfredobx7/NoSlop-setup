import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWithFiles, openEnvironment } from './environment-dashboard.mjs';

const installed = (version) => JSON.stringify({ version });
const DIST = '.venv/Lib/site-packages';
const NODE_PROJECT = {
  '.gitignore': 'node_modules/\n.venv/\n',
  'package.json': {
    packageManager: 'pnpm@10.11.0',
    dependencies: { here: '^1.0.0', gone: '^2.0.0', exact: '3.0.0', '../outside': '1.0.0', '@scope/right': '4.0.0' },
    devDependencies: { broken: '1.0.0' },
    peerDependencies: { friend: '*' },
    optionalDependencies: { maybe: '1.0.0' },
  },
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
};

test('the wanted and the installed version of a package are two different facts', async (t) => {
  const project = createWithFiles(t, NODE_PROJECT);
  project.write('node_modules/here/package.json', installed('1.4.2'));
  project.write('node_modules/exact/package.json', installed('3.0.1'));
  project.write('node_modules/@scope/right/package.json', installed('4.0.0'));
  project.write('node_modules/broken/package.json', '{ "version": ');
  const { find } = await openEnvironment(t, project);
  const state = (name) => find('package.json', name).state;
  assert.equal(find('package.json', 'here').version, '1.4.2');
  assert.match(find('package.json', 'here').summary, /dependency, wants \^1\.0\.0/);
  assert.equal(state('here'), 'passed');
  assert.equal(state('@scope/right'), 'passed');
  assert.equal(state('gone'), 'failed');
  assert.equal(find('package.json', 'gone').version, '');
  assert.match(find('package.json', 'gone').summary, /Not installed/);
  assert.equal(state('exact'), 'failed');
  assert.match(find('package.json', 'exact').summary, /3\.0\.1 is installed, but 3\.0\.0 is wanted/);
  assert.equal(state('friend'), 'skipped');
  assert.equal(state('maybe'), 'skipped');
  assert.equal(state('broken'), 'warned');
  assert.match(find('package.json', 'broken').summary, /could not be read/);
  assert.equal(state('../outside'), 'warned');
  assert.match(find('Package manager and lock files', 'pnpm').summary, /pnpm@10\.11\.0/);
  assert.match(find('Package manager and lock files', 'pnpm-lock.yaml').summary, /pnpm/);
});

test('a package is found where Node finds it, from the folder of its own package.json', async (t) => {
  const project = createWithFiles(t, {
    'package.json': { dependencies: { shared: '^1.0.0' } },
    'apps/web/package.json': { dependencies: { shared: '^2.0.0', above: '^5.0.0' } },
  });
  project.write('.git/info/exclude', 'node_modules/\n');
  project.write('node_modules/shared/package.json', installed('1.0.1'));
  project.write('node_modules/above/package.json', installed('5.5.5'));
  project.write('apps/web/node_modules/shared/package.json', installed('2.0.2'));
  const { find } = await openEnvironment(t, project);
  assert.equal(find('package.json', 'shared').version, '1.0.1');
  assert.equal(find('apps/web/package.json', 'shared').version, '2.0.2');
  assert.equal(find('apps/web/package.json', 'above').version, '5.5.5');
});

test('a package.json that is broken is a problem, and not an empty list', async (t) => {
  const { find } = await openEnvironment(t, createWithFiles(t, { 'package.json': '{ "dependencies": ' }));
  assert.equal(find('package.json', 'package.json').state, 'failed');
  assert.match(find('package.json', 'package.json').summary, /not valid JSON/);
  assert.equal(find('Programs', 'Node.js').version, process.versions.node);
  assert.match(find('Programs', 'Node.js').body, /Wanted: not known, the file could not be read, from package\.json/);
});

const PYPROJECT = `[project]
name = "shop"
dependencies = [
  "uvicorn[standard]>=0.30", # the server
  "Django==5.0",
  'Ruamel.Yaml>=0.18 ; python_version < "3.13"',
  "missing_one>=1",
]
[project.optional-dependencies]
extra = ["pandas>=2"]
[dependency-groups]
dev = ["pytest==8.1.0", { include-group = "extra" }]
`;

test('Python packages are read with brackets, groups and other spellings of the same name', async (t) => {
  const project = createWithFiles(t, { '.gitignore': '.venv/\n', 'pyproject.toml': PYPROJECT, 'app.py': 'x = 1\n' });
  for (const name of ['uvicorn-0.32.1', 'django-5.0.0', 'ruamel_yaml-0.18.6', 'pytest-8.2.0']) {
    project.write(`${DIST}/${name}.dist-info/METADATA`, 'Name: x\n');
  }
  const { find } = await openEnvironment(t, project);
  const uvicorn = find('pyproject.toml', 'uvicorn');
  assert.equal(uvicorn.version, '0.32.1');
  assert.match(uvicorn.summary, /wants \[standard\]>=0\.30/);
  assert.equal(find('pyproject.toml', 'Django').state, 'passed');
  assert.equal(find('pyproject.toml', 'Ruamel.Yaml').version, '0.18.6');
  assert.equal(find('pyproject.toml', 'missing_one').state, 'failed');
  assert.equal(find('pyproject.toml', 'pandas').state, 'skipped');
  assert.equal(find('pyproject.toml', 'pytest').state, 'failed');
  assert.match(find('pyproject.toml', 'pytest').summary, /8\.2\.0 is installed, but ==8\.1\.0/);
});

test('without a virtual environment the installed version is not known, and not missing', async (t) => {
  const project = createWithFiles(t, {
    'requirements.txt':
      '# tools\n--index-url https://example.com\nrequests==2.31.0 \\\n  --hash=sha256:aa\n-r other.txt\n-e ./local\n',
    'poetry/pyproject.toml': '[tool.poetry.dependencies]\npython = "^3.12"\nflask = "^3.0"\n',
  });
  const { find, inGroup } = await openEnvironment(t, project);
  const requests = find('requirements.txt', 'requests');
  assert.equal(requests.state, 'warned');
  assert.equal(requests.version, '');
  assert.match(requests.summary, /wants ==2\.31\.0\. There is no \.venv or venv/);
  assert.deepEqual(
    inGroup('requirements.txt').map(({ name, state }) => [name, state]),
    [
      ['requests', 'warned'],
      ['-r other.txt', 'warned'],
      ['-e ./local', 'warned'],
    ],
  );
  assert.deepEqual(
    inGroup('poetry/pyproject.toml').map(({ name }) => name),
    ['flask'],
  );
});

test('a list of packages in another language is named, and the page says it cannot read it', async (t) => {
  const { find } = await openEnvironment(t, createWithFiles(t, { 'go.mod': 'module shop\n', 'api/Cargo.toml': '' }));
  assert.equal(find('Other languages', 'go.mod').state, 'warned');
  assert.match(find('Other languages', 'api/Cargo.toml').summary, /does not read this kind of file yet/);
});
