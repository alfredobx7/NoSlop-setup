import { checkFiles } from '../project-files.mjs';
import { olderFilesOf } from './fingerprints.mjs';

export const CHECKS = 'checks';
const FOLDERS = ['shared', 'web', 'typescript', 'python'];

export const filesInChecks = (isThere, tools) =>
  checkFiles(isThere, tools).map(({ file, text }) => ({ file: file.slice(`${CHECKS}/`.length), text }));

export const olderChecks = () => olderFilesOf(...FOLDERS.map((folder) => `templates/${folder}/${CHECKS}/`));
