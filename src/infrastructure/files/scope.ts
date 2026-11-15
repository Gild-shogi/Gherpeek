export function excludedPath(path: string, excluded: readonly string[]): boolean {
  const parts = path.split('/');
  if (parts.includes('.git') || parts.includes('node_modules')) return true;
  return excluded.some(directory => directory === '' || path === directory || path.startsWith(`${directory}/`));
}
