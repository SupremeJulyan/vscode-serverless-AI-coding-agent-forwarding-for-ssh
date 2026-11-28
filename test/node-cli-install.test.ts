import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  NodeRuntimeUnavailableError, requireNodeRuntime, ensureUnixCliPath, globalNodeCli, installNodeCli,
  globalNodeCliSkill, nodeCliConnectionPath, nodeCliMatchesBundle,
  installGlobalNodeCliSkill, parseNodeCliVersion, removeGlobalNodeCliSkill, removeNodeCli, withoutSafsPathBlock,
  windowsUserPathRemovePlan, windowsUserPathUpdatePlan, updateInstalledNodeCliSkills
} from '../src/cli/node-cli-install';

test('updates every installed global Skill target without installing absent targets', async () => {
  const home = await mkdtemp(join(tmpdir(), 'safs-skill-update-'));
  try {
    const updated: string[] = [];
    await updateInstalledNodeCliSkills(home, async (target) => { updated.push(target); });
    assert.deepEqual(updated, []);
    for (const target of ['agents', 'claude', 'codex'] as const) {
      await mkdir(globalNodeCliSkill(home, target), { recursive: true });
      await writeFile(join(globalNodeCliSkill(home, target), 'SKILL.md'), 'old');
    }
    await updateInstalledNodeCliSkills(home, async (target) => {
      updated.push(target);
      await writeFile(join(globalNodeCliSkill(home, target), 'SKILL.md'), 'new');
    });
    assert.deepEqual(updated, ['agents', 'claude', 'codex']);
    for (const target of ['agents', 'claude', 'codex'] as const) {
      assert.equal(await readFile(join(globalNodeCliSkill(home, target), 'SKILL.md'), 'utf8'), 'new');
    }
    await assert.rejects(readFile(join(globalNodeCliSkill(home, 'copilot'), 'SKILL.md')), { code: 'ENOENT' });
    await assert.rejects(updateInstalledNodeCliSkills(home, async () => { throw new Error('write failed'); }), /write failed/);
  } finally { await rm(home, { recursive: true, force: true }); }
});

test('parses only the stable Node CLI version output', () => {
  assert.equal(parseNodeCliVersion('safs 1.8.2\n'), '1.8.2');
  assert.equal(parseNodeCliVersion('safs v2.0.0-beta.1\n'), '2.0.0-beta.1');
  assert.equal(parseNodeCliVersion('warning: version 1.8.0\n'), undefined);
});

