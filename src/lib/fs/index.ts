import 'server-only';

import { env } from '@/lib/config/env';
import { FilesystemBrowser } from '@/lib/fs/browser';

let browser: FilesystemBrowser | undefined;

export function getFilesystemBrowser(): FilesystemBrowser {
  if (!browser) {
    browser = new FilesystemBrowser(env.filesystemRoots);
  }
  return browser;
}
