import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { saveFindings } from '../checks/pull-request/findings-issue.mjs';
import { branchOnOrigin, ghCalls, ISSUE, PULL_REQUEST, publishScene } from './gatekeeper-publish-scene.mjs';

const TITLE = 'Minor findings that remain in pull request 7';
const FINDING = 'The name total is unclear, call it sum.';
const sayMinor = (finding) => `## Serious\n\n- None\n\n## Minor\n\n- ${finding}\n\nVERDICT {word} approve\n`;

function publish(t, { finding = FINDING, settings = { findingsIssue: true }, issues, file } = {}) {
  const scene = publishScene(t, { attempts: 1, say: sayMinor(finding), settings });
  if (issues) scene.write('issues.json', JSON.stringify(issues));
  if (file) scene.write(file, '');
  const { status, output } = scene.judge({}, '--publish');
  assert.equal(status, 0, output);
  assert.equal(branchOnOrigin(scene), scene.built);
  const calls = ghCalls(scene)
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter(([kind]) => kind === 'issue');
  return { output, calls, names: calls.map(([, name]) => name) };
}

const bodyOf = (call) => readFileSync(call[call.indexOf('--body-file') + 1], 'utf8');
const issue = (more) => ({ url: ISSUE, title: TITLE, body: 'Old text', state: 'OPEN', ...more });

test('no issue is made unless the user chose it', (t) => {
  assert.deepEqual(publish(t, { settings: {} }).calls, []);
});

test('the findings that remain are saved in one issue with a link to the pull request', (t) => {
  const { output, calls, names } = publish(t);
  assert.deepEqual(names, ['list', 'create']);
  assert.ok(calls[0].join(' ').includes('--author @me --state all'));
  assert.ok(calls[1].includes(TITLE));
  const body = bodyOf(calls[1]);
  assert.ok(body.includes(PULL_REQUEST) && body.includes(FINDING), body);
  assert.ok(output.includes(ISSUE), output);
});

test('the issue of the same pull request is used again, and another issue is left alone', (t) => {
  const other = issue({ url: 'https://github.com/someone/project/issues/3', title: `${TITLE}0` });
  const open = publish(t, { issues: [other, issue()] });
  assert.deepEqual(open.names, ['list', 'edit']);
  assert.equal(open.calls[1][2], ISSUE);
  assert.deepEqual(publish(t, { issues: [issue({ state: 'CLOSED' })] }).names, ['list', 'reopen', 'edit']);
  const same = issue({ state: 'CLOSED', body: bodyOf(open.calls[1]).replaceAll('\n', '\r\n') });
  assert.deepEqual(publish(t, { issues: [same] }).names, ['list']);
});

test('the issue is closed when nothing remains, and none is made', (t) => {
  const { calls, names } = publish(t, { finding: 'None.', issues: [issue()] });
  assert.deepEqual(names, ['list', 'edit', 'close']);
  assert.ok(!bodyOf(calls[1]).includes(FINDING));
  assert.deepEqual(publish(t, { finding: 'None.' }).names, ['list']);
});

test('a project without issues still gets its pull request, and the user is told', (t) => {
  const { output } = publish(t, { file: 'no-issues' });
  assert.match(output, /pull request is ready[\s\S]*the issue is not saved: the project has disabled issues/);
});

const FAILING = [
  [
    'does not answer',
    "import { createServer } from 'node:net'; createServer().listen(0);",
    /did not answer in 2 seconds/,
  ],
  ['fails without a word', 'process.exitCode = 3;', /exit code 3/],
];

for (const [name, code, reason] of FAILING) {
  test(`when GitHub ${name}, the reason is given and nothing waits for it`, async (t) => {
    const scene = publishScene(t);
    scene.write('failing-gh.mjs', code);
    const before = process.env.NOSLOP_GH;
    t.after(() => {
      if (before === undefined) delete process.env.NOSLOP_GH;
      else process.env.NOSLOP_GH = before;
    });
    process.env.NOSLOP_GH = JSON.stringify([process.execPath, scene.at('failing-gh.mjs')]);
    const given = {
      project: 'someone/project',
      url: PULL_REQUEST,
      findings: [FINDING],
      bodyFile: scene.at('issue.md'),
    };
    assert.match((await saveFindings(scene.root, given, 2)).issueProblem, reason);
  });
}

test('the finding cannot call people or show a link in the issue', (t) => {
  const { calls } = publish(t, { finding: 'Ask @someone, see [this](https://example.test) `x`' });
  assert.match(bodyOf(calls[1]), /^- `Ask @someone, see \[this\]\(https:\/\/example\.test\) 'x'`$/m);
});
