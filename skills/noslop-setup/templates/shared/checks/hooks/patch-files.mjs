export function filesOfPatch(patch) {
  const file = /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/;
  const isMark = (line) => /^\*\*\* (?:(?:Begin|End) Patch|End of File)$/.test(line);
  const looksLikeMark = (line) =>
    /^\*\*\*|\*\*\* (?:\w+ File\b|Move to|Begin Patch|End Patch|End of File|Environment ID)/.test(line);
  const suspects = patch.split(/\r?\n/).filter((line) => !/^[+-]/.test(line) && looksLikeMark(line) && !isMark(line));
  return suspects.map((line) => file.exec(line)?.[1]);
}
