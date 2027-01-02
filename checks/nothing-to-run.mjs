const PACKAGE_LIST = /(^|\/)package\.json$/i;
const NO_CODE = [
  /^(checks|\.claude|\.codex|\.agents)\//,
  /^\.(gitignore|gitattributes|mcp\.json)$/,
  /^(biome|tsconfig|pyrightconfig)\.json$/,
  /^(ruff\.toml|sgconfig\.yml|LICENSE)$/,
  /^(docs\/.+|[^/]+)\.md$/,
];

const isNoCode = (file) => NO_CODE.some((pattern) => pattern.test(file));

export const hasNothingToRun = ({ startsEmpty }, files) =>
  startsEmpty === true && files.every((file) => isNoCode(file) && !PACKAGE_LIST.test(file));
