import { startTests } from './programs.mjs';
import { whoseTurn } from './turn.mjs';

export function keepTestsOn(repository, start = startTests) {
  const startedHere = [];
  return {
    openTests: async (program) => {
      startedHere.push(await start(program));
    },
    closeTests: async () => {
      if (await whoseTurn(repository)) return;
      for (const stop of startedHere) await stop();
    },
  };
}
