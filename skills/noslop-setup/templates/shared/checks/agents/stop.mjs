export class Stop extends Error {}

export const withoutControlCharacters = (text) => text.replace(/(?![\n\t])\p{Cc}/gu, '');
