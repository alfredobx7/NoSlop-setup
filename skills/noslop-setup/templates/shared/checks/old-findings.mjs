import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withCopyOf } from './code-copy.mjs';
import { copyFiles, readJson, writeWhole } from './files.mjs';
import { withoutCode } from './findings.mjs';
import { runTools } from './run-tools.mjs';
import { withCommands } from './sandbox/commands.mjs';

const TOOL_SETTINGS = [
  'biome.json',
  'biome.jsonc',
  '.biome.json',
  '.biome.jsonc',
  '.ruff.toml',
  'pyproject.toml',
  'sgconfig.yml',
  'tsconfig.json',
  'pyrightconfig.json',
  'ruff.toml',
  'gitleaks.toml',
  'checks',
];
const LOCK_FILES = [
  'package.json',
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'uv.lock',
  'requirements.txt',
];

const filesIn = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath ?? entry.path, entry.name))
    .sort();

function settingsFingerprint(folder) {
  const hash = createHash('sha256');
  const paths = [...TOOL_SETTINGS, ...LOCK_FILES].map((name) => join(folder, name)).filter(existsSync);
  for (const path of paths.flatMap((name) => (name === join(folder, 'checks') ? filesIn(name) : [name]))) {
    hash.update(path.slice(folder.length)).update(readFileSync(path));
  }
  return hash.digest('hex');
}

export async function oldFindings({ repository, settings: chosen, folder, files, base }, tools) {
  if (!base) {
    return new Map();
  }
  const settings = settingsFingerprint(folder);
  const cacheFile = (tool) =>
    join(
      repository.commonFolder,
      'noslop',
      'old-findings',
      `${createHash('sha256')
        .update(`${tool}\n${repository.treeOf(base)}\n${settings}\n${JSON.stringify(chosen.sandbox)}`)
        .digest('hex')}.json`,
    );
  const found = new Map(
    tools.map((tool) => [tool, readJson(cacheFile(tool))]).filter(([, findings]) => Array.isArray(findings)),
  );
  const missing = tools.filter((tool) => !found.has(tool));
  if (missing.length > 0) {
    const withOldCode = (work) =>
      withCopyOf(repository, base, chosen.alsoCopy, (copy) => {
        copyFiles(folder, copy, TOOL_SETTINGS);
        return work(copy);
      });
    const { mainFolder } = repository;
    const old = {
      files: repository.filesIn(base),
      packagesFrom: { folder, files },
      mainFolder,
      inOwnCopy: withOldCode,
    };
    const results = await withOldCode((copy) =>
      withCommands(chosen, { folder: copy, ...old }, (place) => runTools(missing, copy, place)),
    );
    for (const [tool, { findings, problem }] of results) {
      if (!problem) {
        found.set(tool, withoutCode(findings));
        writeWhole(cacheFile(tool), JSON.stringify(found.get(tool)));
      }
    }
  }
  return found;
}
