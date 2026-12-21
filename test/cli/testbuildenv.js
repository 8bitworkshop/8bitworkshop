var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var { ServerBuildEnv, TOOLS } = require('gen/worker/server/buildenv.js');

// The tool server gets file names from the network. Fake compilers stand in for llvm-mos.
describe('ServerBuildEnv', function() {
  var root;
  var step = (files) => ({ tool: 'llvm-mos', platform: 'c64', path: 'a.c', files: files });
  function fakeTool(name, script) {
    fs.writeFileSync(path.join(root, 'llvm-mos/bin', name), '#!/bin/sh\n' + script, { mode: 0o755 });
  }
  beforeEach(function() {
    if (process.platform === 'win32') this.skip();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'buildenv-'));
    fs.mkdirSync(path.join(root, 'sessions'));
    fs.mkdirSync(path.join(root, 'llvm-mos/bin'), { recursive: true });
  });
  afterEach(function() {
    if (root) fs.rmSync(root, { recursive: true });
  });
  function build(files, updates) {
    return new ServerBuildEnv(root, 'test', TOOLS[0]).compileAndLink(step(files), updates || []);
  }

  it('builds, and reads debug info from objdump', async function() {
    // find the -o argument, write a fake binary there
    fakeTool('mos-c64-clang', 'while [ "$1" != "-o" ]; do shift; done\nprintf hi > "$2"\n');
    fakeTool('llvm-objdump', 'echo "00000801 g F .text 00000010 main"\n');
    var result = await build(['a.c'], [{ path: 'a.c', data: 'int main;' }]);
    assert.strictEqual(result.output, Buffer.from('hi').toString('base64'));
    assert.strictEqual(result.symbolmap.main, 0x801);
  });
  it('does not run shell commands in file names', async function() {
    fakeTool('mos-c64-clang', 'for a; do echo "arg=$a" >&2; done\nexit 1\n');
    var name = 'x;echo INJECTED>marker;$(echo hi).c';
    var result = await build([name]);
    assert.ok(!fs.existsSync(path.join(root, 'marker')));
    assert.ok(result.errors[0].msg.includes(name), 'passed as one argument: ' + result.errors[0].msg);
  });
  it('rejects file names outside the session', async function() {
    fakeTool('mos-c64-clang', 'printf ran > ran\n');
    for (var name of ['../a.c', '/etc/a.c', '..\\a.c', 'a\0.c']) {
      var result = await build([name]);
      assert.ok(/Invalid file path/.test(result.errors[0].msg), name);
      await assert.rejects(build([], [{ path: name, data: '' }]), /Invalid file path/);
    }
    assert.ok(!fs.existsSync(path.join(root, 'ran')));
  });
  it('reports a missing tool', async function() {
    var result = await build(['a.c']);
    assert.ok(/ENOENT/.test(result.errors[0].msg), result.errors[0].msg);
  });
});
