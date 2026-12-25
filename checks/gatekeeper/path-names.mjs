const RESERVED_ON_WINDOWS = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[0-9¹²³]) *(\.|$)/i;
const FORBIDDEN_CHARACTER = /[<>:"|?*\\\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const SHORT_NAME = /~\d/;
const ENDS_WITH_DOT_OR_SPACE = /[. ]$/;
const LOOKS_LIKE_AN_OPTION = /^-/;

const isDangerousName = (name) =>
  ['', '.git'].includes(name.toLowerCase()) ||
  [RESERVED_ON_WINDOWS, FORBIDDEN_CHARACTER, SHORT_NAME, ENDS_WITH_DOT_OR_SPACE, LOOKS_LIKE_AN_OPTION].some((pattern) =>
    pattern.test(name),
  );

export const isDangerousPath = (path) => path.split('/').some(isDangerousName);

export const nameOnWindows = (path) => path.normalize('NFC').toUpperCase().toLowerCase();
