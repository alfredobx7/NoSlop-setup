const KEEPS_THE_PROJECT_OUT = 'NoDefaultCurrentDirectoryInExePath';
const IS_SET_BY_THE_USER = process.env[KEEPS_THE_PROJECT_OUT] !== undefined;

process.env[KEEPS_THE_PROJECT_OUT] = '1';

export function asTheUserHadIt(environment) {
  const isKept = (entry) => IS_SET_BY_THE_USER || entry[0] !== KEEPS_THE_PROJECT_OUT;
  return Object.fromEntries(Object.entries(environment).filter(isKept));
}
