import { Html, html, plural } from '../shared/html.mjs';
import { icon } from '../shared/icons.mjs';

const LONGEST_OUTPUT = 200_000;
const STATES = {
  passed: 'Passed',
  warned: 'Look',
  failed: 'Failed',
  skipped: 'Skipped',
  running: 'Running',
  waiting: 'Waiting',
};

function shorten(output) {
  const text = output.trim();
  return text.length > LONGEST_OUTPUT
    ? `(only the last part is shown here, all of it is in the run's .json file)\n${text.slice(-LONGEST_OUTPUT)}`
    : text || 'No output';
}

export const section = (id, title, count, about, content) =>
  html`<section id="${id}"><header><h2>${title}</h2>${count === null ? '' : html`<span class="count">${count}</span>`}<p>${about}</p></header>${content}</section>`;

const finding = ({ file, line, rule, message, code }) =>
  html`<div class="finding">${file ? html`<p class="code">${file}${line ? `:${line}` : ''}  ${rule}</p>` : ''}<p>${message}</p>${code ? html`<pre>${code}</pre>` : ''}</div>`;

const KINDS = {
  Biome: 'Lint',
  Ruff: 'Lint',
  'ast-grep': 'Comments',
  TypeScript: 'Types',
  Pyright: 'Types',
  gitleaks: 'Secrets',
  Build: 'Build',
  Tests: 'Tests',
  'New tests prove the change': 'Proof',
  'The check': 'Check',
};
const kindOfCheck = (name) => KINDS[name] ?? 'Own lint';

const checkRow = ({
  name,
  state,
  summary,
  command,
  seconds,
  exitCode,
  findings,
  output,
}) => html`<details class="row" data-state="${state}"${state === 'failed' ? new Html(' open') : ''}>
<summary>${icon(state, STATES[state])}<span class="kind">${kindOfCheck(name)}</span><span class="name">${name}</span><span class="side">${summary}</span><span class="took">${seconds ? `${seconds.toFixed(1)} s` : ''}</span></summary>
<div class="body">${findings.length > 0 ? html`<h3>What it found</h3>${findings.map(finding)}` : ''}<h3>Command</h3><pre>${command}</pre><h3>Full output, exit code ${exitCode ?? 'none'}</h3><pre>${shorten(output)}</pre></div></details>
`;

export const checksSection = (checks) =>
  section(
    'checks',
    'Checks',
    checks.length,
    'Lint, types, secrets, build and tests: what ran on this commit, and what it answered.',
    checks.map(checkRow),
  );

const fileRow = ({ file, from, status, checkedBy }) =>
  html`<li class="row file"><span class="tag ${status}">${status}</span><span class="name code">${status === 'renamed' ? `${from} → ${file}` : file}</span><span class="side">${checkedBy.length > 0 ? checkedBy.join(', ') : 'No tool for it'}</span></li>`;

function whyEmpty({ result, checks }, what) {
  if (result === 'running') {
    return 'Shown when the check is done.';
  }
  return checks.some(({ name }) => name === 'The check')
    ? 'The check could not run.'
    : `This check is from an older version that did not save its ${what}.`;
}

export const filesSection = (run) =>
  run.files
    ? section(
        'files',
        'Files',
        run.files.length,
        'What this branch changes compared with main, and the tools for each type of file.',
        html`<ul>${run.files.map(fileRow)}</ul>`,
      )
    : section('files', 'Files', null, whyEmpty(run, 'files'), '');

function proofOf({ kind, proof }) {
  if (proof) {
    return proof.problem ? ['failed', 'Proves nothing'] : ['passed', 'Fails without the change'];
  }
  return kind === 'old' ? ['waiting', ''] : ['warned', 'Not proven'];
}

function testRow(test) {
  const [state, text] = proofOf(test);
  return html`<details class="row" data-state="${state}"><summary><span class="tag ${test.kind === 'new' ? 'added' : test.kind}">${test.kind}</span><span class="name code">${test.file}</span><span class="side">${text}</span><span class="took">${plural(test.names.length, 'test')}</span></summary>
<div class="body">${test.proof?.problem ? html`<h3>Why it proves nothing</h3><div class="finding"><p>${test.proof.problem}</p></div>` : ''}<h3>What it tests</h3>${test.names.length > 0 ? html`<ol>${test.names.map((name) => html`<li>${name}</li>`)}</ol>` : html`<p class="soft">No test names were found in this file.</p>`}
<h3>Test code${test.isCut ? ', first part' : ''}</h3><pre>${test.content}</pre></div></details>
`;
}

const group = (title, about, tests) =>
  tests.length > 0
    ? html`<div class="group"><b>${title}</b> <span class="count">${tests.length}</span> <span>${about}</span></div>${tests.map(testRow)}`
    : '';

export function testsSection(run) {
  const { tests, mode, checks } = run;
  if (mode === 'fast' || !tests) {
    return section(
      'tests',
      'Tests',
      null,
      mode === 'fast' ? 'A commit check does not run the tests. The push check does.' : whyEmpty(run, 'tests'),
      '',
    );
  }
  const isOld = ({ kind }) => kind === 'old';
  const hasRun = checks.some(({ name, state }) => name === 'Tests' && ['passed', 'failed'].includes(state));
  const about = hasRun
    ? 'The test files that ran. Open one to see what it tests and its code.'
    : 'The tests did not run, because an earlier check stopped. These are the test files in the project.';
  return section(
    'tests',
    'Tests',
    tests.length,
    about,
    html`${group(
      'In this change',
      tests.some(({ proof }) => proof) ? 'also run on the old code, where they must fail' : 'new or changed',
      tests.filter((test) => !isOld(test)),
    )}${group('From before', 'not changed', tests.filter(isOld))}`,
  );
}

export const listSection = (id, title, about, items) =>
  items.length > 0
    ? section(
        id,
        title,
        items.length,
        about,
        html`<ul>${items.map((item) => html`<li class="row text">${item}</li>`)}</ul>`,
      )
    : '';
