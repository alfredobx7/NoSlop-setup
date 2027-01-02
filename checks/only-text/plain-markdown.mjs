const SAFE_TAG =
  /<\/?(?:p|img|br|a|div|h[1-6]|picture|source|details|summary|b|strong|em|i|sub|sup|kbd|table|thead|tbody|tr|td|th|ul|ol|li|hr|center|span|blockquote)(?: +(?:align|width|height|alt|title|media)="[\w .,:;!?%()/-]*"| +(?:src|href|srcset)="(?![^"]*(?:\.\.|\/\.\w))(?:https?:\/\/|\.?\/|#)?[\w./?=&%#+~@,-]*")* *\/?>/g;
const SAFE_LINK = /<https?:\/\/[\w./?&%#+~,-]*>/g;
const SAFE_COMMENT = /<!--[ \w.,-]*-->/g;
const LANGUAGE =
  '(?:js|jsx|mjs|ts|tsx|json|jsonc|yaml|yml|toml|ini|sh|bash|shell|zsh|console|powershell|ps1|cmd|bat|text|txt|plaintext|html|css|scss|md|markdown|python|py|go|rust|java|kotlin|swift|c|cpp|csharp|cs|php|ruby|rb|sql|diff|xml|dockerfile|docker|graphql|http)?';
const FENCE = new RegExp(`(^|\\n\\n)\`\`\`${LANGUAGE}\\n(?:(?![ \\t]*\`\`\`).*\\n)*\`\`\`(?=\\n\\n|\\n?$)`, 'g');
const PLACE_OF_SAFE_PART = '\u0001';
const PICTURE_SIGN = /(\p{Extended_Pictographic})\ufe0f/gu;

const ADDRESS = /\]\s*[(:]\s*<?\s*([^\s)>]*)/g;
const HIDDEN_NAME = /(^|\/)\.(?!\.?\/)/;
const FOLDER_ABOVE = /(^|\/)\.\.\//;
const DOCUMENT = /\.(md|markdown)(#[\w-]*)?$/i;

const NEVER = [
  /^(---|\+\+\+|;;;)/,
  /\{\{|\{%|\{!|\{#|<%|<<<|-8<-|<!--\s*@|&#|!!! *include|\[!include|!\[\[/i,
  /&(?!(?:amp|lt|gt|quot|nbsp|copy);)\w+;/,
  /%(?!20)[0-9a-f]{2}/i,
  /javascript|vbscript/i,
  /[\]:][\s(<]*(data|file):/i,
  /[^\P{C}\n\t]|\p{Default_Ignorable_Code_Point}|\ufffd/u,
];
const NEVER_OUTSIDE_CODE = [
  /<(?![\d\s=-])/,
  /[{}]/,
  /^[ \t]*(import|export)\b/m,
  /```|~~~/,
  /^[ \t]*(:::|!!!|\?\?\?|@)/m,
];

const isSafeAddress = ([, address]) =>
  !HIDDEN_NAME.test(address) && (!FOLDER_ABOVE.test(address) || DOCUMENT.test(address));

export function isPlainMarkdown(given) {
  const text = given.replaceAll('\r\n', '\n').replace(PICTURE_SIGN, '$1');
  if (NEVER.some((pattern) => pattern.test(text))) return false;
  const outsideCode = text
    .replace(FENCE, '$1')
    .replace(SAFE_TAG, PLACE_OF_SAFE_PART)
    .replace(SAFE_LINK, PLACE_OF_SAFE_PART)
    .replace(SAFE_COMMENT, PLACE_OF_SAFE_PART);
  if (![...outsideCode.matchAll(ADDRESS)].every(isSafeAddress)) return false;
  return !NEVER_OUTSIDE_CODE.some((pattern) => pattern.test(outsideCode));
}
