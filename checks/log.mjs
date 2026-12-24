import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readJson, writeWhileOthersRead, writeWhole } from './files.mjs';
import { kindOf } from './log-page/shared/html.mjs';
import { renderPage } from './log-page/page.mjs';
import { NOT_WRITABLE, whyNotWritable } from './places.mjs';

const RUNS_TO_KEEP = 20;
const BRANCHES_TO_KEEP = 40;
const STATES = { passed: 'OK', warned: 'LOOK', failed: 'STOPPED', skipped: 'SKIPPED' };

const indent = (text, spaces) =>
  text
    .split('\n')
    .map((line) => `${' '.repeat(spaces)}${line}`.trimEnd())
    .join('\n');

const findingText = ({ file, line, rule, message, code }) =>
  [`${file}${line ? `:${line}` : ''}${rule ? `  ${rule}` : ''}`, `  ${message}`, ...(code ? [`  > ${code}`] : [])].join(
    '\n',
  );

function checkText({ name, state, summary, findings }) {
  return [
    `  ${name.padEnd(28)}${STATES[state].padEnd(9)}${summary}`,
    ...(state === 'passed' ? [] : findings.map((finding) => indent(findingText(finding), 6))),
  ].join('\n');
}

export function runText(run) {
  const look = run.lookAt.length > 0 ? ['', 'Look at this yourself:', ...run.lookAt.map((item) => `  - ${item}`)] : [];
  const decisions = run.decisions.length > 0 ? ['', 'Decisions:', ...run.decisions.map((item) => `  - ${item}`)] : [];
  return [
    `${run.result.toUpperCase()}  ${run.title}`,
    `  commit ${run.commit?.slice(0, 7) ?? 'none'}${run.mode === 'fast' ? ' and uncommitted files' : ''}, branch ${run.branch}, compared with ${run.comparedWith}, ${kindOf(run.mode).toLowerCase()}, attempt ${run.attempt}, ${run.started}, ${Math.round(run.seconds)} s`,
    '',
    ...run.checks.map(checkText),
    ...look,
    ...decisions,
  ].join('\n');
}

const outputText = ({ name, command, exitCode, output }) =>
  `--- ${name}\n$ ${command}\nexit code ${exitCode ?? 'none'}\n${output.trim() || '(no output)'}\n`;

const isText = (value) => typeof value === 'string';
const isListOf = (isRight, list) => Array.isArray(list) && list.every(isRight);
const isMissingOr = (isRight, value) => value === null || value === undefined || isRight(value);
const isCheck = (check) =>
  isText(check?.name) &&
  isText(check.state) &&
  isText(check.output) &&
  isListOf(Boolean, check.findings) &&
  isMissingOr(Number.isFinite, check.seconds);
const isFile = (entry) => isText(entry?.file) && isText(entry.status) && isListOf(isText, entry.checkedBy);
const isTest = (entry) =>
  isText(entry?.file) && isText(entry.kind) && isText(entry.content) && isListOf(isText, entry.names);
const isWhole = ({ title, branch, mode, started, commit, seconds, checks, lookAt, decisions, files, tests }) =>
  [title, branch, mode, started].every(isText) &&
  !Number.isNaN(Date.parse(started)) &&
  isMissingOr(isText, commit) &&
  isMissingOr(Number.isFinite, seconds) &&
  isListOf(isCheck, checks) &&
  isListOf(isText, lookAt) &&
  isListOf(isText, decisions) &&
  isMissingOr((list) => isListOf(isFile, list), files) &&
  isMissingOr((list) => isListOf(isTest, list), tests);

const withoutOutput = (check) => ({ ...check, output: '', findings: [] });

export class Log {
  constructor(mainFolder) {
    this.project = basename(mainFolder);
    this.folder = join(mainFolder, '.checks');
    this.runs = join(this.folder, 'runs');
    this.page = join(this.folder, 'latest.html');
    this.text = join(this.folder, 'latest.log');
    this.hasWarned = false;
    this.problem = whyNotWritable(mainFolder, join(this.runs, 'run.json'));
    this.tryToWrite(() => {
      mkdirSync(this.runs, { recursive: true });
      writeWhileOthersRead(join(this.folder, '.gitignore'), '*\n');
    });
  }

  tryTo(work, otherwise = null) {
    try {
      return work();
    } catch (error) {
      if (!this.hasWarned) {
        console.error(`The log could not be saved. The result of the check is still right. ${error.message}`);
      }
      this.hasWarned = true;
      return otherwise;
    }
  }

  tryToWrite(work) {
    return this.tryTo(() => {
      if (this.problem) {
        throw new Error(`.checks${NOT_WRITABLE[this.problem]}. Replace it with a real folder.`);
      }
      return work();
    });
  }

  pageOf(id) {
    return join(this.runs, `${id}.html`);
  }

  idsOf(type) {
    return readdirSync(this.runs)
      .filter((name) => name.endsWith(type))
      .map((name) => name.slice(0, -type.length))
      .sort();
  }

  readRuns() {
    return this.idsOf('.json')
      .map((id) => ({ lookAt: [], decisions: [], ...readJson(join(this.runs, `${id}.json`)), id }))
      .filter(isWhole);
  }

  attemptFor(branch) {
    const onBranch = this.tryTo(() => this.readRuns(), []).filter(
      (run) => run.branch === branch && run.mode === 'full' && run.result !== 'running',
    );
    const lastGreen = onBranch.findLastIndex(({ result }) => result === 'green');
    return onBranch.length - lastGreen;
  }

  writePages(run, local, { withOthers = false } = {}) {
    const runs = this.readRuns().reverse();
    const { project } = this;
    for (const other of withOthers ? runs.filter(({ id }) => id !== run.id) : []) {
      writeWhileOthersRead(this.pageOf(other.id), renderPage(other, { project, runs, local, isLatest: false }));
    }
    writeWhileOthersRead(this.pageOf(run.id), renderPage(run, { project, runs, local, isLatest: false }));
    writeWhileOthersRead(this.page, renderPage(run, { project, runs, local, isLatest: true }));
  }

  showProgress(run, local) {
    const shown = { ...run, checks: run.checks.map(withoutOutput) };
    this.tryToWrite(() => writeWhole(join(this.runs, `${run.id}.json`), `${JSON.stringify(shown)}\n`));
    this.tryToWrite(() => this.writePages(shown, local));
  }

  latestPushChecks() {
    const latest = new Map(
      this.readRuns()
        .filter(({ mode, result }) => mode === 'full' && result !== 'running')
        .map(({ branch, id }) => [branch, id]),
    );
    return [...latest.values()].sort().slice(-BRANCHES_TO_KEEP);
  }

  removeOld(type) {
    const keep = new Set([...this.idsOf(type).slice(-RUNS_TO_KEEP), ...this.latestPushChecks()]);
    for (const id of this.idsOf(type).filter((name) => !keep.has(name))) {
      rmSync(join(this.runs, `${id}${type}`), { force: true });
    }
  }

  save(run, local) {
    this.tryToWrite(() => writeWhole(join(this.runs, `${run.id}.json`), `${JSON.stringify(run, null, 2)}\n`));
    this.tryToWrite(() => this.removeOld('.json'));
    this.tryToWrite(() => this.writePages(run, local, { withOthers: true }));
    this.tryToWrite(() => this.removeOld('.html'));
    this.tryToWrite(() =>
      writeWhileOthersRead(
        this.text,
        `${runText(run)}\n\nFull output from every tool\n\n${run.checks.map(outputText).join('\n')}`,
      ),
    );
  }
}
