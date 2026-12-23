import { changeTexts, hideSecretsInText } from '../hide-in-text.mjs';

const BETWEEN = '\n#\n';
const SECRET_PLACES = [
  /(:\/\/[^\s/:@"']*:)[^\s/@"']+(?=@)/g,
  /(:\/\/)(?!git@)[^\s/:@"']+(?=@)/g,
  /((?<=[^\s(])[?&][^=\s&?"']{0,64}(?:token|key|secret|password|auth(?!ors?(?![a-z]))|sig)[^=\s&?"']{0,64}=)(?!\\)[^\s&"'#]+/gi,
  /((?<![\w-])--?[\w-]{0,64}(?:password|passwd|passphrase|token|secret|api-?key)(?:[ \t]+|=))(?!-)("[^"]*"|'[^']*'|\S+)/gi,
  /((?<![A-Z\d_])[A-Z\d_]{0,64}(?:TOKEN(?!S|IZ)|SECRET|PASSWORD|PASSWD|PASSPHRASE|_PASS(?!ED(?![A-Z]))|API_?KEY)[A-Z\d_]{0,64}[ \t]{0,8}=(?!=)[ \t]{0,8})(?!\$|\\+[a-z])(\\"[^"]*"|"[^"]*"|'[^']*'|[^\s"']+)/gi,
  /(\b(?:Authorization|(?:x-)?api-?key):[ \t]*(?:\w+[ \t]+)?)(?!\$|\w+[ \t]+\$)[^\s"']+/gi,
  /((?<![\w-])-u[ \t]+["']?(?!\d+:\d+(?:[\s"']|$))[^\s:"']{1,64}:)[^\s"']+/g,
];

function differentTexts(value) {
  const texts = new Set();
  changeTexts(value, (text) => texts.add(text));
  return [...texts];
}

export const withoutPasswords = (text) =>
  SECRET_PLACES.reduce((clean, place) => clean.replace(place, '$1(hidden)'), text);

export async function withoutSecrets(repository, found) {
  const sections = changeTexts(found, withoutPasswords);
  const texts = differentTexts(sections);
  const short = texts.filter((text) => !text.includes('\n'));
  const long = texts.filter((text) => text.includes('\n'));
  try {
    const { value, problem } = await hideSecretsInText(repository, { short: short.join(BETWEEN), long });
    const clean = new Map([
      ...value.short.split('\n').flatMap((text, index) => (index % 2 === 0 ? [[short[index / 2], text]] : [])),
      ...value.long.map((text, index) => [long[index], text]),
    ]);
    return { sections: changeTexts(sections, (text) => clean.get(text) ?? text), problem };
  } catch ({ message }) {
    return { sections, problem: message };
  }
}
