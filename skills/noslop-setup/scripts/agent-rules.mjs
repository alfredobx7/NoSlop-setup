const NO_COMMENTS = /^- No comments in code.*$/m;
const COMMENTS_ALLOWED =
  '- Comments in code are allowed. The user chose this for the project, and it goes before what a skill says.';
const RULES_OF_HOOKS = [
  { hooks: ['protect-main'], rule: /^- Work on a branch, never on .*\n/m },
  { hooks: ['pstack'], rule: /^- Read .poteto-mode.*\n/m },
  { hooks: ['ai-names'], rule: /^- Never name an AI tool.*\n/m },
  { hooks: ['check-push'], rule: /^- Before a push:.*\n/m },
  { hooks: ['review'], rule: /^- Before a commit:.*\n/m },
  { hooks: ['dashboard'], rule: /^- The dashboard of the checks starts.*\n/m },
  { hooks: ['pull-requests'], rule: /^- Open pull requests with.*\n/m },
  {
    hooks: ['protect-main', 'check-commit', 'check-push', 'ai-names', 'review'],
    rule: /^- After a new clone, turn on.*\n/m,
  },
];

export function rulesFor(rules, { bansComments, hooks }) {
  const kept = RULES_OF_HOOKS.filter((entry) => !entry.hooks.some((name) => hooks.includes(name))).reduce(
    (text, { rule }) => text.replace(rule, ''),
    rules,
  );
  return bansComments ? kept : kept.replace(NO_COMMENTS, COMMENTS_ALLOWED);
}
