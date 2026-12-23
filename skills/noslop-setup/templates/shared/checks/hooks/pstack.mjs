import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readJson, writeWhole } from '../files.mjs';

const SKILL = join('.claude', 'skills', 'poteto-mode', 'SKILL.md');
const SETTINGS = join('.claude', 'settings.json');
const MAIN_AGENT = 'main';

export const isSkillFile = (path) => /[\\/]poteto-mode[\\/]SKILL\.md$/i.test(path ?? '');

export class Session {
  constructor(repository, id) {
    this.repository = repository;
    this.file = join(repository.commonFolder, 'noslop', 'sessions', `${id.replace(/[^\w-]/g, '_')}.json`);
  }

  get state() {
    return { readBy: [], startedAt: {}, ...readJson(this.file) };
  }

  change(changes) {
    writeWhole(this.file, `${JSON.stringify({ ...this.state, ...changes })}\n`);
  }

  rememberStart({ folder }, commit) {
    if (!(folder in this.state.startedAt)) {
      this.change({ startedAt: { ...this.state.startedAt, [folder]: commit ?? 'no commit' } });
    }
  }

  markRead(agent = MAIN_AGENT) {
    this.change({ readBy: [...new Set([...this.state.readBy, agent])] });
  }

  hasRead(agent = MAIN_AGENT) {
    return this.state.readBy.includes(MAIN_AGENT) || this.state.readBy.includes(agent);
  }
}

export const findSkill = (repository) =>
  [repository.folder, repository.mainFolder, homedir()].map((folder) => join(folder, SKILL)).find(existsSync) ?? null;

export const adviceToRead = (skill) =>
  `Read ${skill} in full with the Read tool, without offset or limit, and follow it.`;

export function gateIsOn(repository) {
  const path = join(repository.folder, SETTINGS);
  return existsSync(path) && readFileSync(path, 'utf8').includes('claude-hook.mjs');
}

export function missingPstack(repository) {
  const id = process.env.CLAUDE_CODE_SESSION_ID;
  const skill = findSkill(repository);
  if (!id || !skill || !gateIsOn(repository) || new Session(repository, id).state.readBy.length > 0) {
    return null;
  }
  return `pstack has not been read in this session, so there can be no receipt. ${adviceToRead(skill)} Then go through the change again with it in mind, and run the check.`;
}
