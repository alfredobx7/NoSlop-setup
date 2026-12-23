import { runTool } from './tools.mjs';
import { isSplitProject } from './typescript.mjs';

export async function runTools(names, folder, inOwnCopy) {
  const writesFiles = (name) => name === 'typescript' && isSplitProject(folder);
  const start = (name) => (writesFiles(name) ? inOwnCopy((copy) => runTool(name, copy)) : runTool(name, folder));
  return new Map(await Promise.all(names.map(async (name) => [name, await start(name)])));
}
