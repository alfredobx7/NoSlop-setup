const at = (pattern) => new RegExp(`(^|/)(${pattern})$`);
const JAVASCRIPT = /(?<!\.d)\.([cm]?[jt]sx?|vue|svelte|astro)$/;
const TYPESCRIPT = /(?<!\.d)\.([cm]?ts|tsx)$/;
const STYLES = /\.(css|scss|sass|less)$/;
const PYTHON = /\.py$/;
const ANY = /./;

export const AREAS = [
  {
    name: 'Lint, JavaScript and TypeScript',
    code: JAVASCRIPT,
    recommended: 'Biome',
    tools: [
      {
        name: 'ESLint',
        files: at('eslint\\.config\\.[^/]+|\\.eslintrc[^/]*'),
        packages: ['eslint'],
        keys: ['eslintConfig'],
        command: /\beslint\b/,
      },
      {
        name: 'Biome',
        files: at('\\.?biome\\.jsonc?'),
        packages: ['@biomejs/biome'],
        command: /\bbiome (lint|check|ci)\b/,
      },
      { name: 'Oxlint', files: at('\\.oxlintrc\\.json'), packages: ['oxlint'], command: /\boxlint\b/ },
    ],
  },
  {
    name: 'Lint, CSS',
    code: STYLES,
    recommended: 'Biome',
    tools: [
      {
        name: 'Stylelint',
        files: at('stylelint\\.config\\.[^/]+|\\.stylelintrc[^/]*'),
        packages: ['stylelint'],
        keys: ['stylelint'],
        command: /\bstylelint\b/,
      },
      {
        name: 'Biome',
        files: at('\\.?biome\\.jsonc?'),
        packages: ['@biomejs/biome'],
        command: /\bbiome (lint|check|ci)\b/,
      },
    ],
  },
  {
    name: 'Lint, HTML',
    code: /\.html$/,
    recommended: 'Biome',
    tools: [
      { name: 'HTMLHint', files: at('\\.htmlhintrc'), packages: ['htmlhint'], command: /\bhtmlhint\b/ },
      {
        name: 'Biome',
        files: at('\\.?biome\\.jsonc?'),
        packages: ['@biomejs/biome'],
        command: /\bbiome (lint|check|ci)\b/,
      },
    ],
  },
  {
    name: 'Lint, Python',
    code: PYTHON,
    recommended: 'Ruff',
    tools: [
      {
        name: 'Ruff',
        files: at('\\.?ruff\\.toml'),
        sections: ['ruff'],
        packages: ['ruff'],
        command: /\bruff check\b|\bid: ruff(-check)?\s*$/m,
      },
      { name: 'Flake8', files: at('\\.flake8'), sections: ['flake8'], packages: ['flake8'], command: /\bflake8\b/ },
      { name: 'Pylint', files: at('\\.?pylintrc'), sections: ['pylint'], packages: ['pylint'], command: /\bpylint\b/ },
    ],
  },
  {
    name: 'Formatting, JavaScript, TypeScript and CSS',
    code: new RegExp(`${JAVASCRIPT.source}|${STYLES.source}`),
    recommended: 'Biome',
    tools: [
      {
        name: 'Prettier',
        files: at('\\.prettierrc[^/]*|prettier\\.config\\.[^/]+'),
        packages: ['prettier'],
        keys: ['prettier'],
        command: /\bprettier\b/,
      },
      {
        name: 'Biome',
        command: /\bbiome (format|check|ci)\b/,
        turnedOffBy: { files: /^\.?biome\.jsonc?$/, text: /"formatter"\s*:\s*\{\s*"enabled"\s*:\s*false/ },
      },
      { name: 'dprint', files: at('\\.?dprint\\.jsonc?'), packages: ['dprint'], command: /\bdprint\b/ },
    ],
  },
  {
    name: 'Formatting, Python',
    code: PYTHON,
    recommended: 'Ruff',
    tools: [
      { name: 'Black', sections: ['black'], packages: ['black'], command: /\bblack\b/ },
      { name: 'Ruff', command: /\bruff[ -]format\b/ },
    ],
  },
  {
    name: 'Types, TypeScript',
    code: TYPESCRIPT,
    recommended: 'TypeScript',
    tools: [{ name: 'TypeScript', files: at('tsconfig[^/]*\\.json'), packages: ['typescript'], command: /\btsc\b/ }],
  },
  {
    name: 'Types, Python',
    code: PYTHON,
    recommended: 'Pyright',
    tools: [
      {
        name: 'Pyright',
        files: at('pyrightconfig\\.json'),
        sections: ['pyright', 'basedpyright'],
        packages: ['pyright', 'basedpyright'],
        command: /\bpyright\b/,
      },
      { name: 'mypy', files: at('\\.?mypy\\.ini'), sections: ['mypy'], packages: ['mypy'], command: /\bmypy\b/ },
    ],
  },
  {
    name: 'Tests, JavaScript and TypeScript',
    code: JAVASCRIPT,
    recommended: 'a test runner that fits the project',
    tools: [
      { name: 'Vitest', files: at('vitest\\.config\\.[^/]+'), packages: ['vitest'], command: /\bvitest\b/ },
      { name: 'Jest', files: at('jest\\.config\\.[^/]+'), packages: ['jest'], keys: ['jest'], command: /\bjest\b/ },
      {
        name: 'Playwright',
        files: at('playwright\\.config\\.[^/]+'),
        packages: ['@playwright/test'],
        command: /\bplaywright test\b/,
      },
      { name: 'Cypress', files: at('cypress\\.config\\.[^/]+'), packages: ['cypress'], command: /\bcypress\b/ },
      { name: 'Mocha', files: at('\\.mocharc\\.[^/]+'), packages: ['mocha'], command: /\bmocha\b/ },
      { name: "Node's test runner", command: /\bnode\b[^\n]* --test\b/ },
    ],
  },
  {
    name: 'Tests, Python',
    code: PYTHON,
    recommended: 'pytest',
    tools: [
      {
        name: 'pytest',
        files: at('pytest\\.ini|conftest\\.py'),
        sections: ['pytest'],
        packages: ['pytest'],
        command: /\bpytest\b/,
      },
      { name: 'unittest', command: /\bunittest\b/ },
    ],
  },
  {
    name: 'Rule against comments',
    code: ANY,
    recommended: 'ast-grep with our no-comments rules, next to any other lint',
    tools: [{ name: 'A rule named no-comments', files: at('no-comments[^/]*') }],
  },
  {
    name: 'Protection against leaked secrets',
    code: ANY,
    recommended: 'gitleaks',
    tools: [
      { name: 'gitleaks', files: at('\\.?gitleaks\\.toml'), command: /\bgitleaks\b/ },
      {
        name: 'detect-secrets',
        files: at('\\.secrets\\.baseline'),
        packages: ['detect-secrets'],
        command: /\bdetect-secrets\b/,
      },
      { name: 'TruffleHog', command: /\btrufflehog\b/ },
    ],
  },
  {
    name: 'Git hooks',
    code: ANY,
    recommended: 'our hooks',
    tools: [
      { name: 'Husky', files: /^\.husky\/[^_/]+$/, packages: ['husky'] },
      { name: 'Lefthook', files: at('\\.?lefthook\\.ya?ml'), packages: ['lefthook'] },
      { name: 'pre-commit', files: at('\\.pre-commit-config\\.ya?ml') },
      { name: 'Hooks of its own', files: /^(\.githooks|hooks|git-hooks)\/(pre|post|commit|prepare)-[^/]+$/ },
    ],
  },
  {
    name: 'Checks on a server',
    code: ANY,
    recommended: 'our pull request check, if the project is on GitHub',
    tools: [
      { name: 'GitHub Actions', files: /^\.github\/workflows\/[^/]+\.ya?ml$/ },
      { name: 'GitLab CI', files: /^\.gitlab-ci\.ya?ml$/ },
      {
        name: 'Another CI',
        files: /^(azure-pipelines\.ya?ml|Jenkinsfile|bitbucket-pipelines\.ya?ml|\.circleci\/config\.yml)$/,
      },
    ],
  },
  {
    name: 'Alerts about unsafe packages',
    code: ANY,
    recommended: 'Dependabot, if the project is on GitHub',
    tools: [
      { name: 'Dependabot', files: /^\.github\/dependabot\.ya?ml$/ },
      { name: 'Renovate', files: at('renovate\\.json5?|\\.renovaterc[^/]*'), keys: ['renovate'] },
    ],
  },
];
