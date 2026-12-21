// romexport - where a build's ROM may be written. A cloned project's settings
// choose the export folder and its files may include symlinks, and its source
// chooses the bytes, so an unchecked export could replace any file the user
// can write (a shell startup file, say). No vscode import, so tests can drive it.

import * as fs from 'fs';
import * as path from 'path';
import { isInside } from './projectinfo';

/**
 * Why `file` can't be written, or undefined if it can: it must be under
 * `folder`, with no symlinks on the way. `folder` itself may be reached
 * through one (macOS's /tmp, or a folder the user opened by a link).
 */
export function exportPathError(folder: string, file: string): string | undefined {
  folder = path.resolve(folder);
  file = path.resolve(file);
  if (file === folder || !isInside(folder, file)) return `it is outside ${folder}`;
  var p = folder;
  for (var part of path.relative(folder, file).split(path.sep)) {
    p = path.join(p, part);
    try {
      // lstat, so a dangling link counts too: writing would create its target
      if (fs.lstatSync(p).isSymbolicLink()) return `${p} is a symbolic link`;
    } catch (e) {
      if (e.code === 'ENOENT') return undefined;  // nothing here yet, so nothing below it
      return e.message;
    }
  }
  return undefined;
}
