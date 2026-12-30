/**
 * delete-session 插件的宿主半侧：查看、预览、导出、取消归档与永久删除已归档会话。
 *
 * 删除的两个入口共用同一个删除实现，一次调用只结算一个会话：
 * - `POST /delete-session/api/delete` HTTP 路由，供浏览器面板调用，请求体为
 *   `{ sessionId }`；
 * - `delete_archived_session` agent 工具，供模型调用，参数为单个 `sessionId`。
 *
 * 其余入口：
 * - `POST /delete-session/api/info` 查询持久化快照概要，只读；
 * - `POST /delete-session/api/preview` 预览前缀消息片段，只读；前缀读取失败时返回
 *   空 snippets 并附 readError；
 * - `GET /delete-session/api/export` 流式导出持久化文件，只读；
 * - `POST /delete-session/api/unarchive` 把会话移出归档集合；
 * - `POST /delete-session/api/import` 导入此前导出的会话产物，恢复存储并登记归档；
 * - `list_archived_sessions` agent 工具，只读列出归档集合中的全部会话；单个会话的
 *   片段读取失败以 snippetError 结算，其余会话继续处理；
 * - `import_session` agent 工具，按产物文件路径导入单个会话并登记归档，返回结构化
 *   结算结果。
 *
 * 删除语义：
 * - 目标必须位于工作区注册表的归档集合中，否则拒绝；
 * - 仍驻留在进程中的会话拒绝删除；
 * - 移除会话自有的存储目录（持久化日志），随后从所属工作区解绑该会话、向客户端发射
 *   `api-session/removed` 事件，并把会话 id 从归档集合中清除；
 * - 存储目录已不存在（例如早先被外部清理）时，清除所属工作区与归档集合中的引用并通知客户端。
 */
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { zstdDecompressSync } from 'node:zlib';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { inspectSessionFormatVersion, sessionFormatLogFilename } from '@deepseek-ai/dsh-session-format';
import { encodeSegment, exportDownloadName, findSessionDir, projectDirName } from './locate.js';

export { encodeSegment, exportDownloadName, findSessionDir };

export const name = 'delete-session';
export const inject = ['webServer', 'connection', 'sessions', 'sessionPersistence', 'workspaceRegistry', 'tools'];

const ROUTE_PATH = '/delete-session/api/delete';
const INFO_ROUTE_PATH = '/delete-session/api/info';
const PREVIEW_ROUTE_PATH = '/delete-session/api/preview';
const EXPORT_ROUTE_PATH = '/delete-session/api/export';
const UNARCHIVE_ROUTE_PATH = '/delete-session/api/unarchive';
const IMPORT_ROUTE_PATH = '/delete-session/api/import';
const MAX_BODY_BYTES = 65536;
const MAX_IMPORT_BODY_BYTES = 1024 * 1024 * 1024;
const ZSTD_MAGIC = 0x28b52ffd;
const PREFIX_EVENT_COUNT = 64;
const PREVIEW_MESSAGE_LIMIT = 3;
const PREVIEW_TEXT_LIMIT = 200;
const LIST_SNIPPET_TEXT_LIMIT = 100;

function writeJson(res, status, body) {
	const text = JSON.stringify(body);
	res.writeHead(status, {
		'content-type': 'application/json; charset=utf-8',
		'cache-control': 'no-store'
	});
	res.end(text);
}

/** 仅允许已鉴权的 owner Peer 访问插件路由。 */
function isOwnerPeer(peer) {
	return peer !== undefined && peer !== null && peer.principal?.kind === 'owner';
}

/** 读取请求正文并解析为 JSON，超过上限或格式非法都在此失败。 */
function readJsonBody(req) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let bytes = 0;
		req.on('data', (chunk) => {
			bytes += chunk.length;
			if (bytes > MAX_BODY_BYTES) {
				req.destroy();
				reject(new Error(`request body exceeds ${MAX_BODY_BYTES} bytes`));
				return;
			}
			chunks.push(chunk);
		});
		req.on('end', () => {
			try {
				resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
			} catch (error) {
				reject(error);
			}
		});
		req.on('error', reject);
	});
}

