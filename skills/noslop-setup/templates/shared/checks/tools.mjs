import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { run } from './process.mjs';
import { packageFolder, privateToolsIfAny } from './tool-places.mjs';
import { checkArguments, readFindings } from './typescript.mjs';

const SUFFIX = process.platform === 'win32' ? '.exe' : '';
const SCRIPTS = process.platform === 'win32' ? 'Scripts' : 'bin';

function pythonTool(project, name) {
  const places = [join('.tools', name, 'bin'), join('.venv', SCRIPTS), join('venv', SCRIPTS)];
  return (
    [...places.map((place) => join(project, place)), ...privateToolsIfAny().map((folder) => join(folder, name, 'bin'))]
      .map((place) => join(place, name + SUFFIX))
      .find(existsSync) ?? name
  );
}

function parseJson(text) {
  const start = text.search(/[[{]/);
  if (start < 0) {
    throw new Error('it gave no result');
  }
  return JSON.parse(text.slice(start));
}

const nodeTool = (project, name, script, ...args) => [
  process.execPath,
  [join(packageFolder(project, name), ...script), ...args],
];

const TOOLS = {
  biome: {
    title: 'Biome',
    command: (project) =>
      nodeTool(project, '@biomejs/biome', ['bin', 'biome'], 'lint', '--reporter=json', '--max-diagnostics=none', '.'),
    read: ({ stdout }) => {
      const { diagnostics } = parseJson(stdout);
      const broken = diagnostics.find(
        ({ category, severity }) =>
          ['error', 'fatal'].includes(severity) && /^(configuration|deserialize|plugin\/load)/.test(category ?? ''),
      );
      if (broken) {
        throw new Error(broken.message);
      }
      return diagnostics
        .filter(({ category }) => !/^(configuration|deserialize)/.test(category ?? ''))
        .map(({ location, category, message, severity }) => ({
          file: location?.path,
          line: location?.start?.line,
          rule: category,
          message,
          stops: severity === 'error',
        }));
    },
  },
  'ast-grep': {
    title: 'ast-grep',
    command: (project) => [
      join(packageFolder(project, '@ast-grep/cli'), `ast-grep${SUFFIX}`),
      [
        'scan',
        '--json=compact',
        '--off=unused-suppression',
        ...['hidden', 'dot', 'exclude', 'global', 'parent', 'vcs'].flatMap((kind) => ['--no-ignore', kind]),
        '.',
      ],
    ],
    read: ({ stdout }) =>
      parseJson(stdout).map(({ file, range, ruleId, message, severity }) => ({
        file,
        line: range.start.line + 1,
        rule: ruleId,
        message,
        stops: severity === 'error',
      })),
  },
  typescript: {
    title: 'TypeScript',
    command: (project) =>
      nodeTool(project, 'typescript', ['bin', 'tsc'], ...checkArguments(project), '--pretty', 'false'),
    read: (result, _options, runAgain) => readFindings(result, runAgain),
  },
  pyright: {
    title: 'Pyright',
    command: (project) => nodeTool(project, 'pyright', ['index.js'], '--outputjson'),
    read: ({ stdout }) =>
      parseJson(stdout).generalDiagnostics.map(({ file, range, rule, message, severity }) => ({
        file,
        line: (range?.start.line ?? 0) + 1,
        rule: rule ?? 'syntax',
        message,
        stops: severity === 'error',
      })),
  },
  ruff: {
    title: 'Ruff',
    command: (project) => [
      pythonTool(project, 'ruff'),
      ['check', '--ignore-noqa', '--no-respect-gitignore', '--no-cache', '--output-format', 'json', '.'],
    ],
    read: ({ stdout }) =>
      parseJson(stdout).map(({ filename, location, code, message }) => ({
        file: filename,
        line: location?.row,
        rule: code ?? 'syntax',
        message,
        stops: true,
      })),
  },
  gitleaks: {
    title: 'gitleaks',
    command: (_project, { scope = ['dir', '.'], settings = 'gitleaks.toml' }) => [
      'gitleaks',
      [
        ...scope,
        '--config',
        settings,
        '--no-banner',
        '--redact',
        '--ignore-gitleaks-allow',
        '--report-format',
        'json',
        '--report-path',
        '-',
      ],
    ],
    read: ({ stdout, stderr }, { mustScan = false }) => {
      const trouble = stderr
        .split('\n')
        .find((line) => /\b(ERR|FTL)\b/.test(line) || (mustScan && /\b0 commits scanned/.test(line)));
      if (trouble) {
        throw new Error(trouble.trim());
      }
      return parseJson(stdout).map(({ File, StartLine, EndLine, RuleID, Description, Commit }) => ({
        file: File,
        commit: Commit,
        line: StartLine,
        lastLine: EndLine,
        rule: RuleID,
        message: Description,
        stops: true,
      }));
    },
  },
};

export const toolTitle = (name) => TOOLS[name].title;

const normalizeFile = (project, file) =>
  file ? relative(project, resolve(project, file)).replaceAll('\\', '/') : '(project)';

function lineReader(project) {
  const files = new Map();
  return (file, line) => {
    if (!files.has(file)) {
      const path = join(project, file);
      files.set(file, existsSync(path) && file !== '(project)' ? readFileSync(path, 'utf8').split(/\r?\n/) : []);
    }
    return files.get(file)[line - 1]?.trim() ?? '';
  };
}

export async function runTool(name, project, options = {}) {
  const tool = TOOLS[name];
  let result = { command: tool.title, exitCode: null, seconds: 0, stdout: '', stderr: '' };
  try {
    if (options.problem) {
      throw new Error(options.problem);
    }
    const [command, args] = tool.command(project, options);
    result = await run(command, args, { folder: project });
    if (result.startError) {
      throw new Error(result.startError.code === 'ENOENT' ? 'it is not installed' : result.startError.message);
    }
    const codeOf = lineReader(project);
    const runAgain = (extra) => run(command, [...args, ...extra], { folder: project });
    const findings = (await tool.read(result, options, runAgain)).map((finding) => {
      const file = normalizeFile(project, finding.file);
      return { ...finding, file, code: name === 'gitleaks' ? '' : codeOf(file, finding.line) };
    });
    return { ...result, findings, problem: null };
  } catch (error) {
    return { ...result, findings: [], problem: `${tool.title} could not check the project: ${error.message}` };
  }
}
