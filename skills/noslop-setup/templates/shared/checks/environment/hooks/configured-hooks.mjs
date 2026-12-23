import { asObject, isObject } from '../text-files.mjs';

const hasHandlers = (entry) => Array.isArray(entry?.hooks);

export function hooksInMap(map, { source, stopped = null, plugin = null, isFlat = false }) {
  return Object.entries(asObject(map)).flatMap(([event, entries]) => {
    if (!Array.isArray(entries) || !entries.every(isObject)) {
      return [{ event, source, stopped, plugin, handler: null, command: '' }];
    }
    return entries.flatMap((entry) =>
      (hasHandlers(entry) ? entry.hooks : [isFlat ? entry : null]).map((handler) => ({
        event,
        source,
        stopped,
        plugin,
        matcher: typeof entry.matcher === 'string' ? entry.matcher : '',
        handler: isObject(handler) ? handler : null,
        command: String(asObject(handler).command ?? ''),
      })),
    );
  });
}

export function readHookFile(project, path, parse) {
  const source = project.nameOf(path);
  try {
    const value = project.readObject(path, parse);
    return { source, isThere: value !== null, value: value ?? {}, problem: null };
  } catch ({ message }) {
    return { source, isThere: true, value: {}, problem: `${source} could not be read: ${message}` };
  }
}

export function readUserFile(project, path, ownFiles, parse) {
  const file = readHookFile(project, path, parse);
  const isSameFile = ownFiles.some(({ source }) => source === file.source);
  return isSameFile ? { ...file, isThere: false, value: {}, problem: null } : file;
}

export const hooksInFile = ({ source, value }, stopped, isFlat) => hooksInMap(value.hooks, { source, stopped, isFlat });
