import {
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import {
  isInside,
  nameOfDrive,
  nearestThatExists,
  neededFor,
  rootOfDrive,
  whereItLeads,
  withParents,
} from './real-places.mjs';

const LINKS_TO_FILES_NEED_ADMIN = process.platform === 'win32';
const CAN_BE_STARTED = 0o111;

export const copyFile = (from, to) => copyFileSync(from, to, constants.COPYFILE_FICLONE);
export const linkToFolder = (folder, to) => symlinkSync(folder, to, 'junction');

export function separateCopy(project, copy, { filesInGit = null, outside = join(copy, '.noslop-outside') } = {}) {
  const projectRoot = realpathSync.native(project);
  const copies = new Map([[projectRoot, copy]]);
  const isCopied = new Set();
  const inGit = filesInGit && new Set(filesInGit.flatMap((file) => withParents(join(projectRoot, file))));

  const sourceOf = (target) => withParents(target).find((folder) => copies.has(folder));
  const placeIn = (source, target) => join(copies.get(source), relative(source, target));
  const comesWithTheCommit = (source, target) => source === projectRoot && (inGit === null || inGit.has(target));

  const isDone = (target) => withParents(target).some((folder) => isCopied.has(folder));

  const makeFolderFor = (to) => {
    const parent = realpathSync.native(nearestThatExists(dirname(to)));
    const places = [copy, outside].map(whereItLeads).filter(Boolean);
    if (!places.some((place) => isInside(place, parent))) {
      throw new Error(
        `${relative(copy, to)} leads out of the copy, through a link that is saved in git. Remove the link.`,
      );
    }
    mkdirSync(dirname(to), { recursive: true });
  };

  const addSource = (target) => {
    const root = rootOfDrive(target);
    copies.set(root, join(outside, nameOfDrive(root)));
    mkdirSync(copies.get(root), { recursive: true });
    return root;
  };

  const bringAlong = (target) => {
    const source = sourceOf(target) ?? addSource(target);
    for (const needed of neededFor({ root: source, project: projectRoot }, target)) {
      if (!isDone(needed) && !comesWithTheCommit(source, needed)) {
        makeFolderFor(placeIn(source, needed));
        copyPath(needed, placeIn(source, needed));
      }
    }
    return placeIn(source, target);
  };

  const linkToFile = (target, to) => {
    const isInCopy = isInside(projectRoot, target) || isDone(target);
    const isProgramOutside = !isInCopy && (statSync(target).mode & CAN_BE_STARTED) !== 0;
    if (LINKS_TO_FILES_NEED_ADMIN || (!isInCopy && !isProgramOutside)) {
      copyFile(target, to);
    } else {
      symlinkSync(isInCopy ? bringAlong(target) : target, to);
    }
  };

  const copyLink = (from, to) => {
    const target = whereItLeads(from);
    if (target === null) {
      return;
    }
    if (statSync(target).isDirectory()) {
      linkToFolder(bringAlong(target), to);
    } else {
      linkToFile(target, to);
    }
  };

  const copyFolder = (from, to) => {
    mkdirSync(to, { recursive: true });
    for (const { name } of readdirSync(from, { withFileTypes: true })) {
      copyPath(join(from, name), join(to, name));
    }
  };

  const copyPath = (from, to) => {
    const found = lstatSync(from, { throwIfNoEntry: false });
    if (!found || isCopied.has(from)) {
      return;
    }
    isCopied.add(from);
    if (found.isSymbolicLink() || lstatSync(to, { throwIfNoEntry: false })?.isSymbolicLink()) {
      rmSync(to, { recursive: true, force: true });
    }
    if (found.isSymbolicLink()) {
      copyLink(from, to);
    } else if (found.isDirectory()) {
      copyFolder(from, to);
    } else if (found.isFile()) {
      copyFile(from, to);
    }
  };

  return (file) => {
    makeFolderFor(join(copy, file));
    copyPath(join(projectRoot, file), join(copy, file.replaceAll('/', sep)));
  };
}
