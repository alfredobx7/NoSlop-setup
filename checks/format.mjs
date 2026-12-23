import { FORMAT_TOOLS } from './format-tools.mjs';
import { Repository } from './git.mjs';
import { run } from './process.mjs';
import { outputOf } from './results.mjs';
import { settingsFor } from './settings-for.mjs';

async function formatWith({ title, write }, folder) {
  const [program, args] = write(folder);
  const result = await run(program, args, { folder });
  console.log(`${title}: ${result.startError?.message ?? outputOf(result).trim()}`);
  return result.exitCode === 0;
}

try {
  const repository = new Repository(process.cwd());
  const names = settingsFor(repository, 'fast').tools.filter((name) => name in FORMAT_TOOLS);
  if (names.length === 0) {
    console.log('No formatter of ours is chosen in checks/settings.json. Use the one that the project has.');
  }
  for (const name of names) {
    if (!(await formatWith(FORMAT_TOOLS[name], repository.folder))) {
      process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
