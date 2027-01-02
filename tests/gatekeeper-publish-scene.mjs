import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { whatIsLeft } from './gatekeeper-checks-scene.mjs';
import { reviewScene } from './gatekeeper-reviewer-scene.mjs';
import { BRANCH } from './gatekeeper-scene.mjs';

export const MESSAGE = "Change the answer\n\n## What's new\n\nThe answer is 2.\n\n## Why\n\nIt was wrong.\n";
export const PULL_REQUEST = 'https://github.com/someone/project/pull/7';
export const ISSUE = 'https://github.com/someone/project/issues/8';
export const ONLY_A_PERSON = /only (a person|the user) merges/i;

const ADDRESS = 'https://github.com/someone/project.git';
const FAKE_GH = `
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const [root, ...args] = process.argv.slice(2);
appendFileSync(join(root, 'gh.jsonl'), JSON.stringify(args) + '\\n');
const has = (name) => existsSync(join(root, name));
if (args[0] === 'auth') process.exitCode = has('no-gh') ? 1 : 0;
if (args[0] === 'issue') {
  if (has('no-issues')) {
    console.error('the project has disabled issues');
    process.exitCode = 1;
  } else if (args[1] === 'list') console.log(has('issues.json') ? readFileSync(join(root, 'issues.json'), 'utf8') : '[]');
  else if (args[1] === 'create') console.log('${ISSUE}');
} else if (args[1] === 'create') {
  if (has('gh-fails')) {
    console.error(readFileSync(join(root, 'gh-fails'), 'utf8'));
    process.exitCode = 1;
  } else console.log('${PULL_REQUEST}');
}
`;

export function setMessage(scene, message) {
  scene.git('sandbox', ['commit', '--quiet', '--amend', '--cleanup=verbatim', '--file=-'], message);
  scene.built = scene.git('sandbox', ['rev-parse', 'HEAD']);
}

export function putOnGitHub(scene) {
  const origin = scene.at('origin').replaceAll('\\', '/');
  const config = readFileSync(scene.at('.gitconfig'), 'utf8');
  scene.write('.gitconfig', `${config}[url "${origin}"]\ninsteadOf = ${ADDRESS}\n`);
  scene.git('project', ['config', 'remote.origin.url', ADDRESS]);
  scene.write('fake gh.mjs', FAKE_GH);
  scene.env.NOSLOP_GH = JSON.stringify([process.execPath, scene.at('fake gh.mjs'), scene.root]);
  return scene;
}

export function publishScene(t, given) {
  const scene = putOnGitHub(reviewScene(t, given));
  setMessage(scene, MESSAGE);
  return scene;
}

export function refuseEveryPush(scene, words = 'no room here') {
  scene.write('origin/.git/hooks/pre-receive', `#!/bin/sh\necho "${words}" >&2\nexit 1\n`);
  chmodSync(scene.at('origin', '.git', 'hooks', 'pre-receive'), 0o755);
}

export const onOrigin = (scene) => scene.git('origin', ['for-each-ref', '--format=%(refname) %(objectname)']);

export function branchOnOrigin(scene, branch = BRANCH) {
  return scene.git('origin', ['for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`]);
}

export function hasApproval(scene) {
  const tree = scene.git('sandbox', ['rev-parse', `${scene.built}^{tree}`]);
  return existsSync(scene.at('project', '.git', 'noslop', 'reviews', `${tree}.json`));
}

export function ghCalls(scene) {
  return existsSync(scene.at('gh.jsonl')) ? readFileSync(scene.at('gh.jsonl'), 'utf8') : '';
}

export const before = (scene) => ({ origin: onOrigin(scene), here: whatIsLeft(scene) });
