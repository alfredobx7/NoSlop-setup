import { runTool } from './tools.mjs';

export const runTools = async (names, folder, place) =>
  new Map(await Promise.all(names.map(async (name) => [name, await runTool(name, folder, { place })])));
