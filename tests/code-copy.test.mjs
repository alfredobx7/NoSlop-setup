import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { withCopyOf } from '../skills/noslop-setup/templates/shared/checks/code-copy.mjs';
import { copyFiles } from '../skills/noslop-setup/templates/shared/checks/files.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { separateCopy } from '../skills/noslop-setup/templates/shared/checks/separate-copy.mjs';
import { runTool } from '../skills/noslop-setup/templates/shared/checks/tools.mjs';
import { createProject } from './temporary-project.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STORED = 'node_modules/.pnpm/demo@1.0.0/node_modules/demo';
const INSTALLED = [`${STORED}/index.js`, 'node_modules/plain/index.js', '.venv/marker.txt', 'data/seen.txt'];
const READ_ONLY = 0o444;
const THROUGH_LINKS = ['node_modules/demo/index.js', 'data/linked/index.js'];

function linkFolder(project, target, path) {
  mkdirSync(dirname(join(project.folder, path)), { recursive: true });
  symlinkSync(target, join(project.folder, path), 'junction');
}

function createInstalledProject(t) {
  const project = createProject(t, {
    '.gitignore': 'node_modules\n.venv\ndata\n',
    'package.json': '{}',
    'packages/shared/package.json': '{}',
    'packages/shared/index.js': 'original',
    ...Object.fromEntries(INSTALLED.map((file) => [file, 'original'])),
  });
  linkFolder(project, join(project.folder, STORED), 'node_modules/demo');
  linkFolder(project, join(project.folder, 'packages/shared'), 'node_modules/shared');
  linkFolder(project, join(project.folder, STORED), 'data/linked');
  project.commit('Start');
  return project;
}

const copyOf = (project, work) => withCopyOf(new Repository(project.folder), 'HEAD', ['data'], work);

test('a change in the copy never reaches the installed packages of the project', async (t) => {
  const project = createInstalledProject(t);
  await copyOf(project, (copy) => {
    for (const file of [...INSTALLED, ...THROUGH_LINKS]) {
      assert.equal(readFileSync(join(copy, file), 'utf8'), 'original', file);
    }
    for (const file of [...INSTALLED, ...THROUGH_LINKS]) {
      writeFileSync(join(copy, file), 'changed in the copy');
    }
  });
  for (const file of INSTALLED) {
    assert.equal(project.read(file), 'original', file);
  }
});

test('a package that is deleted in the copy stays in the project', async (t) => {
  const project = createInstalledProject(t);
  await copyOf(project, (copy) => {
    for (const file of [...INSTALLED, ...THROUGH_LINKS]) {
      rmSync(join(copy, file), { force: true });
    }
  });
  for (const file of INSTALLED) {
    assert.ok(existsSync(join(project.folder, file)), file);
  }
});

test('links between packages lead to the copy, so a package finds what is next to it', async (t) => {
  const project = createInstalledProject(t);
  await copyOf(project, (copy) => {
    assert.equal(realpathSync(join(copy, 'node_modules/demo')), realpathSync(join(copy, STORED)));
    assert.equal(realpathSync(join(copy, 'node_modules/shared')), realpathSync(join(copy, 'packages/shared')));
  });
});

test('packages that the whole project links to from another folder are copied too', async (t) => {
  const project = createProject(t, { '.gitignore': 'node_modules\n', 'package.json': '{}' });
  const other = createInstalledProject(t);
  linkFolder(project, join(other.folder, 'node_modules'), 'node_modules');
  project.commit('Start');
  await copyOf(project, (copy) => {
    assert.equal(realpathSync(join(copy, 'node_modules/demo')), realpathSync(join(copy, STORED)));
    writeFileSync(join(copy, 'node_modules/demo/index.js'), 'changed in the copy');
    writeFileSync(join(copy, 'node_modules/shared/index.js'), 'changed in the copy');
  });
  assert.equal(other.read(`${STORED}/index.js`), 'original');
  assert.equal(other.read('packages/shared/index.js'), 'original');
});

const USES_THE_PACKAGE_NEXT_TO_IT = "module.exports = 'demo with ' + require('helper');";

