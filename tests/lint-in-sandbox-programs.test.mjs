import assert from 'node:assert/strict';
import { rmSync, symlinkSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { putProgram, RUFF_IN_TOOLS, RUFF_IN_VENV, sceneFor } from './lint-in-sandbox-scene.mjs';

const BIOME_IN_PACKAGES = join('node_modules', '@biomejs', 'biome', 'bin', 'biome');

function putFalseBiome(project) {
  const record = JSON.stringify(project.at('computer.jsonl'));
  project.write(join('node_modules', '@biomejs', 'biome', 'package.json'), '{"name":"@biomejs/biome"}');
  project.write(
    BIOME_IN_PACKAGES,
    `require('node:fs').appendFileSync(${record}, '"false Biome"\\n');\nconsole.log('{"diagnostics":[],"summary":{"changed":0,"unchanged":1}}');\n`,
  );
}

const MODES = ['commit', 'fast', 'push'];
const putRuff = (project, file) => putProgram(project.scene, join(project.folder, file));
const FALSE_PROGRAMS = {
  'a false Ruff in .venv': {
    tool: 'ruff',
    code: 'bad.py',
    committed: null,
    put: (project) => putRuff(project, RUFF_IN_VENV),
  },
  'a false Ruff in the commit': {
    tool: 'ruff',
    code: 'bad.py',
    committed: RUFF_IN_TOOLS,
    put: (project) => putRuff(project, RUFF_IN_TOOLS),
  },
  'a false Biome in node_modules': { tool: 'biome', code: 'bad.mjs', committed: null, put: putFalseBiome },
};

function withFalseProgram(t, { tool, code, committed, put }, sandbox) {
  const project = sceneFor(t, { tools: [tool], sandbox });
  put(project);
  if (committed) {
    project.git('add', '--force', committed);
    project.git('commit', '--quiet', '--message', 'Add a program');
  }
  project.write(code, 'BAD = 1\n');
  return project;
}

for (const [name, falseProgram] of Object.entries(FALSE_PROGRAMS)) {
  for (const mode of MODES) {
    test(`with Docker, ${name} never runs, and the program of the image stops the check: ${mode}`, (t) => {
      const project = withFalseProgram(t, falseProgram);
      const { status, output } = project.check(mode);
      assert.deepEqual(project.noted('computer.jsonl'), [], output);
      assert.deepEqual(project.noted('from-the-code.jsonl'), [], output);
      assert.ok(project.noted('image-runs.jsonl').includes(falseProgram.tool), output);
      assert.notEqual(status, 0, output);
      assert.match(output, /Found by the image/);
      assert.ok(output.includes(falseProgram.code) && !output.includes(`/project/${falseProgram.code}`), output);
    });
  }
}

test('with Podman, a false Ruff in .venv never runs', (t) => {
  const sandbox = { program: 'podman', image: 'node:22-slim' };
  const project = withFalseProgram(t, FALSE_PROGRAMS['a false Ruff in .venv'], sandbox);
  const { output } = project.check('commit');
  assert.deepEqual(project.noted('computer.jsonl'), [], output);
  assert.match(output, /Found by the image/);
});

function withoutContainerPrograms(project) {
  if (process.platform === 'win32') {
    const folders = process.env[project.pathName].split(delimiter).filter((folder) => !/docker|podman/i.test(folder));
    return { [project.pathName]: folders.join(delimiter) };
  }
  rmSync(project.at('programs', 'docker'));
  rmSync(project.at('programs', 'podman'));
  const git = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  symlinkSync(git, project.at('programs', 'git'));
  return { [project.pathName]: dirname(project.at('programs', 'git')) };
}

for (const mode of MODES) {
  test(`without a sandbox the installed program runs, also without Docker: ${mode}`, (t) => {
    const project = sceneFor(t, { sandbox: null });
    putRuff(project, RUFF_IN_VENV);
    project.write('installed.py', 'one = 1\n');
    const { status, output } = project.check(mode, withoutContainerPrograms(project));
    assert.notEqual(status, 0, output);
    assert.match(output, /Found by the installed Ruff/);
    assert.ok(project.noted('computer.jsonl').length > 0, output);
  });

  for (const { name, file, put } of [
    { name: 'Ruff in .tools', file: RUFF_IN_TOOLS, put: (project) => putRuff(project, RUFF_IN_TOOLS) },
    { name: 'Ruff in .venv', file: RUFF_IN_VENV, put: (project) => putRuff(project, RUFF_IN_VENV) },
    { name: 'Biome in node_modules', file: BIOME_IN_PACKAGES, put: putFalseBiome },
  ]) {
    test(`without a sandbox a program in the commit is refused by name: ${name}, ${mode}`, (t) => {
      const tool = file === BIOME_IN_PACKAGES ? 'biome' : 'ruff';
      const project = withFalseProgram(t, { tool, code: 'one.txt', committed: file, put }, null);
      const { status, output } = project.check(mode);
      assert.deepEqual(project.noted('computer.jsonl'), [], output);
      assert.notEqual(status, 0, output);
      assert.ok(output.replaceAll('\\', '/').includes(file.replaceAll('\\', '/')), output);
    });
  }
}

test('format.mjs refuses a program that is in the commit', (t) => {
  const falseProgram = { ...FALSE_PROGRAMS['a false Ruff in the commit'], tool: 'ruff-format' };
  const project = withFalseProgram(t, falseProgram, null);
  const { status, output } = project.runCheck('format.mjs', project.env);
  assert.deepEqual(project.noted('computer.jsonl'), [], output);
  assert.notEqual(status, 0, output);
  assert.match(output.replaceAll('\\', '/'), /\.tools\/ruff\/bin\/ruff/);
});
