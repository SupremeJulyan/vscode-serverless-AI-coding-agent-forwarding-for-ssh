import assert from 'node:assert/strict';
import test from 'node:test';
import {
  findRemoteTerminalPaths, resolveRemoteTerminalCwdReport,
  resolveRemoteTerminalPath
} from '../src/terminal/terminal-links';

test('finds absolute and relative compiler paths with locations', () => {
  assert.deepEqual(
    findRemoteTerminalPaths('error at /srv/project/src/main.ts:12:7 and ./test/a.test.ts:4'),
    [
      { startIndex: 9, length: 29, path: '/srv/project/src/main.ts', line: 12, column: 7 },
      { startIndex: 43, length: 18, path: './test/a.test.ts', line: 4 }
    ]
  );
});

test('supports quoted paths containing spaces and trims surrounding punctuation', () => {
  const line = `at ("/srv/My Project/main file.ts":9:2), then [src/other.ts:3]`;
  const matches = findRemoteTerminalPaths(line);
  assert.deepEqual(matches.map(({ path, line: row, column }) => ({ path, row, column })), [
    { path: '/srv/My Project/main file.ts', row: 9, column: 2 },
    { path: 'src/other.ts', row: 3, column: undefined }
  ]);
});

test('trims the diagnostic separator after a line and column', () => {
  assert.deepEqual(findRemoteTerminalPaths('/srv/main.c:8:4: error: failed'), [
    { startIndex: 0, length: 15, path: '/srv/main.c', line: 8, column: 4 }
  ]);
});

test('recognizes extensionless basenames and directory paths', () => {
  assert.deepEqual(findRemoteTerminalPaths('open README and ./build/cache'), [
    { startIndex: 5, length: 6, path: 'README' },
    { startIndex: 16, length: 13, path: './build/cache' }
  ]);
});

test('ignores web URLs and ordinary words', () => {
  assert.deepEqual(
    findRemoteTerminalPaths('See https://example.com/a.ts:12 and version 1.2.3'),
    []
  );
});

test('resolves paths against the remote terminal cwd', () => {
  assert.equal(
    resolveRemoteTerminalPath('../shared/a.ts', '/srv/project/src'),
    '/srv/project/shared/a.ts'
  );
  assert.equal(resolveRemoteTerminalPath('/etc/hosts', '/srv/project'), '/etc/hosts');
  assert.throws(() => resolveRemoteTerminalPath('a.ts', 'relative/cwd'), /must be absolute/);
});

test('resolves tilde paths against the remote login home, not the terminal cwd', () => {
  assert.deepEqual(findRemoteTerminalPaths('~/gg_test_app/gperftools/'), [
    { startIndex: 0, length: 25, path: '~/gg_test_app/gperftools/' }
  ]);
  assert.equal(
    resolveRemoteTerminalPath(
      '~/gg_test_app/gperftools/',
      '/home/share/zhuyuan/c2_tests/batch_1/AF3_test/HW_TESTS/37aa2JO9',
      '/home/share/zhuyuan'
    ),
    '/home/share/zhuyuan/gg_test_app/gperftools'
  );
  assert.equal(
    resolveRemoteTerminalPath('~', '/home/share/zhuyuan/c2_tests', '/home/share/zhuyuan'),
    '/home/share/zhuyuan'
  );
  assert.throws(
    () => resolveRemoteTerminalPath('~/file.txt', '/srv/project'),
    /Remote home must be absolute/
  );
});

test('accepts an authority-less file URI cwd reported by a remote shell', () => {
  assert.equal(
    resolveRemoteTerminalCwdReport(
      { path: '/srv/project/batch_1' }, '/srv/project'
    ),
    '/srv/project/batch_1'
  );
  assert.equal(
    resolveRemoteTerminalCwdReport({ path: 'relative/path' }, '/srv/project'),
    '/srv/project'
  );
  assert.equal(resolveRemoteTerminalCwdReport(undefined, '/srv/project'), '/srv/project');
});
