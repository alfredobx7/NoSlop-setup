import { AGENT_FOLDERS } from '../../templates/shared/checks/settings.mjs';

const NOT_CODE =
  /(^|\/)(LICEN[CS]E|NOTICE|README|AUTHORS|CODEOWNERS)[^/]*$|(^|\/)\.(git|editor)[^/]*$|\.(md|mdx|txt|rst|png|jpe?g|gif|svg|webp|ico|pdf)$/i;
const OTHER_AGENT_FOLDERS = /^\.codex\//;
const CHECKS = 'checks/settings.json';

const isCode = (file) => !NOT_CODE.test(file) && !AGENT_FOLDERS.test(file) && !OTHER_AGENT_FOLDERS.test(file);

export function findPath(files) {
  if (files.includes(CHECKS)) {
    return 'update';
  }
  return files.some(isCode) ? 'existing' : 'new';
}
