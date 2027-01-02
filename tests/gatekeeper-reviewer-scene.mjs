import { readFileSync } from 'node:fs';
import { GOOD, sceneWithChecks } from './gatekeeper-checks-scene.mjs';

export const REVIEWER = 'judge-box';
export const APPROVE = 'Nothing is wrong.\n## Serious\n- None\n## Minor\n- None\nVERDICT {word} approve\n';
export const WORD = /VERDICT ([\w-]+) approve/;

const FAKE_SBX = `
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const [root, ...args] = process.argv.slice(2);
let input = '';
for await (const chunk of process.stdin) input += chunk;
appendFileSync(join(root, 'reviewer-calls.jsonl'), JSON.stringify({ args, input }) + '\\n');
const answers = JSON.parse(readFileSync(join(root, 'answers.json'), 'utf8'));
if (args[0] === 'ls') {
  process.stdout.write(JSON.stringify(answers.sandboxes));
} else if (args.includes('claude') || args.includes('codex')) {
  const word = input.match(/VERDICT ([\\w-]+) approve/)?.[1] ?? 'no-word-was-given';
  const { say, exit } = { ...answers, ...answers.only[args[args.indexOf('-w') + 2]] };
  process.stdout.write(say.replaceAll('{word}', word));
  process.exitCode = exit;
} else if (args[1] === 'box' && args.at(-1) === 'true') {
  const address = ['-C', join(root, 'project'), 'config', 'remote.sandbox-box.url', join(root, 'sandbox')];
  execFileSync('git', address);
} else {
  if (args.join(' ').includes('mktemp')) process.stdout.write('/tmp/made-' + process.pid + '-' + Date.now() + '\\n');
  process.exitCode = answers.otherExit;
}
`;

export function sandboxEntry(scene, name, more = {}) {
  const project = scene.at('project');
  return {
    name,
    agent: 'claude',
    mounts: [`${project}:/run/sandbox/source:ro`],
    workspaces: [project],
    effective_working_dir: '/home/agent/the project',
    ...more,
  };
}

export function answer(scene, { say = APPROVE, exit = 0, otherExit = 0, entry = {}, only = {}, others = [] } = {}) {
  const sandboxes = [sandboxEntry(scene, 'box'), sandboxEntry(scene, REVIEWER, entry), ...others];
  scene.write('answers.json', JSON.stringify({ say, exit, otherExit, sandboxes, only }));
  scene.write('reviewer-calls.jsonl', null);
}

export function useFakeReviewer(scene, given) {
  scene.write('fake reviewer.mjs', FAKE_SBX);
  scene.env.NOSLOP_SBX = JSON.stringify([process.execPath, scene.at('fake reviewer.mjs'), scene.root]);
  answer(scene, given);
  return scene;
}

export function reviewScene(t, given = {}) {
  const { reviewer = {}, attempts = 10, say = APPROVE, exit = 0, otherExit = 0, entry = {}, settings = {} } = given;
  const scene = sceneWithChecks(t, {
    ...settings,
    gatekeeper: { attempts, reviewer: { sandbox: REVIEWER, ...reviewer } },
  });
  useFakeReviewer(scene, { say, exit, otherExit, entry });
  const commit = scene.build(GOOD);
  return Object.assign(scene, { built: commit });
}

export function sbxRuns(scene) {
  try {
    const lines = readFileSync(scene.at('reviewer-calls.jsonl'), 'utf8').split('\n').filter(Boolean);
    return lines.map((line) => JSON.parse(line));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export const isAgent = ({ args }) => args.includes('claude') || args.includes('codex');
export const agentRuns = (scene) => sbxRuns(scene).filter(isAgent);
export const textOf = (runs) => runs.map(({ args, input }) => `${args.join(' ')}\n${input}`).join('\n');
export const folderOf = ({ args }) => args[args.indexOf('-w') + 1];

export const RESERVE = 'reserve-box';
export const NO_TOKENS = { say: 'You have reached your usage limit.\n', exit: 1 };

const boxOf = ({ args }) => args[args.indexOf('-w') + 2];
export const askedIn = (scene) => agentRuns(scene).map(boxOf);

export function reserveScene(t, first, more = {}) {
  const reserve = { sandbox: RESERVE, ...more.reserve };
  const scene = reviewScene(t, { attempts: 2, reviewer: { reserve } });
  answer(scene, { ...more.second, only: { [REVIEWER]: first }, others: [sandboxEntry(scene, RESERVE)] });
  return scene;
}
