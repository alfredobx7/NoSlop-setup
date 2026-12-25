import { isObject, Unreadable } from '../text-files.mjs';

function checked(value, isRight, wanted) {
  if (!isRight) {
    throw new Unreadable(`it has something else where this page looks for ${wanted}`);
  }
  return value;
}

export const objectIn = (value) => checked(value ?? {}, isObject(value ?? {}), 'names with values');
export const listIn = (value) => checked(value ?? [], Array.isArray(value ?? []), 'a list');
export const objectsIn = (value) => listIn(value).map(objectIn);
export const textIn = (value) => checked(value, typeof value === 'string', 'text');
export const firstLine = (text) => text.trim().split('\n')[0];
