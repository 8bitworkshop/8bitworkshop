import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { exportPathError } from '../src/romexport';

describe('exportPathError', () => {
  var tmp: string, folder: string, outside: string;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'romexport-'));
    folder = path.join(tmp, 'game');
    outside = path.join(tmp, 'home');
    fs.mkdirSync(path.join(folder, 'bin'), { recursive: true });
    fs.mkdirSync(outside);
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // Windows needs a privilege to make symlinks
  function symlink(ctx: Mocha.Context, target: string, link: string) {
    try {
      fs.symlinkSync(target, link);
    } catch (e) {
      if (e.code === 'EPERM' && process.platform === 'win32') ctx.skip();
      throw e;
    }
  }

  it('allows new and existing files in the folder', () => {
    assert.equal(exportPathError(folder, path.join(folder, 'bin', 'main.nes')), undefined);
    assert.equal(exportPathError(folder, path.join(folder, 'new', 'dir', 'main.nes')), undefined);
    fs.writeFileSync(path.join(folder, 'bin', 'main.nes'), 'old');
    assert.equal(exportPathError(folder, path.join(folder, 'bin', 'main.nes')), undefined);
    // out of the main file's directory, but still in the folder
    assert.equal(exportPathError(folder, path.join(folder, 'src', '..', 'bin', 'main.nes')), undefined);
  });

  it('refuses paths outside the folder', () => {
    assert.match(exportPathError(folder, path.join(folder, '..', 'home', 'main.nes')), /outside/);
    assert.match(exportPathError(folder, path.join(outside, 'main.nes')), /outside/);
    assert.match(exportPathError(folder, folder + '-2/main.nes'), /outside/);
    assert.match(exportPathError(folder, folder), /outside/);
  });

  it('refuses a symlinked ROM file, even a dangling one', function () {
    var rom = path.join(folder, 'bin', 'main.a26');
    symlink(this, path.join('..', '..', 'home', '.zshenv'), rom);
    assert.match(exportPathError(folder, rom), /symbolic link/);
    fs.writeFileSync(path.join(outside, '.zshenv'), 'original');
    assert.match(exportPathError(folder, rom), /symbolic link/);
  });

  it('refuses a symlinked directory', function () {
    symlink(this, outside, path.join(folder, 'out'));
    assert.match(exportPathError(folder, path.join(folder, 'out', 'main.nes')), /symbolic link/);
    assert.match(exportPathError(folder, path.join(folder, 'out', 'sub', 'main.nes')), /symbolic link/);
  });

  it('allows a folder that is itself opened through a symlink', function () {
    var link = path.join(tmp, 'link');
    symlink(this, folder, link);
    assert.equal(exportPathError(link, path.join(link, 'bin', 'main.nes')), undefined);
  });
});

describe('untrusted workspaces', () => {
  it('ignore the settings that load code or write files', () => {
    // compiled to out/test/
    var pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf-8'));
    var restricted: string[] = pkg.capabilities.untrustedWorkspaces.restrictedConfigurations;
    for (var key of ['toolchainPath', 'exportRom', 'exportRomPath'])
      assert.ok(restricted.includes('8bitworkshop.' + key), key);
  });
});
