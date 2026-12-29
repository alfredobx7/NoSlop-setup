const HEREDOC = /<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n[ \t]*\2(?=\s|$)/g;
const HERE_STRING = /@(['"])\r?\n[\s\S]*?\n\1@/g;
const CONTINUED_LINE = /[\\`]\r?\n/g;
const PART =
  /(?<comment>(?<![^\s;|&])#(?=\s)[^\n]*)|(?<redirect>(?:(?<![^\s;|&(){}])\d+|&)?>>?(?:\||&(?=[\d-]))?)|(?<separator>&&|\|\||[;|&\n(){}]|\$\()|(?<space>[^\S\n]+)|"(?<path>[A-Za-z]:\\[^"\n]*)"|"(?<double>(?:\\"|`"|[^"])*)"|'(?<single>[^']*)'|(?<plain>\$(?!\()|[^\s;|&(){}"'$>]+|["'])/g;

const withoutTexts = (text) => text.replace(HEREDOC, '$3').replace(HERE_STRING, "''").replace(CONTINUED_LINE, ' ');

export function commandsIn(text) {
  const commands = [{ words: [], targets: [] }];
  let list = 'words';
  let isInWord = false;
  for (const { groups } of withoutTexts(text).matchAll(PART)) {
    const { redirect, separator, path, double, single, plain } = groups;
    const piece = path ?? double ?? single ?? plain;
    if (separator !== undefined) commands.push({ words: [], targets: [] });
    if (piece !== undefined) {
      const current = commands.at(-1)[list];
      current.push(isInWord ? current.pop() + piece : piece);
    }
    if (redirect !== undefined) list = 'targets';
    else if (separator !== undefined || (piece === undefined && isInWord)) list = 'words';
    isInWord = piece !== undefined;
  }
  return commands.filter(({ words, targets }) => words.length + targets.length > 0);
}
