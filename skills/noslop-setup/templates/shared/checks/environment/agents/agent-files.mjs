import { existsSync, readdirSync } from 'node:fs';
import { shorten } from '../tools/tool-settings.mjs';
import { asObject } from '../text-files.mjs';
import { detail, failedRow, group, nothing, ON, plural, row } from '../rows.mjs';

const INSTRUCTIONS = /(^|\/)(AGENTS|CLAUDE|GEMINI)(\.local)?\.md$/;
const SKILL_FOLDERS = ['.claude', '.agents', '.codex', '.cursor', '.gemini', '.grok', '.opencode'].map(
  (folder) => `${folder}/skills`,
);
const SERVERS = '.mcp.json';
const LOCAL_INSTRUCTIONS = 'CLAUDE.local.md';

function instructionRow(project, file) {
  try {
    const text = project.read(file);
    return row(file, ON, {
      summary: plural(text.trimEnd().split('\n').length, 'line'),
      source: file,
      details: [detail('The whole file', shorten(text))],
    });
  } catch (error) {
    return failedRow(file, error);
  }
}

function instructionRows(project) {
  const local = existsSync(project.pathOf(LOCAL_INSTRUCTIONS)) ? [LOCAL_INSTRUCTIONS] : [];
  const files = [...new Set([...project.files().filter((file) => INSTRUCTIONS.test(file)), ...local])];
  return files.length > 0
    ? files.map((file) => instructionRow(project, file))
    : [nothing('No instructions', 'There is no AGENTS.md, CLAUDE.md or GEMINI.md')];
}

function skillRows(project) {
  const skills = new Map();
  for (const folder of SKILL_FOLDERS.filter((place) => existsSync(project.pathOf(place)))) {
    for (const name of readdirSync(project.pathOf(folder))) {
      if (existsSync(project.pathOf(folder, name, 'SKILL.md'))) {
        skills.set(name, [...(skills.get(name) ?? []), `${folder}/${name}`]);
      }
    }
  }
  return skills.size > 0
    ? [...skills].map(([name, places]) =>
        row(name, ON, { summary: `In ${places.join(' and ')}`, source: places.join('\n') }),
      )
    : [nothing('No skills', 'The project has no skills for agents')];
}

function serverRows(project) {
  const servers = Object.keys(asObject(asObject(project.readObject(SERVERS)).mcpServers));
  return servers.length > 0
    ? servers.map((name) => row(name, ON, { summary: `Set up in ${SERVERS}`, source: SERVERS }))
    : [nothing('No MCP servers', `None in ${SERVERS}`)];
}

export const agentFileGroups = ({ project }) => [
  group('Instructions for agents', 'files that an agent reads by itself', () => instructionRows(project)),
  group('Skills in the project', 'skills in your home folder are not shown', () => skillRows(project)),
  group(
    'MCP servers in the project',
    'only the names, because the settings can hold secrets. Servers in your home folder are not shown',
    () => serverRows(project),
  ),
];
