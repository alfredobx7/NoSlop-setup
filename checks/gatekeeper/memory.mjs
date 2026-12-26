import { join } from 'node:path';

export const placeInMemory = ({ commonFolder }, ...parts) => join(commonFolder, 'noslop', 'gatekeeper', ...parts);