test('locates and removes the global SAFS Agent Skill', async () => {
  const home = await mkdtemp(join(tmpdir(), 'safs-native-skill-home-'));
  try {
    const skill = globalNodeCliSkill(home);
    assert.equal(skill, join(home, '.agents', 'skills', 'safs-cli'));
    assert.equal(
      globalNodeCliSkill(home, 'copilot'),
      join(home, '.copilot', 'skills', 'safs-cli')
    );
    await mkdir(skill, { recursive: true });
    await writeFile(join(skill, 'SKILL.md'), 'installed');
    assert.equal(await removeGlobalNodeCliSkill(home), skill);
    await assert.rejects(readFile(join(skill, 'SKILL.md')), { code: 'ENOENT' });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('installs the bundled Skill directly into each selected global target', async () => {
  const root = await mkdtemp(join(tmpdir(), 'safs-skill-install-'));
  try {
    const source = join(root, 'extension', 'skills');
    const bundled = join(source, 'safs-cli');
    await mkdir(join(bundled, 'references'), { recursive: true });
    await writeFile(join(bundled, 'SKILL.md'), 'skill contents');
    await writeFile(join(bundled, 'references', 'commands.md'), 'command reference');
    for (const target of ['agents', 'claude', 'codex', 'copilot'] as const) {
      const destination = await installGlobalNodeCliSkill(root, target, source);
      assert.equal(destination, globalNodeCliSkill(root, target));
      assert.equal(await readFile(join(destination, 'SKILL.md'), 'utf8'), 'skill contents');
      assert.equal(await readFile(join(destination, 'references', 'commands.md'), 'utf8'), 'command reference');
    }
    await writeFile(join(bundled, 'SKILL.md'), 'updated skill');
    await installGlobalNodeCliSkill(root, 'agents', source);
    assert.equal(await readFile(join(globalNodeCliSkill(root), 'SKILL.md'), 'utf8'), 'updated skill');
    await assert.rejects(installGlobalNodeCliSkill(root, 'agents', join(root, 'missing')));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('locates platform launchers without restricting the Node CPU architecture', () => {
  const home = join(tmpdir(), 'safs-node-home');
  assert.equal(globalNodeCli(home, 'linux'), join(home, '.local', 'bin', 'safs'));
  assert.equal(globalNodeCli(home, 'darwin'), join(home, '.local', 'bin', 'safs'));
  assert.equal(globalNodeCli(home, 'freebsd'), join(home, '.local', 'bin', 'safs'));
  assert.equal(globalNodeCli(home, 'win32'), join(home, 'AppData', 'Local', 'SAFS', 'bin', 'safs.cmd'));
  assert.equal(nodeCliConnectionPath(join(home, '.local', 'bin', 'safs')), join(home, '.local', 'bin', '.safs-connection.json'));
});

test('passes the Windows user PATH directory through the environment', () => {
  const directory = String.raw`C:\Users\Test User\AppData\Local\SAFS\bin`;
  const plan = windowsUserPathUpdatePlan(directory);
  assert.equal(plan.command, 'powershell.exe');
  assert.deepEqual(plan.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command']);
  assert.equal(plan.args.length, 4);
  assert.equal(plan.env?.SAFS_CLI_BIN_DIRECTORY, directory);
  assert.ok(!plan.args.some(argument => argument === directory));
  assert.match(plan.args[3], /\$env:SAFS_CLI_BIN_DIRECTORY/);
});

test('builds a Windows user PATH removal without embedding the directory', () => {
  const directory = String.raw`C:\Users\Test User\AppData\Local\SAFS\bin`;
  const plan = windowsUserPathRemovePlan(directory);
  assert.equal(plan.command, 'powershell.exe');
  assert.equal(plan.env?.SAFS_CLI_BIN_DIRECTORY, directory);
  assert.ok(!plan.args.some(argument => argument === directory));
  assert.match(plan.args[3], /SetEnvironmentVariable\('Path'/);
});

test('installs the bundled Node CLI and migrates Windows native launchers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'safs-node-install-'));
  try {
    const source = join(root, 'cli.js');
    const content = '#!/usr/bin/env node\nconsole.log("safs 2.0.4");\n';
    await writeFile(source, content);
    const installed = await installNodeCli(root, 'linux', '2.0.4', source);
    assert.equal(await readFile(installed, 'utf8'), content);
    await writeFile(source, 'invalid');
    await assert.rejects(installNodeCli(root, 'linux', '2.0.4', source));
    assert.equal(await readFile(installed, 'utf8'), content);
    await writeFile(source, content);
    await writeFile(installed, content + '// safs_cli_batch\n');
    const current = content + '// SAFS_CONFIG list_remote_workspaces .safs-connection.json\n';
    await writeFile(source, current);
    await installNodeCli(root, 'linux', '2.0.4', source);
    assert.equal(await readFile(installed, 'utf8'), current);
    await writeFile(source, content);
    await installNodeCli(root, 'linux', '2.0.4', source);
    assert.equal(await readFile(installed, 'utf8'), content);
    const winRoot = join(root, 'windows');
    const win = globalNodeCli(winRoot, 'win32');
    await mkdir(join(winRoot, 'AppData', 'Local', 'SAFS', 'bin'), { recursive: true });
    const old = join(winRoot, 'AppData', 'Local', 'SAFS', 'bin', 'safs.exe');
    await writeFile(old, 'old binary');
    assert.equal(await installNodeCli(winRoot, 'win32', '2.0.4', source), win);
    assert.match(await readFile(win, 'utf8'), /node "%~dp0safs-cli.js" %\*/);
    const winBin = join(winRoot, 'AppData', 'Local', 'SAFS', 'bin');
    const bashLauncher = join(winBin, 'safs');
    assert.match(await readFile(bashLauncher, 'utf8'), /cygpath -u/);
    assert.equal(await nodeCliMatchesBundle(win, 'win32', source), true);
    assert.equal(await readFile(join(winRoot, 'AppData', 'Local', 'SAFS', 'bin', 'safs-cli.js'), 'utf8'), content);
    await assert.rejects(readFile(old), { code: 'ENOENT' });
    await removeNodeCli(winRoot, 'win32');
    await assert.rejects(readFile(win), { code: 'ENOENT' });
    await assert.rejects(readFile(bashLauncher), { code: 'ENOENT' });
    await assert.rejects(readFile(join(winRoot, 'AppData', 'Local', 'SAFS', 'bin', 'safs-cli.js')), { code: 'ENOENT' });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('adds the user CLI directory to the Unix login PATH idempotently', async () => {
  const home = await mkdtemp(join(tmpdir(), 'safs-native-path-'));
  try {
    await writeFile(join(home, '.profile'), 'export LANG=C\n');
    await ensureUnixCliPath(home);
    const first = await readFile(join(home, '.profile'), 'utf8');
    const firstZsh = await readFile(join(home, '.zprofile'), 'utf8');
    await ensureUnixCliPath(home);
    assert.equal(await readFile(join(home, '.profile'), 'utf8'), first);
    assert.equal(await readFile(join(home, '.zprofile'), 'utf8'), firstZsh);
    assert.match(first, /export PATH="\$HOME\/\.local\/bin:\$PATH"/);
    assert.match(firstZsh, /export PATH="\$HOME\/\.local\/bin:\$PATH"/);
  } finally { await rm(home, { recursive: true, force: true }); }
});

test('removes CLI files, every global Skill, and managed Unix PATH entries', async () => {
  const home = await mkdtemp(join(tmpdir(), 'safs-native-remove-'));
  try {
    const executable = globalNodeCli(home, 'linux');
    await import('node:fs/promises').then(fs => fs.mkdir(join(home, '.local', 'bin'), { recursive: true }));
    await writeFile(executable, 'native');
    await writeFile(nodeCliConnectionPath(executable), '{}');
    const skills = ['agents', 'claude', 'codex', 'copilot'] as const;
    for (const target of skills) {
      const skill = globalNodeCliSkill(home, target);
      await mkdir(skill, { recursive: true });
      await writeFile(join(skill, 'SKILL.md'), 'installed');
    }
    await writeFile(join(home, '.profile'), 'before\n# SAFS CLI PATH BEGIN\nmanaged\n# SAFS CLI PATH END\nafter\n');
    await writeFile(join(home, '.zprofile'), '# SAFS CLI PATH BEGIN\nmanaged\n# SAFS CLI PATH END\nkeep\n');
    await removeNodeCli(home, 'linux');
    await assert.rejects(readFile(executable), { code: 'ENOENT' });
    await assert.rejects(readFile(nodeCliConnectionPath(executable)), { code: 'ENOENT' });
    for (const target of skills) {
      await assert.rejects(
        readFile(join(globalNodeCliSkill(home, target), 'SKILL.md')),
        { code: 'ENOENT' }
      );
    }
    assert.equal(await readFile(join(home, '.profile'), 'utf8'), 'before\nafter\n');
    assert.equal(await readFile(join(home, '.zprofile'), 'utf8'), 'keep\n');
    assert.equal(withoutSafsPathBlock('plain\n'), 'plain\n');
  } finally { await rm(home, { recursive: true, force: true }); }
});

test('accepts Node 18+ and identifies missing, old, or invalid runtimes', async () => {
  for (const stdout of ['v18.20.8\n', 'v22.0.0', 'v24.21.0\r\n']) {
    await requireNodeRuntime(async () => ({ exitCode: 0, stdout }));
  }
  for (const result of [{ exitCode: 0, stdout: 'v16.20.2' }, { exitCode: 0, stdout: '' },
    { exitCode: 0, stdout: 'unrelated 22' }, { exitCode: 1, stdout: 'v22.0.0' }]) {
    await assert.rejects(requireNodeRuntime(async () => result), NodeRuntimeUnavailableError);
  }
  await assert.rejects(requireNodeRuntime(async () => { throw new Error('ENOENT'); }), NodeRuntimeUnavailableError);
});

test('detects deleted payloads, damaged Windows shims and shadowing old binaries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'safs-node-repair-'));
  try {
    const source = join(root, 'bundle.js');
    const content = '#!/usr/bin/env node\nconsole.log("safs 2.0.4");\n';
    await writeFile(source, content);
    const executable = await installNodeCli(root, 'win32', '2.0.4', source);
    const directory = join(root, 'AppData', 'Local', 'SAFS', 'bin');
    assert.equal(await nodeCliMatchesBundle(executable, 'win32', source), true);
    await writeFile(executable, 'broken shim');
    assert.equal(await nodeCliMatchesBundle(executable, 'win32', source), false);
    await installNodeCli(root, 'win32', '2.0.4', source);
    await writeFile(join(directory, 'safs.exe'), 'legacy');
    assert.equal(await nodeCliMatchesBundle(executable, 'win32', source), false);
    await installNodeCli(root, 'win32', '2.0.4', source);
    assert.equal(await nodeCliMatchesBundle(executable, 'win32', source), true);
    await rm(join(directory, 'safs-cli.js'));
    assert.equal(await nodeCliMatchesBundle(executable, 'win32', source), false);
    await installNodeCli(root, 'win32', '2.0.4', source);
    assert.equal(await nodeCliMatchesBundle(executable, 'win32', source), true);
    await rm(executable);
    await mkdir(executable);
    const payload = join(directory, 'safs-cli.js');
    await assert.rejects(installNodeCli(root, 'win32', '2.0.4', source));
    assert.equal(await readFile(payload, 'utf8'), content);
  } finally { await rm(root, { recursive: true, force: true }); }
});
