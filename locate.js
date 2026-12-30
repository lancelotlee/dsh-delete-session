/**
 * 会话存储路径原语：id 编码、项目目录名、按目录名定位与导出文件名构造。
 *
 * 独立于宿主插件入口，便于对真实存储布局单独验证。id 编码与项目目录名
 * （projectKey）都与 `@deepseek-ai/dsh-session-persistence-jsonl` 的算法
 * 保持一致。
 */
import { readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';

/**
 * 会话 id 到安全路径段的单射编码，与
 * `@deepseek-ai/dsh-session-persistence-jsonl` 生成会话目录名的算法一致：
 * 安全字符（字母、数字、`.`、`_`、`-`）原样保留，其余 UTF-16 码元转义为
 * `~XXXX`（大写十六进制），`.` 与 `..` 整段特判。
 */
export function encodeSegment(raw) {
	if (raw.length === 0) throw new Error('cannot encode an empty path segment');
	if (raw === '.') return '~002E';
	if (raw === '..') return '~002E~002E';
	let out = '';
	for (let i = 0; i < raw.length; i++) {
		const code = raw.charCodeAt(i);
		const ch = String.fromCharCode(code);
		if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) out += ch;
		else out += '~' + code.toString(16).toUpperCase().padStart(4, '0');
	}
	return out;
}

/**
 * 计算 cwd 对应的项目目录名 key，与
 * `@deepseek-ai/dsh-session-persistence-jsonl` 的算法一致：`/`、`\`、`:` 连续
 * 出现合并为单个 `-`，安全字符（字母、数字、`.`、`_`、`-`）原样保留，其余
 * UTF-16 码元转义为 `~XXXX`（大写十六进制）；去掉开头连续 `-`（剩余为空时取
 * `root`）后截取前 251 个字符，再用 `--` 包裹。
 */
export function projectKey(cwd) {
	if (typeof cwd !== 'string' || cwd.length === 0) throw new Error('cannot derive a project key without a non-empty cwd');
	let out = '';
	let previousWasSeparator = false;
	for (let i = 0; i < cwd.length; i++) {
		const code = cwd.charCodeAt(i);
		const ch = String.fromCharCode(code);
		if (ch === '/' || ch === '\\' || ch === ':') {
			if (!previousWasSeparator) out += '-';
			previousWasSeparator = true;
			continue;
		}
		previousWasSeparator = false;
		if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) out += ch;
		else out += '~' + code.toString(16).toUpperCase().padStart(4, '0');
	}
	const stripped = out.replace(/^-+/, '');
	return '--' + (stripped === '' ? 'root' : stripped).slice(0, 251) + '--';
}

/**
 * 计算 cwd 对应的项目目录名：cwd 缺省时取官方约定的 `_no-cwd`，否则取
 * `projectKey(cwd)`。
 */
export function projectDirName(cwd) {
	return cwd === undefined ? '_no-cwd' : projectKey(cwd);
}

/**
 * 在持久化根目录下定位会话自有目录（布局为 `<root>/<项目目录>/<会话目录>`）。
 * 按目录名匹配，候选名同时取编码形式与字面 id，以兼容路径段编码的未来变化。
 * @param root - 会话持久化根目录。
 * @param sessionId - 目标会话 id。
 * @returns 会话目录绝对路径，不存在时返回 undefined。
 */
export async function findSessionDir(root, sessionId) {
	const names = new Set([encodeSegment(sessionId), sessionId]);
	const projects = await readdir(root, { withFileTypes: true });
	for (const project of projects) {
		if (!project.isDirectory()) continue;
		const projectPath = join(root, project.name);
		const entries = await readdir(projectPath, { withFileTypes: true });
		for (const entry of entries) {
			if (entry.isDirectory() && names.has(entry.name)) return join(projectPath, entry.name);
		}
	}
	return undefined;
}

/**
 * 构造导出下载文件名：会话 id 加产物名后缀，让每个下载可区分来源。
 * 产物名形如 `session.v4.jsonl.zstd` / `session.jsonl.zstd`，去掉开头的
 * `session.` 段避免与 id 重复；其他产物名整体保留为后缀。
 * @param sessionId - 被导出的会话 id。
 * @param artifactPath - 持久化产物的绝对路径。
 * @returns 下载文件名。
 */
export function exportDownloadName(sessionId, artifactPath) {
	const artifactName = basename(artifactPath);
	const suffix = artifactName.startsWith('session.') ? artifactName.slice('session.'.length) : artifactName;
	return `${sessionId}.${suffix}`;
}