/** 读取原始请求正文（二进制），超过 limit 时以 code 为 `too-large` 的错误失败。 */
function readRawBody(req, limit) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let bytes = 0;
		req.on('data', (chunk) => {
			bytes += chunk.length;
			if (bytes > limit) {
				req.destroy();
				const error = new Error(`request body exceeds ${limit} bytes`);
				error.code = 'too-large';
				reject(error);
				return;
			}
			chunks.push(chunk);
		});
		req.on('end', () => resolve(Buffer.concat(chunks)));
		req.on('error', reject);
	});
}

/** 拼接 ContentBlock 数组中 text 块的 text 字段，忽略其他块类型。 */
function extractBlockText(content) {
	return content
		.filter((block) => block.type === 'text')
		.map((block) => block.text)
		.join('');
}

/** 按 seq 顺序取前若干条用户/助手消息，每段文本截断到 textLimit 字符。 */
function collectSnippets(events, messageLimit, textLimit) {
	const ordered = [...events].sort((left, right) => (left.seq < right.seq ? -1 : left.seq > right.seq ? 1 : 0));
	const snippets = [];
	for (const event of ordered) {
		if (snippets.length >= messageLimit) {
			break;
		}
		if (event.type === 'user/message') {
			snippets.push({ role: 'user', text: extractBlockText(event.data.content).slice(0, textLimit) });
		} else if (event.type === 'assistant/message') {
			snippets.push({ role: 'assistant', text: extractBlockText(event.data.message.content).slice(0, textLimit) });
		}
	}
	return snippets;
}

/** 取首条用户消息的文本并截断到 limit 字符，没有用户消息时返回 undefined。 */
function firstUserSnippet(events, limit) {
	const ordered = [...events].sort((left, right) => (left.seq < right.seq ? -1 : left.seq > right.seq ? 1 : 0));
	for (const event of ordered) {
		if (event.type === 'user/message') {
			return extractBlockText(event.data.content).slice(0, limit);
		}
	}
	return undefined;
}