function writePackages(project, folder) {
  project.write(`${folder}/demo/index.js`, USES_THE_PACKAGE_NEXT_TO_IT);
  project.write(`${folder}/helper/index.js`, "module.exports = 'helper';");
}

const loadFrom = (folder) => createRequire(join(folder, 'start.js'))('demo');

function changesNothingOutside(copy, project, file) {
  writeFileSync(join(copy, 'node_modules/demo/index.js'), 'changed in the copy');
  assert.equal(project.read(file), USES_THE_PACKAGE_NEXT_TO_IT);
}

test('packages in another ignored folder of the project come along', async (t) => {
  const project = createProject(t, { '.gitignore': 'node_modules\nstore\n', 'package.json': '{}' });
  writePackages(project, 'store/node_modules');
  linkFolder(project, join(project.folder, 'store/node_modules/demo'), 'node_modules/demo');
  project.commit('Start');
  await copyOf(project, (copy) => {
    assert.equal(loadFrom(copy), 'demo with helper');
    changesNothingOutside(copy, project, 'store/node_modules/demo/index.js');
  });
});

test('a package from a store outside the project keeps the packages next to it', async (t) => {
  const store = createProject(t);
  const project = createProject(t, { '.gitignore': 'node_modules\n', 'package.json': '{}' });
  writePackages(store, 'links/demo/node_modules');
  linkFolder(project, join(store.folder, 'links/demo/node_modules/demo'), 'node_modules/demo');
  project.commit('Start');
  await copyOf(project, (copy) => {
    assert.equal(loadFrom(copy), 'demo with helper');
    changesNothingOutside(copy, store, 'links/demo/node_modules/demo/index.js');
  });
});

test('newer code of the project never comes into the copy of an older commit', async (t) => {
  const project = createProject(t, { '.gitignore': 'node_modules\n', 'package.json': '{}' });
  project.commit('Start');
  project.write('packages/later/index.js', 'later');
  linkFolder(project, join(project.folder, 'packages/later'), 'node_modules/later');
  await copyOf(project, (copy) => assert.equal(existsSync(join(copy, 'packages/later')), false));
});

test('a folder that a commit links to the project is never written through', async (t) => {
  const project = createProject(t, { 'real/seen.txt': 'original' });
  const copy = createProject(t);
  linkFolder(copy, join(project.folder, 'real'), 'data');
  project.write('data/seen.txt', 'changed');
  assert.throws(() => copyFiles(project.folder, copy.folder, ['data/seen.txt']), /leads out of the copy/);
  assert.equal(project.read('real/seen.txt'), 'original');
});

test('lint stops every other way to copy or link in the checks', async (t) => {
  const RULE = 'checks/rules/one-way-to-copy.yml';
  const project = createProject(t, {
    'sgconfig.yml': 'ruleDirs:\n  - checks/rules\n',
    [RULE]: readFileSync(join(ROOT, RULE), 'utf8'),
    'checks/one.mjs': "import { symlinkSync } from 'node:fs';\n",
    'checks/two.mjs': "import { cp } from 'node:fs/promises';\n",
    'checks/three.mjs': "import fs from 'node:fs';\nfs.linkSync('a', 'b');\n",
    'checks/four.mjs': "import fs from 'node:fs';\nawait fs.promises.cp('a', 'b');\n",
    'checks/five.mjs': "const { symlinkSync } = await import('node:fs');\n",
    'checks/separate-copy.mjs': "import { symlinkSync } from 'node:fs';\n",
    'checks/fine.mjs': "import { copyFiles } from './files.mjs';\n",
  });
  linkFolder(project, join(ROOT, 'node_modules'), 'node_modules');
  const { findings, problem } = await runTool('ast-grep', project.folder);
  assert.equal(problem, null);
  assert.deepEqual(findings.map(({ file }) => file).sort(), [
    'checks/five.mjs',
    'checks/four.mjs',
    'checks/one.mjs',
    'checks/three.mjs',
    'checks/two.mjs',
  ]);
});

