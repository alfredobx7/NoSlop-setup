import { HOOK_NAMES } from '../../templates/shared/checks/hooks/catalog.mjs';
import { text } from '../builds/text-field.mjs';

export const RULES_TOOL = {
  name: 'rules',
  description:
    'Prepares a change of the rules of a private copy, such as a hook or a lint rule. Use it only when the user has asked for the change. It changes nothing: the user reads the change and approves it with a command in an own terminal. Never run that command, and never use this to get code through.',
  inputSchema: {
    type: 'object',
    properties: {
      name: text('A short name in English, with small letters, digits and -.'),
      reason: text('Why, in plain words for the user.'),
      hooks: {
        type: 'array',
        items: { type: 'string', enum: HOOK_NAMES },
        description: 'Every hook that should be on after the change. Leave it out to keep them as they are.',
      },
      files: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            path: text('The file, from the folder of the copy.'),
            text: { type: ['string', 'null'], description: 'The whole new text. Use null to remove the file.' },
          },
          required: ['path', 'text'],
          additionalProperties: false,
        },
      },
    },
    required: ['name', 'reason'],
    additionalProperties: false,
  },
};
