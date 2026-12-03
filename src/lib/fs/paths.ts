import path from 'node:path';

export function expandHomePath(input: string): string {
  if (input === '~') {
    return process.env.HOME ?? input;
  }
  if (input.startsWith('~/')) {
    return path.join(/*turbopackIgnore: true*/ process.env.HOME ?? '~', input.slice(2));
  }
  return input;
}

/** True when `child` is the same path as `parent` or lives below it. */
export function isPathWithin(child: string, parent: string): boolean {
  const normalizedParent = parent.endsWith(path.sep) ? parent : parent + path.sep;
  return child === parent || child.startsWith(normalizedParent);
}
