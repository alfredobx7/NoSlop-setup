const HEREDOC = /<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n[ \t]*\2(?=\s|$)/g;
const HERE_STRING = /@(['"])\r?\n[\s\S]*?\n\1@/g;
const CONTINUED_LINE = /[\\`]\r?\n/g;
const PART =
  /(?<comment>(?<![^\s;|&])#(?=\s)[^\n]*)|(?<separator>&&|\|\||[;|&\n(){}]|\$\()|(?<space>[^\S\n]+)|"(?<path>[A-Za-z]:\\[^"\n]*)"|"(?<double>(?:\\"|`"|[^"])*)"|'(?<single>[^']*)'|(?<plain>\$(?!\()|[^\s;|&(){}"'$]+|["'])/g;

const withoutTexts = (text) =>
  text.replace(HEREDOC, '$3').replace(HERE_STRING, "''").replace(CONTINUED_LINE, ' ');

export function commandsIn(text) {
  const commands = [[]];
  let isInWord = false;
  for (const { groups } of withoutTexts(text).matchAll(PART)) {
    const { comment, separator, space, path, double, single, plain } = groups;
    if (separator !== undefined) {
      commands.push([]);
    } else if (space === undefined && comment === undefined) {
      const words = commands.at(-1);
      const piece = path ?? double ?? single ?? plain;
      words.push(isInWord ? words.pop() + piece : piece);
    }
    isInWord = [separator, space, comment].every((part) => part === undefined);
  }
  return commands.filter((words) => words.length > 0);
}
