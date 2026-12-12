import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function codexHome() {
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

const locationFile = () => path.join(codexHome(), 'memgraph-location.json');
const stat = (file) => fs.lstatSync(file, { throwIfNoEntry: false });

function localDirectory(value, allowCreation = false) {
  const input = typeof value === 'string' ? value.trim() : '';
  if (!path.isAbsolute(input) || /^[\\/]{2}/.test(input) || input.includes('\0') ||
      (process.platform === 'win32' && (!/^[a-z]:[\\/]/i.test(input) || /[:<>"|?*]/.test(input.slice(2))))) {
    throw new Error('请输入本地目录的绝对路径。');
  }
  const dir = path.resolve(input);
  const root = path.parse(dir).root;
  if (dir === root) throw new Error('请选择专用目录，不能使用磁盘根目录。');
  let current = root;
  for (const segment of dir.slice(root.length).split(path.sep)) {
    if (process.platform === 'win32' && /[. ]$/.test(segment)) throw new Error('目录名不能以点或空格结尾。');
    current = path.join(current, segment);
    const info = stat(current);
    if (!info && allowCreation) continue;
    if (!info?.isDirectory()) throw new Error('目录不存在或路径中包含文件、符号链接。');
  }
  return dir;
}

export function resolveDataLocation(argv = process.argv) {
  for (const arg of argv) {
    if (!arg.startsWith('--data-dir=')) continue;
    const val = arg.slice('--data-dir='.length).trim();
    if (val) return { dataDir: path.resolve(val), dataDirSource: 'cli' };
  }
  const env = process.env.MEMGRAPH_DATA_DIR?.trim();
  if (env) return { dataDir: path.resolve(env), dataDirSource: 'env' };
  const file = locationFile();
  const info = stat(file);
  if (!info) return { dataDir: path.resolve(codexHome(), 'memgraph'), dataDirSource: 'default' };
  if (!info.isFile()) throw new Error('记忆目录配置必须是本地文件。');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { dataDir: localDirectory(saved.dataDir), dataDirSource: 'custom' };
}

export function resolveDataDir(argv = process.argv) {
  return resolveDataLocation(argv).dataDir;
}

function managedFiles(dir) {
  const files = ['graph.json', 'config.json', 'events.jsonl', 'hook-status.json'];
  const sessions = path.join(dir, 'sessions');
  const info = stat(sessions);
  if (info) {
    if (!info.isDirectory()) throw new Error('会话目录必须是普通目录。');
    for (const file of fs.readdirSync(sessions)) {
      if (/^[a-f0-9]{64}\.json$/.test(file)) files.push(path.join('sessions', file));
    }
  }
  return files.filter((name) => {
    const entry = stat(path.join(dir, name));
    if (!entry) return false;
    if (!entry.isFile() || entry.nlink > 1) throw new Error('记忆文件必须是普通文件，不能使用链接。');
    return true;
  });
}

export function atomicWriteJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + randomUUID() + '.tmp';
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, JSON.stringify(data, null, 2), 'utf8');
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, file);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

function contains(parent, child) {
  const relative = path.relative(parent, child);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

// The caller holds the current graph lock through the copy and pointer update.
export function selectDataDir(value, prepare) {
  const current = resolveDataLocation();
  if (value === undefined) return prepare(current);
  if (current.dataDirSource === 'cli' || current.dataDirSource === 'env') {
    throw new Error('数据目录由启动参数或环境变量指定，请在启动设置中修改。');
  }
  const source = localDirectory(current.dataDir);
  const dataDir = localDirectory(value, true);
  if (!path.relative(source, dataDir)) return prepare(current);
  if (contains(source, dataDir) || contains(locationFile(), dataDir)) {
    throw new Error('请选择独立的记忆数据目录。');
  }
  const files = managedFiles(source);
  const copied = [];
  const sessions = path.join(dataDir, 'sessions');
  let madeSessions = false;
  try {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    if (fs.readdirSync(dataDir).length) throw new Error('目标目录已有内容，请选择新目录或空目录。');
    if (!files.includes('config.json')) {
      const config = path.join(dataDir, 'config.json');
      fs.writeFileSync(config, '{}', { flag: 'wx', mode: 0o600 });
      copied.push(config);
    }
    for (const name of files) {
      if (!madeSessions && path.dirname(name) === 'sessions') {
        fs.mkdirSync(sessions, { mode: 0o700 });
        madeSessions = true;
      }
      const to = path.join(dataDir, name);
      fs.copyFileSync(path.join(source, name), to, fs.constants.COPYFILE_EXCL);
      copied.push(to);
    }
    const result = prepare({ dataDir, dataDirSource: 'custom' });
    atomicWriteJson(locationFile(), { dataDir });
    return result;
  } catch (error) {
    for (const file of copied) fs.rmSync(file, { force: true });
    if (madeSessions) fs.rmdirSync(sessions);
    if (error instanceof SyntaxError) throw new Error('记忆数据格式有误，无法切换目录。');
    if (error.code) throw new Error('无法切换目录，请检查读写权限和剩余空间（' + error.code + '）。');
    throw error;
  }
}