export function apply(ctx) {
	const sessionRoot = () => {
		const configured = ctx.sessionPersistence.root;
		if (typeof configured !== 'string' || configured === '') {
			throw new Error('cannot resolve the session persistence root from the mounted sessionPersistence backend');
		}
		return configured;
	};

	/**
	 * 删除单个已归档会话，返回结算结果。三类拒绝（not-archived / session-live /
	 * storage-located-failed）不改动任何状态；文件系统错误同样结算为
	 * `delete-failed` 结果并附错误信息，调用方总能拿到结构化结果。
	 */
	async function deleteArchivedSession(sessionId) {
		try {
			if (!ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)) {
				return { sessionId, status: 'failed', code: 'not-archived', message: 'the session is not in the workspace archive set' };
			}
			if (ctx.sessions.get(sessionId) !== undefined) {
				return { sessionId, status: 'failed', code: 'session-live', message: 'the session is still loaded in this DSH process; close every window showing it (or restart DSH) and retry' };
			}
			const dir = await findSessionDir(sessionRoot(), sessionId);
			let status;
			if (dir !== undefined) {
				await rm(dir, { recursive: true, force: true });
				status = 'deleted';
			} else {
				const stored = await ctx.sessionPersistence.stat(sessionId);
				if (stored !== undefined) {
					return {
						sessionId,
						status: 'failed',
						code: 'storage-located-failed',
						message: 'the session still exists in session persistence but its storage directory was not found under the configured root'
					};
				}
				status = 'reference-cleared';
			}
			for (const workspace of ctx.workspaceRegistry.list()) {
				if (workspace.sessionIds.includes(sessionId)) {
					await workspace.detachSession(sessionId);
				}
			}
			ctx.emit('api-session/removed', sessionId);
			await ctx.workspaceRegistry.unarchiveSession(sessionId);
			return { sessionId, status };
		} catch (error) {
			return {
				sessionId,
				status: 'failed',
				code: 'delete-failed',
				message: error instanceof Error ? error.message : String(error)
			};
		}
	}

	/** 打开会话读取前缀事件并交给 collect 提取，读句柄在 finally 中关闭。 */
	async function withPrefixEvents(sessionId, collect) {
		const handle = await ctx.sessionPersistence.open(sessionId, 'read');
		try {
			const { events } = await handle.read(0, PREFIX_EVENT_COUNT);
			return collect(events);
		} finally {
			await handle.close();
		}
	}

	/**
	 * 导入单个会话产物文件到会话存储并登记归档，返回结算结果。产物解析失败
	 * 结算为 `bad-artifact`；同 id 已存在结算为 `already-exists` 且绝不覆盖；
	 * 文件系统与存储访问错误结算为 `restore-failed`；归档登记失败结算为
	 * `archive-failed`（存储已恢复，message 注明登记失败）。
	 */
	async function importSessionArtifact(buffer) {
		let compressed = false;
		let headerValue;
		try {
			if (buffer.length === 0) {
				return { status: 'failed', code: 'bad-artifact', message: 'the artifact file is empty' };
			}
			compressed = buffer.length >= 4 && buffer.readUInt32BE(0) === ZSTD_MAGIC;
			const text = compressed ? zstdDecompressSync(buffer).toString('utf8') : buffer.toString('utf8');
			const newlineIndex = text.indexOf('\n');
			headerValue = JSON.parse(newlineIndex === -1 ? text : text.slice(0, newlineIndex));
		} catch (error) {
			return { status: 'failed', code: 'bad-artifact', message: error instanceof Error ? error.message : String(error) };
		}
		const sessionId = headerValue?.id;
		if (typeof sessionId !== 'string' || sessionId === '') {
			return { status: 'failed', code: 'bad-artifact', message: 'the artifact header has no non-empty string id' };
		}
		const artifactCwd = headerValue?.cwd;
		if (artifactCwd !== undefined && (typeof artifactCwd !== 'string' || artifactCwd === '')) {
			return { sessionId, status: 'failed', code: 'bad-artifact', message: 'the artifact header cwd must be a non-empty string when present' };
		}
		let name;
		try {
			name = sessionFormatLogFilename(inspectSessionFormatVersion(headerValue)) + (compressed ? '.zstd' : '');
		} catch (error) {
			return { sessionId, status: 'failed', code: 'bad-artifact', message: error instanceof Error ? error.message : String(error) };
		}
		try {
			const root = sessionRoot();
			if ((await ctx.sessionPersistence.stat(sessionId)) !== undefined) {
				return { sessionId, status: 'failed', code: 'already-exists', message: 'a session with this id already exists in session persistence and will not be overwritten' };
			}
			if ((await findSessionDir(root, sessionId)) !== undefined) {
				return { sessionId, status: 'failed', code: 'already-exists', message: 'a storage directory for this session id already exists under the configured root and will not be overwritten' };
			}
			const dir = join(root, projectDirName(artifactCwd), encodeSegment(sessionId));
			await mkdir(dir, { recursive: true });
			const tempPath = join(dir, `import-${randomUUID()}.tmp`);
			await writeFile(tempPath, buffer);
			await rename(tempPath, join(dir, name));
		} catch (error) {
			return {
				sessionId,
				status: 'failed',
				code: 'restore-failed',
				message: error instanceof Error ? error.message : String(error)
			};
		}
		try {
			await ctx.workspaceRegistry.archiveSession(sessionId);
		} catch (error) {
			return {
				sessionId,
				status: 'failed',
				code: 'archive-failed',
				message: `the session storage was restored, but registering it in the workspace archive set failed: ${error instanceof Error ? error.message : String(error)}`,
				name
			};
		}
		return { sessionId, status: 'imported', name };
	}

	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: ROUTE_PATH,
		auth: 'required',
		handler: async (req, res, peer) => {
			if (!isOwnerPeer(peer)) {
				writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'forbidden' } });
				return;
			}
			if (req.method !== 'POST') {
				writeJson(res, 405, { ok: false, error: { code: 'method-error', message: 'method not allowed' } });
				return;
			}
			let payload;
			try {
				payload = await readJsonBody(req);
			} catch (error) {
				writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: error instanceof Error ? error.message : String(error) } });
				return;
			}
			const sessionId = payload === null || typeof payload !== 'object' ? undefined : payload.sessionId;
			if (typeof sessionId !== 'string' || sessionId === '') {
				writeJson(res, 400, {
					ok: false,
					error: { code: 'bad-request', message: 'sessionId must be a non-empty string' }
				});
				return;
			}
			try {
				const result = await deleteArchivedSession(sessionId);
				writeJson(res, 200, { ok: true, result });
			} catch (error) {
				writeJson(res, 500, { ok: false, error: { code: 'internal', message: error instanceof Error ? error.message : String(error) } });
			}
		}
	}), 'delete-session: /delete-session/api/delete route');

	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: INFO_ROUTE_PATH,
		auth: 'required',
		handler: async (req, res, peer) => {
			if (!isOwnerPeer(peer)) {
				writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'forbidden' } });
				return;
			}
			if (req.method !== 'POST') {
				writeJson(res, 405, { ok: false, error: { code: 'method-error', message: 'method not allowed' } });
				return;
			}
			let payload;
			try {
				payload = await readJsonBody(req);
			} catch (error) {
				writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: error instanceof Error ? error.message : String(error) } });
				return;
			}
			const sessionIds = payload === null || typeof payload !== 'object' ? undefined : payload.sessionIds;
			if (!Array.isArray(sessionIds) || sessionIds.length === 0 || sessionIds.some((id) => typeof id !== 'string' || id === '')) {
				writeJson(res, 400, {
					ok: false,
					error: { code: 'bad-request', message: 'sessionIds must be a non-empty array of non-empty strings' }
				});
				return;
			}
			try {
				const results = [];
				for (const sessionId of sessionIds) {
					const snapshot = await ctx.sessionPersistence.stat(sessionId);
					const entry = { sessionId, stored: snapshot !== undefined };
					// live 表示会话仍加载在当前 DSH 进程中（例如正被某个窗口打开），此时删除会被拒绝。
					entry.live = ctx.sessions.get(sessionId) !== undefined;
					if (snapshot !== undefined) {
						if (snapshot.sizeBytes !== undefined) entry.sizeBytes = snapshot.sizeBytes;
						if (snapshot.eventCount !== undefined) entry.eventCount = snapshot.eventCount;
						if (snapshot.header.createdAt !== undefined) entry.createdAt = snapshot.header.createdAt;
						if (snapshot.header.cwd !== undefined) entry.cwd = snapshot.header.cwd;
					}
					results.push(entry);
				}
				writeJson(res, 200, { ok: true, results });
			} catch (error) {
				writeJson(res, 500, { ok: false, error: { code: 'internal', message: error instanceof Error ? error.message : String(error) } });
			}
		}
	}), 'delete-session: /delete-session/api/info route');

	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: PREVIEW_ROUTE_PATH,
		auth: 'required',
		handler: async (req, res, peer) => {
			if (!isOwnerPeer(peer)) {
				writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'forbidden' } });
				return;
			}
			if (req.method !== 'POST') {
				writeJson(res, 405, { ok: false, error: { code: 'method-error', message: 'method not allowed' } });
				return;
			}
			let payload;
			try {
				payload = await readJsonBody(req);
			} catch (error) {
				writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: error instanceof Error ? error.message : String(error) } });
				return;
			}
			const sessionId = payload === null || typeof payload !== 'object' ? undefined : payload.sessionId;
			if (typeof sessionId !== 'string' || sessionId === '') {
				writeJson(res, 400, {
					ok: false,
					error: { code: 'bad-request', message: 'sessionId must be a non-empty string' }
				});
				return;
			}
			if (!ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)) {
				writeJson(res, 404, { ok: false, error: { code: 'not-archived', message: 'the session is not in the workspace archive set' } });
				return;
			}
			try {
				const snapshot = await ctx.sessionPersistence.stat(sessionId);
				const result = { sessionId, stored: snapshot !== undefined };
				if (snapshot !== undefined && snapshot.eventCount !== undefined) {
					result.eventCount = snapshot.eventCount;
				}
				result.snippets = [];
				if (snapshot !== undefined) {
					try {
						result.snippets = await withPrefixEvents(sessionId, (events) => collectSnippets(events, PREVIEW_MESSAGE_LIMIT, PREVIEW_TEXT_LIMIT));
					} catch (error) {
						result.readError = error instanceof Error ? error.message : String(error);
					}
				}
				writeJson(res, 200, { ok: true, result });
			} catch (error) {
				writeJson(res, 500, { ok: false, error: { code: 'internal', message: error instanceof Error ? error.message : String(error) } });
			}
		}
	}), 'delete-session: /delete-session/api/preview route');

	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: EXPORT_ROUTE_PATH,
		auth: 'required',
		handler: async (req, res, peer) => {
			if (!isOwnerPeer(peer)) {
				writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'forbidden' } });
				return;
			}
			if (req.method !== 'GET') {
				writeJson(res, 405, { ok: false, error: { code: 'method-error', message: 'method not allowed' } });
				return;
			}
			let sessionId;
			try {
				sessionId = new URL(req.url, 'http://localhost').searchParams.get('sessionId');
			} catch (error) {
				writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: error instanceof Error ? error.message : String(error) } });
				return;
			}
			if (typeof sessionId !== 'string' || sessionId === '') {
				writeJson(res, 400, {
					ok: false,
					error: { code: 'bad-request', message: 'sessionId query parameter must be a non-empty string' }
				});
				return;
			}
			if (!ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)) {
				writeJson(res, 404, { ok: false, error: { code: 'not-archived', message: 'the session is not in the workspace archive set' } });
				return;
			}
			try {
				const snapshot = await ctx.sessionPersistence.stat(sessionId);
				const location = snapshot === undefined ? undefined : snapshot.location;
				if (location === undefined || location.path === undefined || location.path === '') {
					writeJson(res, 404, {
						ok: false,
						error: { code: 'export-unavailable', message: 'the session has no materialized storage artifact to export' }
					});
					return;
				}
				const stream = createReadStream(location.path);
				const downloadName = exportDownloadName(sessionId, location.path);
				const asciiName = downloadName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
				res.writeHead(200, {
					'content-type': 'application/octet-stream',
					'content-disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
					'cache-control': 'no-store'
				});
				await pipeline(stream, res);
			} catch (error) {
				if (!res.headersSent) {
					writeJson(res, 500, { ok: false, error: { code: 'internal', message: error instanceof Error ? error.message : String(error) } });
				} else {
					res.destroy();
				}
			}
		}
	}), 'delete-session: /delete-session/api/export route');

	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: UNARCHIVE_ROUTE_PATH,
		auth: 'required',
		handler: async (req, res, peer) => {
			if (!isOwnerPeer(peer)) {
				writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'forbidden' } });
				return;
			}
			if (req.method !== 'POST') {
				writeJson(res, 405, { ok: false, error: { code: 'method-error', message: 'method not allowed' } });
				return;
			}
			let payload;
			try {
				payload = await readJsonBody(req);
			} catch (error) {
				writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: error instanceof Error ? error.message : String(error) } });
				return;
			}
			const sessionId = payload === null || typeof payload !== 'object' ? undefined : payload.sessionId;
			if (typeof sessionId !== 'string' || sessionId === '') {
				writeJson(res, 400, {
					ok: false,
					error: { code: 'bad-request', message: 'sessionId must be a non-empty string' }
				});
				return;
			}
			try {
				if (!ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)) {
					writeJson(res, 200, {
						ok: true,
						result: { sessionId, status: 'failed', code: 'not-archived', message: 'the session is not in the workspace archive set' }
					});
					return;
				}
				await ctx.workspaceRegistry.unarchiveSession(sessionId);
				writeJson(res, 200, { ok: true, result: { sessionId, status: 'restored' } });
			} catch (error) {
				writeJson(res, 500, { ok: false, error: { code: 'internal', message: error instanceof Error ? error.message : String(error) } });
			}
		}
	}), 'delete-session: /delete-session/api/unarchive route');

	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: IMPORT_ROUTE_PATH,
		auth: 'required',
		handler: async (req, res, peer) => {
			if (!isOwnerPeer(peer)) {
				writeJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'forbidden' } });
				return;
			}
			if (req.method !== 'POST') {
				writeJson(res, 405, { ok: false, error: { code: 'method-error', message: 'method not allowed' } });
				return;
			}
			let buffer;
			try {
				buffer = await readRawBody(req, MAX_IMPORT_BODY_BYTES);
			} catch (error) {
				if (error instanceof Error && error.code === 'too-large') {
					writeJson(res, 413, { ok: false, error: { code: 'too-large', message: error.message } });
				} else {
					writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: error instanceof Error ? error.message : String(error) } });
				}
				return;
			}
			if (buffer.length === 0) {
				writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: 'the request body must contain a session artifact' } });
				return;
			}
			try {
				const result = await importSessionArtifact(buffer);
				writeJson(res, 200, { ok: true, result });
			} catch (error) {
				writeJson(res, 500, { ok: false, error: { code: 'internal', message: error instanceof Error ? error.message : String(error) } });
			}
		}
	}), 'delete-session: /delete-session/api/import route');

	ctx.effect(() => ctx.tools.register(defineTool({
		name: 'delete_archived_session',
		description: 'Permanently delete one archived session: remove its stored conversation log and clear its workspace archive entry. Only a session currently in the workspace archive set can be deleted; a session still loaded in the running process is refused. This tool deletes exactly one session per call. Deletion cannot be undone.',
		parameters: {
			sessionId: {
				type: 'string',
				required: true,
				description: 'The session id to delete. It must currently be archived.'
			}
		},
		output: {
			schema: {
				type: 'object',
				additionalProperties: false,
				properties: {
					result: {
						type: 'object',
						required: true,
						description: 'The outcome for the requested session.',
						additionalProperties: false,
						properties: {
							sessionId: { type: 'string', required: true, description: 'The requested session id.' },
							status: {
								type: 'string',
								enum: ['deleted', 'reference-cleared', 'failed'],
								required: true,
								description: 'deleted: stored log removed and archive entry cleared; reference-cleared: no stored log existed and the archive entry was cleared; failed: nothing changed for this session.'
							},
							code: {
								type: 'string',
								enum: ['not-archived', 'session-live', 'storage-located-failed', 'delete-failed'],
								description: 'Failure kind when status is failed.'
							},
							message: { type: 'string', description: 'Human-readable failure detail when status is failed.' }
						}
					}
				}
			},
			render: (_args, value) => [{
				type: 'text',
				text: `${value.result.sessionId}: ${value.result.status}${value.result.code === undefined ? '' : ` (${value.result.code}: ${value.result.message})`}`
			}]
		},
		execute: async (args) => ({ result: await deleteArchivedSession(args.sessionId) })
	})), 'delete-session: delete_archived_session tool');

	ctx.effect(() => ctx.tools.register(defineTool({
		name: 'list_archived_sessions',
		description: 'Read-only tool: list every session currently in the workspace archive set. It never modifies any state. For each archived session it reports whether session persistence holds a snapshot, the snapshot numbers, and the first user message as a short snippet.',
		parameters: {},
		output: {
			schema: {
				type: 'object',
				additionalProperties: false,
				properties: {
					results: {
						type: 'array',
						required: true,
						description: 'One entry per session in the workspace archive set.',
						items: {
							type: 'object',
							additionalProperties: false,
							description: 'Snapshot overview for one archived session.',
							properties: {
								sessionId: { type: 'string', required: true, description: 'The archived session id.' },
								stored: { type: 'boolean', required: true, description: 'Whether session persistence returned a snapshot for this id.' },
								live: { type: 'boolean', required: true, description: 'Whether the session is currently loaded in this DSH process (for example open in a window); a loaded session cannot be deleted.' },
								createdAt: { type: 'number', description: 'Creation time from the stored header, when present.' },
								cwd: { type: 'string', description: 'Working directory from the stored header, when present.' },
								sizeBytes: { type: 'number', description: 'Physical artifact size from the snapshot, when present.' },
								eventCount: { type: 'number', description: 'Logical event count from the snapshot, when present.' },
								snippet: { type: 'string', description: 'First user message text truncated to 100 characters, when the readable prefix contains one.' },
								snippetError: { type: 'string', description: 'Error message when the prefix read failed for this session; snippet is omitted in that case.' }
							}
						}
					}
				}
			},
			render: (_args, value) => [{
				type: 'text',
				text: value.results.map((entry) => {
					const parts = [`stored=${entry.stored}`, `live=${entry.live}`];
					if (entry.sizeBytes !== undefined) parts.push(`sizeBytes=${entry.sizeBytes}`);
					if (entry.eventCount !== undefined) parts.push(`eventCount=${entry.eventCount}`);
					if (entry.snippetError !== undefined) parts.push(`snippetError=${entry.snippetError}`);
					return `${entry.sessionId}: ${parts.join(' ')}`;
				}).join('\n')
			}]
		},
		execute: async () => {
			const results = [];
			for (const sessionId of ctx.workspaceRegistry.archivedSessionIds) {
				const snapshot = await ctx.sessionPersistence.stat(sessionId);
				const entry = { sessionId, stored: snapshot !== undefined };
				// live 表示会话仍加载在当前 DSH 进程中（例如正被某个窗口打开），此时删除会被拒绝。
				entry.live = ctx.sessions.get(sessionId) !== undefined;
				if (snapshot !== undefined) {
					if (snapshot.header.createdAt !== undefined) entry.createdAt = snapshot.header.createdAt;
					if (snapshot.header.cwd !== undefined) entry.cwd = snapshot.header.cwd;
					if (snapshot.sizeBytes !== undefined) entry.sizeBytes = snapshot.sizeBytes;
					if (snapshot.eventCount !== undefined) entry.eventCount = snapshot.eventCount;
					try {
						const snippet = await withPrefixEvents(sessionId, (events) => firstUserSnippet(events, LIST_SNIPPET_TEXT_LIMIT));
						if (snippet !== undefined) entry.snippet = snippet;
					} catch (error) {
						entry.snippetError = error instanceof Error ? error.message : String(error);
					}
				}
				results.push(entry);
			}
			return { results };
		}
	})), 'delete-session: list_archived_sessions tool');

	ctx.effect(() => ctx.tools.register(defineTool({
		name: 'import_session',
		description: 'Restore one previously exported session artifact file into session storage and register the session in the workspace archive set. Import never overwrites: a session id that already exists in session persistence or already has a storage directory under the persistence root is refused.',
		parameters: {
			filePath: {
				type: 'string',
				required: true,
				description: 'Absolute path of the exported session artifact file to import.'
			}
		},
		output: {
			schema: {
				type: 'object',
				additionalProperties: false,
				properties: {
					result: {
						type: 'object',
						required: true,
						description: 'The outcome for the imported artifact.',
						additionalProperties: false,
						properties: {
							sessionId: { type: 'string', description: 'The session id read from the artifact header, when available.' },
							status: {
								type: 'string',
								enum: ['imported', 'failed'],
								required: true,
								description: 'imported: the artifact was restored into session storage and registered in the workspace archive set; failed: the import did not complete; code and message describe what happened.'
							},
							code: {
								type: 'string',
								enum: ['bad-artifact', 'already-exists', 'restore-failed', 'archive-failed'],
								description: 'Failure kind when status is failed.'
							},
							message: { type: 'string', description: 'Human-readable failure detail when status is failed.' },
							name: { type: 'string', description: 'The storage artifact filename written for this session, when the artifact was restored.' }
						}
					}
				}
			},
			render: (_args, value) => [{
				type: 'text',
				text: `${value.result.sessionId ?? '<unknown>'}: ${value.result.status}${value.result.code === undefined ? '' : ` (${value.result.code}: ${value.result.message})`}${value.result.name === undefined ? '' : ` [${value.result.name}]`}`
			}]
		},
		execute: async (args) => {
			let buffer;
			try {
				buffer = await readFile(args.filePath);
			} catch (error) {
				return { result: { status: 'failed', code: 'restore-failed', message: error instanceof Error ? error.message : String(error) } };
			}
			return { result: await importSessionArtifact(buffer) };
		}
	})), 'delete-session: import_session tool');
}
