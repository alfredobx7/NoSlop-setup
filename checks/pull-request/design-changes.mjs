const COMPONENT = /\.(jsx|tsx|vue|svelte|astro)$/;
const CHANGED_LINE = /^[+-](?![+-]{2} )(.*)$/gm;
const TAG = /(?<![\w)\]])<\/?[A-Za-z][\w.-]*(?=[\s/>]|$)/;
const LOOK = /\b(?:class|className|style|src|alt|placeholder|label|title|variant|size|color)\s*=\s*["'{]/;
const STYLE_LINE =
  /^\s*[a-z-][\w-]*\s*:(?!\s*(?:(?:readonly|string|number|boolean|unknown|any|null|undefined|void|never|true|false|Date|[A-Z]\w*(?=[.<[|\s;]))(?![\w-])|["'{[]))\s*[^=>]+;\s*$/;
const HANDLER = /\s*(?<![\w-])(?:on[A-Z]\w*|@[\w.:-]+|on:[\w|]+)=(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|"[^"]*")/g;
const TEXT_ON_SCREEN = /^\s*\p{L}[^;={}()[\]<>:]*\s[^;={}()[\]<>:]*$/u;
const CODE_WORD = /^\s*(?:import|export|return|const|let|case|default|else|type|interface|extends|async|await|throw)\b/;

function changesLook(line) {
  return (
    TAG.test(line) || LOOK.test(line) || STYLE_LINE.test(line) || (TEXT_ON_SCREEN.test(line) && !CODE_WORD.test(line))
  );
}

function hasNewLook(diff) {
  const looks = { '+': [], '-': [] };
  for (const [whole, line] of diff.matchAll(CHANGED_LINE)) {
    const withoutHandlers = line.replace(HANDLER, '').trim();
    if (changesLook(withoutHandlers)) {
      looks[whole[0]].push(withoutHandlers);
    }
  }
  return looks['+'].join('\n') !== looks['-'].join('\n');
}

export function fileWithNewDesign(repository, settings, base, head) {
  const range = `${base}...${head}`;
  const files = repository
    .git('diff', '--name-only', '--diff-filter=d', '-z', range)
    .split('\0')
    .filter((file) => file !== '' && settings.isVisible(file));
  const isNewDesign = (file) =>
    !COMPONENT.test(file) || hasNewLook(repository.git('diff', '--unified=0', '--no-ext-diff', range, '--', file));
  return files.find(isNewDesign) ?? null;
}