test('a package linked from another project keeps the packages that it shares there', async (t) => {
  const other = createProject(t, {
    'packages/demo/index.js': USES_THE_PACKAGE_NEXT_TO_IT,
    'node_modules/helper/index.js': "module.exports = 'helper';",
  });
  const project = createProject(t, {
    '.gitignore': 'node_modules\n',
    'package.json': '{}',
    'node_modules/helper/index.js': "module.exports = 'the wrong helper';",
  });
  linkFolder(project, join(other.folder, 'packages/demo'), 'node_modules/demo');
  project.commit('Start');
  await copyOf(project, (copy) => {
    assert.equal(loadFrom(copy), 'demo with helper');
    changesNothingOutside(copy, other, 'packages/demo/index.js');
  });
});

test('a folder is whole in the copy, also when a link needed a part of it first', async (t) => {
  const project = createProject(t, {
    '.gitignore': 'data\nstorage\n.tools\n.venv\n',
    'storage/app/pub/one.txt': 'one',
    'storage/app/two.txt': 'two',
    '.tools/part/three.txt': 'three',
    '.tools/four.txt': 'four',
  });
  linkFolder(project, join(project.folder, 'storage/app/pub'), 'data/a');
  linkFolder(project, join(project.folder, 'storage/app'), 'data/b');
  linkFolder(project, join(project.folder, '.tools/part'), '.venv/part');
  chmodSync(join(project.folder, 'storage/app/pub/one.txt'), READ_ONLY);
  project.commit('Start');
  await copyOf(project, (copy) => {
    for (const file of ['data/a/one.txt', 'data/b/two.txt', '.venv/part/three.txt', '.tools/four.txt']) {
      assert.ok(existsSync(join(copy, file)), file);
    }
  });
});

test('linked packages find what they share, in whatever order they are linked', async (t) => {
  const other = createProject(t, {
    'packages/demo/index.js': USES_THE_PACKAGE_NEXT_TO_IT,
    'packages/demo/node_modules/first/index.js': '',
    'node_modules/helper/index.js': "module.exports = 'helper';",
  });
  const project = createProject(t, { '.gitignore': 'node_modules\n', 'package.json': '{}' });
  linkFolder(project, join(other.folder, 'packages/demo/node_modules/first'), 'node_modules/a-first');
  linkFolder(project, join(other.folder, 'packages/demo'), 'node_modules/demo');
  project.commit('Start');
  await copyOf(project, (copy) => assert.equal(loadFrom(copy), 'demo with helper'));
});

test('a folder outside the project is whole, also when a part of it was linked first', async (t) => {
  const other = createProject(t, { 'shared/part/one.txt': 'one', 'shared/two.txt': 'two' });
  const project = createProject(t, { '.gitignore': 'data\n' });
  linkFolder(project, join(other.folder, 'shared/part'), 'data/a');
  linkFolder(project, join(other.folder, 'shared'), 'data/b');
  project.commit('Start');
  await copyOf(project, (copy) => {
    assert.ok(existsSync(join(copy, 'data/b/two.txt')));
    assert.ok(existsSync(join(copy, 'data/b/part/one.txt')));
  });
});

test('packages in a folder that holds the project are left out, because the project does not get them either', async (t) => {
  const home = createProject(t, { 'node_modules/stray/index.js': '', 'lib/index.js': 'original' });
  const folder = join(home.folder, 'project');
  mkdirSync(join(folder, 'node_modules'), { recursive: true });
  symlinkSync(join(home.folder, 'lib'), join(folder, 'node_modules/lib'), 'junction');
  const copy = createProject(t).folder;
  const outside = join(copy, 'outside');
  separateCopy(folder, copy, { filesInGit: [], outside })('node_modules');
  assert.equal(readFileSync(join(copy, 'node_modules/lib/index.js'), 'utf8'), 'original');
  assert.deepEqual(
    readdirSync(outside, { recursive: true }).filter((file) => file.includes('stray')),
    [],
  );
});

test('a link replaces a folder that the commit had in the same place', async (t) => {
  const project = createProject(t, { 'data/old.txt': 'old', '.gitignore': 'store\n', 'store/new.txt': 'new' });
  project.commit('Start');
  rmSync(join(project.folder, 'data'), { recursive: true });
  linkFolder(project, join(project.folder, 'store'), 'data');
  await copyOf(project, (copy) => assert.equal(readFileSync(join(copy, 'data/new.txt'), 'utf8'), 'new'));
});
