import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { answerTo } from '../skills/noslop-setup/scripts/builds/tools.mjs';
import { approveRules } from '../skills/noslop-setup/scripts/change-rules/approve.mjs';
import { activeBase } from '../skills/noslop-setup/templates/shared/checks/agents/activation.mjs';
import { checkedAt } from './setup-ready-fixture.mjs';

export const RULE = { path: '.gitleaks.toml', text: 'title = "Ours"\n' };
export const SETTINGS = 'checks/settings.json';

export async function prepare({ repo }, change) {
  const given = { name: 'change', reason: 'The user asked for it', ...change };
  const params = { name: 'rules', arguments: given };
  const { isError = false, content } = await answerTo(
    { method: 'tools/call', params },
    { repository: repo, agents: ['codex'] },
  );
  return { isError, text: content[0].text };
}

export const green = (box) => () => checkedAt(box, box.repo.commitOf('HEAD'));

export async function approve(box, { answer = 'yes', check = green(box) } = {}) {
  const shown = [];
  const ask = async (question) => {
    shown.push(question);
    return answer;
  };
  const message = await approveRules(box.repo, 'change', { ask, show: (line) => shown.push(line), check });
  return { message, shown: shown.join('\n') };
}

export const inCopy = ({ folder }, file) => join(folder, file);

export function assertUnchanged(box) {
  assert.equal(activeBase(box.repo), box.commit);
  assert.equal(box.repo.isClean(), true);
  assert.equal(existsSync(inCopy(box, RULE.path)), false);
}

export const gitHooks = ({ repo }) =>
  readdirSync(join(repo.commonFolder, 'hooks')).filter((name) => !name.endsWith('.sample'));

export const turnOn = ({ folder }) =>
  execFileSync(process.execPath, [join(folder, 'checks/hooks/turn-on.mjs')], { cwd: folder });
