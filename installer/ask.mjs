import { createInterface } from 'node:readline';

export function ask(question, answers, { input = process.stdin, output = process.stdout, whenClosed }) {
  const lines = createInterface({ input, output });
  const choices = answers.map(({ text }, index) => `  ${index + 1}. ${text}`).join('\n');
  output.write(`\n${question}\n${choices}\n`);
  lines.setPrompt(`Choose 1-${answers.length}, or press Enter for 1: `);
  return new Promise((resolve) => {
    let answer = whenClosed;
    lines.on('line', (line) => {
      const chosen = answers[line.trim() === '' ? 0 : Number(line) - 1];
      if (chosen) {
        answer = chosen.name;
        lines.close();
      } else {
        lines.prompt();
      }
    });
    lines.on('close', () => resolve(answer));
    lines.prompt();
  });
}
