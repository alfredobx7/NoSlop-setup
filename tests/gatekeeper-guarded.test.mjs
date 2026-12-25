import assert from 'node:assert/strict';
import test from 'node:test';
import { AREAS } from '../skills/noslop-setup/templates/shared/checks/environment/tools/known-tools.mjs';
import { assertRefused, lockedScene } from './gatekeeper-scene.mjs';

const GOOD = { 'code.mjs': 'export const answer = 2;\n' };
const MOST_NAMED_FILES = 10;
const EXAMPLES = {
  ESLint: 'eslint.config.js',
  Biome: 'biome.json',
  Oxlint: '.oxlintrc.json',
  Stylelint: '.stylelintrc.json',
  HTMLHint: '.htmlhintrc',
  Ruff: 'ruff.toml',
  Flake8: '.flake8',
  Pylint: '.pylintrc',
  Prettier: '.prettierrc',
  dprint: 'dprint.json',
  TypeScript: 'tsconfig.json',
  Pyright: 'pyrightconfig.json',
  mypy: 'mypy.ini',
  Vitest: 'vitest.config.ts',
  Jest: 'jest.config.js',
  Playwright: 'playwright.config.ts',
  Cypress: 'cypress.config.ts',
  Mocha: '.mocharc.yml',
  pytest: 'pytest.ini',
  'A rule named no-comments': 'no-comments.yml',
  gitleaks: '.gitleaks.toml',
  'detect-secrets': '.secrets.baseline',
  Husky: '.husky/pre-commit',
  Lefthook: 'lefthook.yml',
  'pre-commit': '.pre-commit-config.yaml',
  'Hooks of its own': '.githooks/pre-push',
  'GitHub Actions': '.github/workflows/check.yml',
  'GitLab CI': '.gitlab-ci.yml',
  'Another CI': 'azure-pipelines.yml',
  Dependabot: '.github/dependabot.yml',
  Renovate: 'renovate.json',
};
const PLACES = [
  (path) => path,
  (path) => `deep/${path}`,
  (path) => path.toUpperCase(),
  (path) => `deep/${path}`.toUpperCase(),
];

test('guards the settings file of every known tool, at any depth and in capitals', (t) => {
  const examples = new Set();
  for (const area of AREAS) {
    for (const { name, files } of area.tools) {
      if (!files) continue;
      assert.ok(Object.hasOwn(EXAMPLES, name), `Give an example of the settings file of ${name} in EXAMPLES.`);
      assert.match(EXAMPLES[name], files, name);
      examples.add(EXAMPLES[name]);
    }
  }
  const scene = lockedScene(t);
  const unguarded = PLACES.flatMap((place) => {
    const paths = [...examples].map(place);
    const missed = [];
    for (let start = 0; start < paths.length; start += MOST_NAMED_FILES) {
      const batch = paths.slice(start, start + MOST_NAMED_FILES);
      scene.build({ ...GOOD, ...Object.fromEntries(batch.map((path) => [path, 'changed\n'])) });
      const { output } = scene.judge();
      const named = output.split(/[\s(),]+/);
      missed.push(...batch.filter((path) => !named.includes(path)));
    }
    return missed;
  });
  assert.deepEqual(unguarded, []);
});

const GUARDED = `package.json deep/Package.JSON package-lock.json pnpm-lock.yaml yarn.lock uv.lock pnpm-workspace.yaml
  pyproject.toml .npmrc .yarnrc.yml .pnpmfile.cjs node_modules/a/index.js deep/Node_Modules/a/index.js checks/check.mjs
  checks/new.mjs AGENTS.md deep/AGENTS.md CLAUDE.md .claude/settings.json .codex/config.toml .cursor/rules/a.md
  .agents/skills/a.md .github/workflows/a.yml biome.json biome.jsonc sgconfig.yml gitleaks.toml .gitleaks.toml ruff.toml
  pyrightconfig.json tsconfig.json deep/tsconfig.build.json vitest.config.ts jest.config.js .gitignore deep/.gitignore
  git.exe deep/GIT.EXE a.com a.bat a.cmd a.ps1 a.dll .biome.json .biome.jsonc conftest.py pytest.ini tox.ini
  requirements.txt setup.py .mcp.json .husky/pre-commit .githooks/pre-push`.split(/\s+/);

test('asks for a person when a guarded file is added, changed or removed', (t) => {
  const scene = lockedScene(t);
  const changes = [
    ...GUARDED.map((path) => ({ path, files: { [path]: 'changed\n' } })),
    ...['package.json', 'AGENTS.md'].map((path) => ({ path, files: { [path]: null } })),
    { path: 'package.json', files: { 'package.json': null, 'package.json/index.js': '1\n' } },
  ];
  for (const { path, files } of changes) {
    scene.build({ ...GOOD, ...files });
    const run = scene.judge();
    assertRefused(run, /person/);
    assert.ok(run.output.includes(path), `${path}: ${run.output}`);
  }
});
