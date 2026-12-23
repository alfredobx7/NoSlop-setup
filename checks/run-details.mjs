const READS = {
  biome: ['Biome', /\.([cm]?[jt]sx?|css|html|vue|svelte|astro|jsonc?)$/],
  'ast-grep': ['ast-grep', /\.([cm]?[jt]sx?|css|html|py)$/],
  typescript: ['TypeScript', /\.([cm]?ts|tsx)$/],
  pyright: ['Pyright', /\.pyi?$/],
  ruff: ['Ruff', /\.pyi?$/],
  'biome-format': ['Biome format', /\.([cm]?[jt]sx?|css|vue|svelte|astro|jsonc?)$/],
  'ruff-format': ['Ruff format', /\.pyi?$/],
  gitleaks: ['gitleaks', /./],
};
const TEST_NAME =
  /(?<![.\w])(?:test|it)(?:\.\w+)?\(\s*(['"`])((?:\\.|(?!\1)[^\\\n])+)\1|^\s*(?:async )?def (test_\w+)/gm;
const COMMENT_LINE = /^\s*(\/\/|#|\*|\/\*).*$/gm;
const LONGEST_TEST = 60_000;
const STATUS = { A: 'added', M: 'changed', D: 'deleted', R: 'renamed', C: 'copied', T: 'changed' };

const checkedBy = (settings, { status, file }) =>
  status === 'D'
    ? []
    : settings.tools
        .map((tool) => READS[tool])
        .filter(([, pattern]) => pattern.test(file))
        .map(([title]) => title);

export const filesIn = (settings, changes) =>
  changes.map((change) => ({
    file: change.file,
    from: change.from,
    status: STATUS[change.status] ?? 'changed',
    isTest: settings.isTest(change.file),
    checkedBy: checkedBy(settings, change),
  }));

const namesIn = (content) =>
  [...content.replace(COMMENT_LINE, '').matchAll(TEST_NAME)].map(([, , name, python]) => name ?? python);

export function testsIn(repository, settings, changes, revision, proofs = []) {
  const changed = new Map(
    changes
      .filter(({ status }) => status !== 'D')
      .map(({ file, status }) => [file, status === 'A' ? 'new' : 'changed']),
  );
  const tests = repository
    .filesIn(revision)
    .filter(settings.isTest)
    .map((file) => {
      const proof = proofs.find((candidate) => candidate.file === file);
      return {
        file,
        kind: changed.get(file) ?? 'old',
        content: repository.read(revision, file) ?? '',
        ...(proof
          ? { proof: { problem: proof.problem, secondsNow: proof.secondsNow, secondsBefore: proof.secondsBefore } }
          : {}),
      };
    });
  const order = ['new', 'changed', 'old'];
  return tests.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.file.localeCompare(b.file));
}

export const finishTests = (tests) =>
  tests?.map((test) => ({
    ...test,
    names: namesIn(test.content),
    content: test.content.slice(0, LONGEST_TEST),
    isCut: test.content.length > LONGEST_TEST,
  })) ?? null;
