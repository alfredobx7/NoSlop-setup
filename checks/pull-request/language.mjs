const COMMON_WORDS = {
  English: 'the and is are was that this with for from not you can now when it has have been every one of to in a',
  Swedish: 'och att det som är för inte med till av på ett kan när har från nu eller alla ska utan sig',
  Danish: 'og det som er ikke med til af på kan når har fra nu eller alle skal uden sig',
  German: 'und das ist nicht mit für von auf ein eine wird werden auch wenn oder jetzt dem wir',
  French: 'le les est une dans que qui pas avec sur ce cette sont ou maintenant au',
  Spanish: 'es una para que por como más pero ahora cuando esta este',
  Portuguese: 'é uma para que por não da como mais mas agora quando são esta este ao',
  Italian: 'il gli le è una che della come più ora quando sono questa questo',
  Dutch: 'het een niet voor dat wordt worden ook als nu zijn naar',
  Finnish: 'ja ei että kun nyt mutta joka ovat myös kaikki ennen ilman sekä voi',
  Polish: 'nie jest się że jak ale teraz gdy lub są dla przez oraz tylko',
};
const LISTS = Object.entries(COMMON_WORDS).map(([name, words]) => ({ name, words: new Set(words.split(' ')) }));
const LETTERS = /\p{L}/gu;
const OTHER_ALPHABET = /[^\p{Script=Latin}\P{L}]/gu;
const FEWEST_WORDS = 2;
const NOT_PROSE = /```[\s\S]*?```|`[^`\n]*`|https?:\/\/\S+|\b[A-Z]{2,}\b/g;

const countOf = (text, pattern) => text.match(pattern)?.length ?? 0;

export function otherLanguageIn(text) {
  const prose = text.replace(NOT_PROSE, ' ');
  if (countOf(prose, OTHER_ALPHABET) * 2 > countOf(prose, LETTERS)) {
    return 'another alphabet';
  }
  const written = [...new Set(prose.toLowerCase().match(/\p{L}+/gu))];
  const [english, ...others] = LISTS.map(({ name, words }) => ({
    name,
    found: written.filter((word) => words.has(word)).length,
  }));
  const [most] = others.sort((a, b) => b.found - a.found);
  return most.found >= FEWEST_WORDS && most.found > english.found ? most.name : null;
}
