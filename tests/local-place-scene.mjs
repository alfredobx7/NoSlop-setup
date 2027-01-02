import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bindToRules, proveSandboxes } from '../skills/noslop-setup/scripts/flow/sandboxes-first.mjs';
import { saveSetup } from '../skills/noslop-setup/scripts/flow/record.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';
import { addChecks, FLOW, RETELL, scene, WORDS } from './early-lock-scene.mjs';
import { setupIn } from './setup-in.mjs';
import { checkedAt } from './setup-ready-fixture.mjs';

export const LIVE = { live: true, 'agent-test': true };
const works = async () => undefined;
export const allWork = {
  demandTestProgram: () => undefined,
  checkReviewers: works,
  proveReaders: works,
  proveWriters: works,
};

function useHome(t, home) {
  const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
  t.after(() => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

export function localPlace(t, use, files = {}) {
  const place = scene(t, use, files);
  useHome(t, place.home);
  const copy = new Repository(place.copy);
  copy.git('config', 'user.name', 'Test Person');
  copy.git('config', 'user.email', 'test@example.com');
  place.mayRun(`${FLOW} try-lock`);
  const inCopy = (...args) => place.flowIn(place.copy, ...args);
  const done = (...args) => {
    const { status, output } = inCopy('done', ...args);
    assert.equal(status, 0, output);
    return output;
  };
  const save = (name, record) => {
    const setup = setupIn(place.copy);
    saveSetup(copy, { ...setup, records: { ...setup.records, [name]: { state: 'done', ...record } } });
  };
  const consent = (agents = 'claude', sandbox = 'docker', hooks = 'none') =>
    inCopy('done', 'consent', '--hooks', hooks, '--agents', agents, '--sandbox', sandbox, ...WORDS);
  const answerQuestions = () => {
    done(...RETELL.slice(1));
    for (const step of ['confirm', 'stack', 'choices']) done(step, ...WORDS);
  };
  const upToSandboxes = (hooks) => {
    answerQuestions();
    assert.equal(consent('claude', 'docker', hooks).status, 0);
    done('branch');
    return done('reviewer', '--reviewer', 'review-box', '--reserve', 'second-box', ...WORDS);
  };
  const proveBoxes = async (trial = allWork) =>
    save('sandboxes', await proveSandboxes(copy, setupIn(place.copy), LIVE, trial));
  return { ...place, copy, inCopy, done, save, consent, answerQuestions, upToSandboxes, proveBoxes };
}

export async function installRules(box) {
  const { copy, done, save, env } = box;
  const added = addChecks({ folder: copy.folder, env });
  assert.equal(added.status, 0, added.output);
  done('checks');
  save('sandbox');
  if (setupIn(copy.folder).records.consent.hooks.length > 0) {
    execFileSync(process.execPath, ['checks/hooks/turn-on.mjs'], { cwd: copy.folder, env, stdio: 'pipe' });
    save('git-hooks');
  }
  done('agent-hooks');
  copy.git('add', '--all');
  copy.git('commit', '--quiet', '-m', 'Install checks');
  const commit = copy.commitOf('HEAD');
  checkedAt({ repo: copy }, commit);
  save('green', { commit });
}

export async function finishSetup(box) {
  const { copy, save, inCopy } = box;
  save('agent-sandbox', await bindToRules(copy, setupIn(copy.folder), async () => undefined));
  save('trial', { commit: copy.commitOf('HEAD') });
  return inCopy('done', 'report', '--text', 'Ready');
}

export const changeSettings = ({ copy }, change) => {
  const file = join(copy.folder, 'checks', 'settings.json');
  writeFileSync(file, JSON.stringify(change(JSON.parse(copy.read('HEAD', 'checks/settings.json')))));
};

export async function ready(t, use, { before = () => undefined, hooks = 'none' } = {}) {
  const box = localPlace(t, use);
  before(box);
  box.upToSandboxes(hooks);
  await box.proveBoxes();
  await installRules(box);
  const report = await finishSetup(box);
  assert.equal(report.status, 0, report.output);
  return { ...box, report };
}
