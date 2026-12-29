import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { BIOME, FORMAT_TOOLS } from './format-tools.mjs';
import { programOutside, SUFFIX } from './installed-programs.mjs';
import { run } from './process.mjs';
import { onThisComputer } from './sandbox/computer.mjs';
import { checkArguments, isSplitProject, readFindings } from './typescript.mjs';

function parseJson(text) {
  const start = text.search(/[[{]/);
  if (start < 0) {
    throw new Error('it gave no result');
  }
  return JSON.parse(text.slice(start));
}

const TOOLS = {
  ...FORMAT_TOOLS,
  biome: {
    title: 'Biome',
    needs: () => [BIOME, ['lint', '--reporter=json', '--max-diagnostics=none', '.']],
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
    needs: () => [
      { program: 'ast-grep', packageName: '@ast-grep/cli', script: [`ast-grep${SUFFIX}`], isNative: true },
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
    needs: (project) => [
      { program: 'tsc', packageName: 'typescript', script: ['bin', 'tsc'], writesFiles: isSplitProject(project) },
      [...checkArguments(project), '--pretty', 'false'],
    ],
    read: (result, _options, runAgain) => readFindings(result, runAgain),
  },
  pyright: {
    title: 'Pyright',
    needs: () => [{ program: 'pyright', packageName: 'pyright', script: ['index.js'] }, ['--outputjson']],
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
    needs: () => [
      { program: 'ruff' },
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
    needs: (_project, { scope = ['dir', '.'], settings = 'gitleaks.toml' }) => [
      { program: 'gitleaks', isNotOfTheProject: true },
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

function normalizeFile(project, file, root) {
  const inside = root && file?.startsWith(`${root}/`) ? file.slice(root.length + 1) : file;
  return file ? relative(project, resolve(project, inside)).replaceAll('\\', '/') : '(project)';
}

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
    const [needs, args] = tool.needs(project, options);
    const place = options.place ?? onThisComputer({ folder: project, files: [] });
    const start = (extra = []) =>
      needs.isNotOfTheProject
        ? run(programOutside(needs.program), args, { folder: project })
        : place.runTool(needs, [...args, ...extra]);
    result = await start();
    if (result.startError) {
      throw new Error(result.startError.code === 'ENOENT' ? 'it is not installed' : result.startError.message);
    }
    const codeOf = lineReader(project);
    const findings = (await tool.read(result, options, start)).map((finding) => {
      const file = normalizeFile(project, finding.file, result.root);
      return { ...finding, file, code: name === 'gitleaks' ? '' : codeOf(file, finding.line) };
    });
    return { ...result, findings, problem: null };
  } catch (error) {
    return { ...result, findings: [], problem: `${tool.title} could not check the project: ${error.message}` };
  }
}
