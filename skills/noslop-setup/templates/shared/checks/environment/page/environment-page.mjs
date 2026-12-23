import { readEnvironment } from '../read-environment.mjs';
import { renderEnvironment, renderFailure } from './render-environment.mjs';

export async function environmentPage(repository, readBranches) {
  try {
    const environment = await readEnvironment(repository);
    return { status: 200, page: renderEnvironment(environment, await readBranches()) };
  } catch (error) {
    return { status: 500, page: renderFailure(error) };
  }
}
