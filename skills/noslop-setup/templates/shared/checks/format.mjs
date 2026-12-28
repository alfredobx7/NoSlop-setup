import { FORMAT_TOOLS } from './format-tools.mjs';
import { Repository } from './git.mjs';
import { outputOf } from './results.mjs';
import { onThisComputer } from './sandbox/computer.mjs';
import { settingsFor } from './settings-for.mjs';

async function formatWith({ title, write }, computer) {
  const result = await computer.runTool(...write);
  console.log(`${title}: ${result.startError?.message ?? outputOf(result).trim()}`);
  return result.exitCode === 0;
}

try {
  const repository = new Repository(process.cwd());
  const names = settingsFor(repository, 'fast').tools.filter((name) => name in FORMAT_TOOLS);
  if (names.length === 0) {
    console.log('No formatter of ours is chosen in checks/settings.json. Use the one that the project has.');
  }
  const computer = onThisComputer({ folder: repository.folder, files: repository.filesNow() });
  for (const name of names) {
    if (!(await formatWith(FORMAT_TOOLS[name], computer))) {
      process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
