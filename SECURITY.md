# Security policy

If you find a vulnerability in NoSlop-setup, [report it privately on GitHub](https://github.com/alfredobx7/NoSlop-setup/security/advisories/new). Keep the details out of public issues, discussions and pull requests while the maintainer investigates.

Examples include a setup step that exposes credentials, a hook that runs an unintended command or a dashboard that reveals private data.

## What to include

- The affected version or commit, operating system and Node.js version, if known.
- Which part of NoSlop was running and what access it had.
- The smallest set of steps that shows the problem in a disposable project.
- What you expected, what happened and who could be affected.

Use made-up values. Remove credentials, private paths and personal data from any excerpt. Never upload an `.env` file or a complete diagnostic log.

## After submitting

Use the private report thread for follow-up questions and to coordinate disclosure with the maintainer. If a real credential was exposed, revoke or rotate it immediately.

For ordinary setup problems, [open a public issue](https://github.com/alfredobx7/NoSlop-setup/issues/new/choose) with sensitive details removed.
