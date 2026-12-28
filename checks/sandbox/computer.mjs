import { statSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../process.mjs';
import { findTool } from '../tool-places.mjs';

const stampOf = (path) => {
  const found = statSync(path, { throwIfNoEntry: false });
  return found ? `${found.size} ${found.mtimeMs}` : 'missing';
};

export function onThisComputer({ folder, files, inOwnCopy = (work) => work(folder) }, mostSeconds = 0) {
  const startTool = (tool, args, place) => {
    const [program, ...before] = findTool({ folder: place, files }, tool);
    return run(program, [...before, ...args], { folder: place });
  };
  return {
    run: (command) => run(command, [], { folder, shell: true, mostSeconds }),
    runProgram: ([program, ...args]) =>
      run(program === 'node' ? process.execPath : program, args, { folder, mostSeconds }),
    runTool: async (tool, args) =>
      tool.writesFiles ? inOwnCopy((copy) => startTool(tool, args, copy)) : startTool(tool, args, folder),
    send: async () => {},
    stamps: async (names) => names.map((file) => stampOf(join(folder, file))),
    close: async () => {},
  };
}
