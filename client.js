/**
 * delete-session 插件的浏览器半侧：
 * - 左侧栏 `sidebar.panellist` 入口图标；
 * - `main` 主面板：按工作区分组展示已归档会话，支持搜索过滤、折叠分组、
 *   大分组逐批挂载，并提供导出、取消归档、删除操作。
 *
 * 列表数据来自框架标准钩子 useWorkspaces / useSessions；行元信息来自
 * `POST /delete-session/api/info`，消息预览来自 `POST /delete-session/api/preview`；
 * 删除、取消归档、导出分别经对应宿主路由执行。
 */
window.__ModuleLoader__.load({
	id: 'delete-session',
	factory(require) {
		const React = require('react');
		const h = React.createElement;
		const NS = 'delete-session';
		const PANEL_ID = 'delete-session';
		/** 单个分组一次挂载的行数上限。 */
		const GROUP_PAGE_SIZE = 50;
		/** 消息预览最多展示的条数。 */
		const PREVIEW_LIMIT = 3;
		/** 预览文本的截断长度。 */
		const PREVIEW_TEXT_LIMIT = 140;
		/** 对话框内参与 Tab 循环的可聚焦元素选择器。 */
		const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

		const ZH = {
			panel: '已归档会话',
			subtitle: '删除后会话历史将被永久移除，且无法恢复。',
			loading: '正在加载…',
			empty: '没有已归档的会话。',
			noMatch: '无匹配',
			searchPlaceholder: '搜索标题、会话 id、工作目录',
			sortLabel: '排序',
			sortTimeDesc: '时间：从新到旧',
			sortTimeAsc: '时间：从旧到新',
			sortSizeDesc: '占用：从大到小',
			sortSizeAsc: '占用：从小到大',
			ungrouped: '未分组',
			count: '共 {count} 个',
			storageMissing: '存储已缺失',
			liveBadge: '使用中',
			liveWarning: '该会话仍加载在 DSH 进程中，删除会被拒绝。请先关闭打开它的窗口（或重启 DSH），再重试。',
			delete: '删除',
			deleting: '正在删除…',
			export: '导出',
			exporting: '正在导出…',
			exportAndDelete: '导出并删除',
			exportDeletedOne: '已导出并删除该会话。',
			exportFailed: '导出失败，未执行删除',
			unarchive: '取消归档',
			unarchiving: '正在取消归档…',
			unarchived: '已取消归档',
			unarchiveFailed: '取消归档失败。',
			importSession: '导入会话',
			importing: '正在导入…',
			importedOne: '已导入会话 {id}。',
			importFailed: '导入失败。',
			showMore: '显示更多',
			collapse: '折叠该分组',
			expand: '展开该分组',
			sessionId: '会话 id',
			created: '创建于 {time}',
			lastUpdated: '更新于 {time}',
			cwdLabel: '工作目录',
			sizeLabel: '占用',
			eventCount: '事件数',
			groupSizeTotal: '占用合计 {size}',
			preview: '预览',
			previewLoading: '正在加载预览…',
			previewUnavailable: '无法读取预览内容',
			previewEmpty: '暂无预览内容',
			roleUser: '用户',
			roleAssistant: '助手',
			confirmTitle: '确认删除',
			confirmBody: '即将永久删除该会话，操作无法撤销。',
			confirmCancel: '取消',
			deletedOne: '已删除该会话。',
			failedOne: '该会话删除失败。',
			failureNotArchived: '会话不在归档集合中。',
			failureSessionLive: '删除被拒绝：该会话仍加载在 DSH 进程中。请先关闭打开它的窗口（或重启 DSH），再重试。',
			failureStorageLocatedFailed: '找不到会话的存储目录。',
			failureDeleteFailed: '删除会话时出错。',
			failureBadArtifact: '会话文件无法解析。',
			failureAlreadyExists: '同 id 会话已存在，未覆盖。',
			failureRestoreFailed: '写入会话存储时出错。',
			failureArchiveFailed: '存储已恢复，但归档登记失败。'
		};

		const EN = {
			panel: 'Archived sessions',
			subtitle: 'Deleting removes the conversation history permanently. This cannot be undone.',
			loading: 'Loading…',
			empty: 'No archived sessions.',
			noMatch: 'No matches',
			searchPlaceholder: 'Search title, session id, working directory',
			sortLabel: 'Sort',
			sortTimeDesc: 'Time: newest first',
			sortTimeAsc: 'Time: oldest first',
			sortSizeDesc: 'Size: largest first',
			sortSizeAsc: 'Size: smallest first',
			ungrouped: 'Ungrouped',
			count: '{count} total',
			storageMissing: 'Storage missing',
			liveBadge: 'In use',
			liveWarning: 'This session is still loaded in the DSH process; deletion will be refused. Close every window showing it (or restart DSH) and retry.',
			delete: 'Delete',
			deleting: 'Deleting…',
			export: 'Export',
			exporting: 'Exporting…',
			exportAndDelete: 'Export and delete',
			exportDeletedOne: 'Exported and deleted the session.',
			exportFailed: 'Export failed; deletion was not performed.',
			unarchive: 'Unarchive',
			unarchiving: 'Unarchiving…',
			unarchived: 'Unarchived.',
			unarchiveFailed: 'Failed to unarchive the session.',
			importSession: 'Import session',
			importing: 'Importing…',
			importedOne: 'Imported session {id}.',
			importFailed: 'Failed to import the session.',
			showMore: 'Show more',
			collapse: 'Collapse group',
			expand: 'Expand group',
			sessionId: 'Session id',
			created: 'created {time}',
			lastUpdated: 'updated {time}',
			cwdLabel: 'Working directory',
			sizeLabel: 'Size',
			eventCount: 'Events',
			groupSizeTotal: 'Total size {size}',
			preview: 'Preview',
			previewLoading: 'Loading preview…',
			previewUnavailable: 'Preview unavailable',
			previewEmpty: 'No preview content',
			roleUser: 'User',
			roleAssistant: 'Assistant',
			confirmTitle: 'Confirm deletion',
			confirmBody: 'This session will be permanently deleted. This cannot be undone.',
			confirmCancel: 'Cancel',
			deletedOne: 'Session deleted.',
			failedOne: 'Failed to delete the session.',
			failureNotArchived: 'The session is not in the archive set.',
			failureSessionLive: 'Deletion refused: the session is still loaded in the DSH process. Close every window showing it (or restart DSH) and retry.',
			failureStorageLocatedFailed: 'The session storage directory could not be found.',
			failureDeleteFailed: 'Deletion of the session failed.',
			failureBadArtifact: 'The session file could not be parsed.',
			failureAlreadyExists: 'A session with the same id already exists; nothing was overwritten.',
			failureRestoreFailed: 'An error occurred while writing to the session storage.',
			failureArchiveFailed: 'The storage was restored, but archive registration failed.'
		};

		/** 失败错误码到本地化文案键的映射。 */
		const FAILURE_TEXT_KEYS = {
			'not-archived': 'failureNotArchived',
			'session-live': 'failureSessionLive',
			'storage-located-failed': 'failureStorageLocatedFailed',
			'delete-failed': 'failureDeleteFailed'
		};

		/** 导入失败错误码到本地化文案键的映射。 */
		const IMPORT_FAILURE_TEXT_KEYS = {
			'bad-artifact': 'failureBadArtifact',
			'already-exists': 'failureAlreadyExists',
			'restore-failed': 'failureRestoreFailed',
			'archive-failed': 'failureArchiveFailed'
		};

		/** 解析插件自身的宿主路由地址（兼容反向代理子路径部署）。 */
		function apiRouteUrl(path) {
			const base = new URL(document.baseURI);
			base.search = '';
			base.hash = '';
			if (!base.pathname.endsWith('/')) base.pathname += '/';
			return new URL(path.replace(/^\/+/, ''), base);
		}

		/** 导出接口地址，sessionId 作为 query 参数。 */
		function exportHrefOf(sessionId) {
			const url = apiRouteUrl('delete-session/api/export');
			url.search = '?sessionId=' + encodeURIComponent(sessionId);
			return url.toString();
		}

		function formatTime(ms) {
			try {
				return new Date(ms).toLocaleString();
			} catch {
				return String(ms);
			}
		}

		/** 把字节数格式化为 B/KB/MB 可读形式。 */
		function formatBytes(bytes) {
			if (!Number.isFinite(bytes) || bytes < 0) return null;
			if (bytes < 1024) return `${bytes} B`;
			if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
			return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
		}

		/** 预览文本按长度截断，完整内容放在 title 属性里。 */
		function truncateText(text) {
			const value = typeof text === 'string' ? text : '';
			return value.length > PREVIEW_TEXT_LIMIT ? value.slice(0, PREVIEW_TEXT_LIMIT) + '…' : value;
		}

		/** 按错误码取完整本地化文案；未知错误码退回调用方给定的文案键，传 null 时返回空串。 */
		function failureTextOf(t, result, fallbackKey = 'failureDeleteFailed') {
			const key = FAILURE_TEXT_KEYS[result.code] ?? fallbackKey;
			return key ? t(key) : '';
		}

		/** 排序键取值：时间维度用 updatedAt，占用维度用 sizeBytes，无效返回 null。 */
		function sortValueOf(row, dimension) {
			if (dimension === 'size') {
				return row.info && Number.isFinite(row.info.sizeBytes) ? row.info.sizeBytes : null;
			}
			return row.summary && Number.isFinite(row.summary.updatedAt) ? row.summary.updatedAt : null;
		}

		/** 次级排序：更新时间倒序，仍相等时按会话 id 升序。 */
		function compareByFallback(a, b) {
			const at = a.summary && Number.isFinite(a.summary.updatedAt) ? a.summary.updatedAt : undefined;
			const bt = b.summary && Number.isFinite(b.summary.updatedAt) ? b.summary.updatedAt : undefined;
			if (at !== bt) {
				if (at === undefined) return 1;
				if (bt === undefined) return -1;
				return bt - at;
			}
			if (a.id === b.id) return 0;
			return a.id < b.id ? -1 : 1;
		}

		/** 行比较器：排序键无效的行固定排在末尾，不随方向翻转；同键时走次级排序。 */
		function compareRows(a, b, sortBy) {
			const dimension = sortBy.startsWith('size') ? 'size' : 'time';
			const direction = sortBy.endsWith('asc') ? 1 : -1;
			const av = sortValueOf(a, dimension);
			const bv = sortValueOf(b, dimension);
			if (av === null || bv === null) {
				if (av === null && bv === null) return compareByFallback(a, b);
				return av === null ? 1 : -1;
			}
			if (av === bv) return compareByFallback(a, b);
			return av < bv ? -direction : direction;
		}

		/** 从 content-disposition 解析下载文件名，缺省退回会话 id。 */
		function downloadNameOf(sessionId, response) {
			const header = response.headers.get('content-disposition') || '';
			const starMatch = /filename\*=UTF-8''([^;]+)/i.exec(header);
			if (starMatch) return decodeURIComponent(starMatch[1].trim());
			const plainMatch = /filename="?([^";]+)"?/i.exec(header);
			if (plainMatch) return plainMatch[1].trim();
			return sessionId;
		}

		/** 通过临时 a[download] 元素触发浏览器下载。 */
		function triggerBlobDownload(blob, filename) {
			const href = URL.createObjectURL(blob);
			const anchor = document.createElement('a');
			anchor.href = href;
			anchor.download = filename;
			document.body.appendChild(anchor);
			anchor.click();
			anchor.remove();
			// 延迟 60 秒回收 objectURL，避免下载尚未开始就被回收。
			setTimeout(() => URL.revokeObjectURL(href), 60000);
		}

		/**
		 * 保存 blob：优先用 File System Access API 写盘，close 完成即写入完成；
		 * API 不可用时退回触发下载。用户取消保存选择返回 false，其余错误向上抛出。
		 */
		async function saveBlob(blob, filename) {
			if (typeof window.showSaveFilePicker !== 'function') {
				triggerBlobDownload(blob, filename);
				return true;
			}
			let handle;
			try {
				handle = await window.showSaveFilePicker({ suggestedName: filename });
			} catch (error) {
				// AbortError 表示保存选择被用户取消，如实按取消处理。
				if (error && error.name === 'AbortError') return false;
				throw error;
			}
			const writable = await handle.createWritable();
			await writable.write(blob);
			await writable.close();
			return true;
		}

		/** 让 Tab / Shift+Tab 的焦点在对话框内部循环。 */
		function trapTabKey(event, container) {
			const nodes = container ? Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)) : [];
			if (nodes.length === 0) {
				event.preventDefault();
				return;
			}
			const first = nodes[0];
			const last = nodes[nodes.length - 1];
			const active = document.activeElement;
			if (event.shiftKey) {
				if (active === first || !container.contains(active)) {
					event.preventDefault();
					last.focus();
				}
			} else if (active === last || !container.contains(active)) {
				event.preventDefault();
				first.focus();
			}
		}

		function PanelIcon({ size }) {
			return h('svg', {
				viewBox: '0 0 24 24',
				width: size,
				height: size,
				fill: 'none',
				stroke: 'currentColor',
				strokeWidth: 1.7,
				strokeLinecap: 'round',
				strokeLinejoin: 'round',
				'aria-hidden': true,
				style: { display: 'block' }
			},
			h('path', { d: 'M4 7h16' }),
			h('path', { d: 'M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }),
			h('path', { d: 'M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12' }),
			h('path', { d: 'M10 11v6' }),
			h('path', { d: 'M14 11v6' }));
		}

		function Row({ t, row, pending, unarchiving, onDelete, onUnarchive }) {
			const summary = row.summary;
			const info = row.info;
			const title = summary ? summary.displayTitle : row.id;
			const meta = [];
			if (summary && Number.isFinite(summary.updatedAt)) meta.push(t('lastUpdated', { time: formatTime(summary.updatedAt) }));
			if (summary && summary.cwd) meta.push(summary.cwd);
			if (!summary) meta.push(t('storageMissing'));
			// 「使用中」徽标：会话仍加载在 DSH 进程中，title 提示说明删除会被拒绝。
			if (info && info.live === true) meta.push(h('span', { key: 'live', title: t('liveWarning') }, t('liveBadge')));
			const sizeText = info && Number.isFinite(info.sizeBytes) ? formatBytes(info.sizeBytes) : null;
			if (sizeText) meta.push(`${t('sizeLabel')} ${sizeText}`);
			if (info && Number.isFinite(info.eventCount)) meta.push(`${t('eventCount')} ${info.eventCount}`);
			return h('div', { className: 'dshds-row', key: row.id },
				h('div', { className: 'dshds-row-main' },
					h('div', { className: summary ? 'dshds-row-title' : 'dshds-row-title dshds-row-id', title }, title),
					meta.length > 0 ? h('div', { className: 'dshds-row-meta' }, meta.map((item, index) => h(React.Fragment, { key: index }, index > 0 ? ' · ' : '', item))) : null),
				h('div', { className: 'dshds-row-actions' },
					info && info.stored === true
						? h('a', {
							className: 'dshds-btn',
							href: exportHrefOf(row.id),
							download: ''
						}, t('export'))
						: null,
					h('button', {
						type: 'button',
						className: 'dshds-btn',
						disabled: pending || unarchiving,
						onClick: () => onUnarchive(row)
					}, unarchiving ? t('unarchiving') : t('unarchive')),
					h('button', {
						type: 'button',
						className: 'dshds-btn-danger',
						disabled: pending || unarchiving,
						onClick: (event) => onDelete(row, event.currentTarget)
					}, pending ? t('deleting') : t('delete'))));
		}

		function Group({ t, groupKey, title, path, rows, collapsed, onToggle, visibleCount, onShowMore, pendingIds, unarchivePendingIds, onDelete, onUnarchive }) {
			let totalBytes = 0;
			let hasSize = false;
			for (const row of rows) {
				if (row.info && Number.isFinite(row.info.sizeBytes)) {
					totalBytes += row.info.sizeBytes;
					hasSize = true;
				}
			}
			const visibleRows = collapsed ? [] : rows.slice(0, visibleCount);
			return h('section', { className: 'dshds-group' },
				h('div', { className: 'dshds-group-header' },
					h('button', {
						type: 'button',
						className: 'dshds-group-toggle',
						'aria-expanded': collapsed ? 'false' : 'true',
						'aria-label': collapsed ? t('expand') : t('collapse'),
						title: collapsed ? t('expand') : t('collapse'),
						onClick: () => onToggle(groupKey)
					}, h('span', { 'aria-hidden': true }, collapsed ? '▸' : '▾')),
					h('span', { className: 'dshds-group-title', title: path }, title),
					h('span', { className: 'dshds-group-count' }, String(rows.length)),
					hasSize ? h('span', { className: 'dshds-group-size' }, t('groupSizeTotal', { size: formatBytes(totalBytes) })) : null),
				visibleRows.map((row) => h(Row, {
					key: row.id,
					t,
					row,
					pending: pendingIds.has(row.id),
					unarchiving: unarchivePendingIds.has(row.id),
					onDelete,
					onUnarchive
				})),
				!collapsed && rows.length > visibleCount
					? h('button', {
						type: 'button',
						className: 'dshds-btn dshds-show-more',
						onClick: () => onShowMore(groupKey, visibleCount)
					}, t('showMore'))
					: null);
		}

		function ConfirmDialog({ t, row, info, triggerRef, onConfirm, onCancel }) {
			const cancelRef = React.useRef(null);
			const modalRef = React.useRef(null);
			const closedRef = React.useRef(false);
			const [preview, setPreview] = React.useState({ phase: 'loading', result: null });
			const [exporting, setExporting] = React.useState(false);
			const [exportError, setExportError] = React.useState(null);

			// 打开对话框即查询消息预览。
			React.useEffect(() => {
				let cancelled = false;
				setPreview({ phase: 'loading', result: null });
				(async () => {
					try {
						const response = await fetch(apiRouteUrl('delete-session/api/preview'), {
							method: 'POST',
							headers: { 'content-type': 'application/json' },
							body: JSON.stringify({ sessionId: row.id })
						});
						const body = await response.json();
						if (cancelled) return;
						if (!response.ok || body.ok !== true || !body.result) {
							setPreview({ phase: 'failed', result: null });
							return;
						}
						setPreview({ phase: 'ready', result: body.result });
					} catch {
						if (!cancelled) setPreview({ phase: 'failed', result: null });
					}
				})();
				return () => { cancelled = true; };
			}, [row.id]);

			// 初始聚焦取消按钮；关闭后把焦点交回触发删除的按钮，并标记对话框已关闭。
			React.useEffect(() => {
				cancelRef.current?.focus();
				return () => {
					closedRef.current = true;
					const trigger = triggerRef.current;
					if (trigger && typeof trigger.focus === 'function') trigger.focus();
				};
			}, []);

			const summary = row.summary;
			const previewResult = preview.phase === 'ready' ? preview.result : null;
			// 任一来源确认有存储、或没有任何来源确认无存储时，一律按有存储处理（删除前先导出），
			// 避免查询失败或尚未返回时跳过导出前置。
			const storedTrue = (info && info.stored === true) || (previewResult && previewResult.stored === true);
			const storedFalse = (info && info.stored === false) || (previewResult && previewResult.stored === false);
			const stored = storedTrue || !storedFalse;

			const details = [];
			details.push(`${t('sessionId')}: ${row.id}`);
			if (info && info.createdAt != null) details.push(t('created', { time: formatTime(info.createdAt) }));
			if (summary && Number.isFinite(summary.updatedAt)) details.push(t('lastUpdated', { time: formatTime(summary.updatedAt) }));
			const cwd = (summary && summary.cwd) || (info && info.cwd) || null;
			if (cwd) details.push(`${t('cwdLabel')}: ${cwd}`);
			const sizeText = info && Number.isFinite(info.sizeBytes) ? formatBytes(info.sizeBytes) : null;
			if (sizeText) details.push(`${t('sizeLabel')}: ${sizeText}`);
			const eventCount = info && Number.isFinite(info.eventCount)
				? info.eventCount
				: (previewResult && Number.isFinite(previewResult.eventCount) ? previewResult.eventCount : null);
			if (eventCount !== null) details.push(`${t('eventCount')}: ${eventCount}`);

			// readError 表示存储存在但内容读不了，与内容为空区分开。
			const readError = previewResult && previewResult.readError ? String(previewResult.readError) : '';

			const snippets = previewResult && Array.isArray(previewResult.snippets)
				? previewResult.snippets.slice(0, PREVIEW_LIMIT)
				: [];

			// 导出并删除：导出内容完整保存之后才发删除请求。
			const handleExportDelete = async () => {
				setExportError(null);
				setExporting(true);
				try {
					const response = await fetch(exportHrefOf(row.id));
					if (!response.ok) {
						const body = await response.json();
						setExportError(body && body.error && body.error.message ? body.error.message : `HTTP ${response.status}`);
						return;
					}
					const blob = await response.blob();
					const saved = await saveBlob(blob, downloadNameOf(row.id, response));
					if (!saved) return;
					// 保存完成前对话框若已被关闭，文件保留，删除请求不再发出。
					if (closedRef.current) return;
					onConfirm('export');
				} catch (error) {
					setExportError(String(error && error.message ? error.message : error));
				} finally {
					setExporting(false);
				}
			};

			// 直接删除：不做导出。
			const handleDelete = () => {
				onConfirm('delete');
			};

			return h('div', {
				className: 'dshds-modal-overlay',
				onClick: onCancel
			},
			h('div', { className: 'dshds-modal-scrim', 'aria-hidden': true }),
			h('div', {
				className: 'dshds-modal',
				role: 'dialog',
				'aria-modal': 'true',
				'aria-label': t('confirmTitle'),
				tabIndex: -1,
				ref: modalRef,
				onClick: (event) => event.stopPropagation(),
				onKeyDown: (event) => {
					if (event.key === 'Escape') {
						onCancel();
						return;
					}
					if (event.key === 'Tab') trapTabKey(event, modalRef.current);
				}
			},
			h('h2', { className: 'dshds-modal-title' }, t('confirmTitle')),
			h('p', { className: 'dshds-modal-body' }, t('confirmBody')),
			h('ul', { className: 'dshds-modal-list' },
				h('li', { title: row.id }, summary ? summary.displayTitle : row.id)),
			h('ul', { className: 'dshds-modal-details' },
				// 「使用中」警示行：醒目提示删除会被拒绝；删除按钮保持可用，服务端守卫是权威判定。
				info && info.live === true
					? h('li', { key: 'live-warning', className: 'dshds-modal-live-warning', role: 'alert' }, t('liveWarning'))
					: null,
				details.map((text, index) => h('li', { key: index }, text))),
			h('div', { className: 'dshds-modal-preview' },
				h('div', { className: 'dshds-modal-preview-title' }, t('preview')),
				preview.phase === 'loading'
					? h('div', { className: 'dshds-preview-empty' }, t('previewLoading'))
					: preview.phase === 'failed' || readError
						? h('div', {
							className: 'dshds-preview-empty',
							title: readError || undefined
						}, t('previewUnavailable'))
						: snippets.length === 0
							? h('div', { className: 'dshds-preview-empty' }, t('previewEmpty'))
							: snippets.map((snippet, index) => h('div', { className: 'dshds-preview-item', key: index },
								h('span', { className: 'dshds-preview-role' },
									snippet && snippet.role === 'user' ? t('roleUser')
										: snippet && snippet.role === 'assistant' ? t('roleAssistant')
											: ''),
								h('span', {
									className: 'dshds-preview-text',
									title: snippet && snippet.text ? snippet.text : ''
								}, truncateText(snippet && snippet.text)))),
			exportError
				? h('div', { className: 'dshds-modal-error', role: 'alert', title: exportError }, t('exportFailed'))
				: null,
			h('div', { className: 'dshds-modal-actions' },
				h('button', {
					type: 'button',
					className: 'dshds-btn',
					ref: cancelRef,
					disabled: exporting,
					onClick: onCancel
				}, t('confirmCancel')),
				stored
					? h('button', {
						type: 'button',
						className: 'dshds-btn-danger',
						disabled: exporting,
						onClick: handleExportDelete
					}, exporting ? t('exporting') : t('exportAndDelete'))
					: null,
				h('button', {
					type: 'button',
					className: 'dshds-btn-danger-solid',
					disabled: exporting,
					onClick: handleDelete
				}, t('delete'))))));
		}

		function DeleteSessionPage({ t, useSessions, useWorkspaces }) {
			const sessions = useSessions((snapshot) => snapshot);
			const workspaces = useWorkspaces((snapshot) => snapshot);
			const [removedLocally, setRemovedLocally] = React.useState(() => new Set());
			const [pendingIds, setPendingIds] = React.useState(() => new Set());
			const [unarchivePendingIds, setUnarchivePendingIds] = React.useState(() => new Set());
			const [confirmRow, setConfirmRow] = React.useState(null);
			const [banner, setBanner] = React.useState(null);
			const [query, setQuery] = React.useState('');
			const [sortBy, setSortBy] = React.useState('time-desc');
			const [infoById, setInfoById] = React.useState(() => new Map());
			const [collapsedKeys, setCollapsedKeys] = React.useState(() => new Set());
			const [visibleCounts, setVisibleCounts] = React.useState(() => new Map());
			const [importing, setImporting] = React.useState(false);
			const triggerRef = React.useRef(null);
			const requestedInfoIdsRef = React.useRef(new Set());
			const importInputRef = React.useRef(null);

			const loading = sessions.phase !== 'ready' || workspaces.phase !== 'ready';

			const archivedIds = React.useMemo(
				() => (loading ? [] : workspaces.archivedSessionIds.filter((id) => !removedLocally.has(id))),
				[loading, workspaces, removedLocally]
			);
			const archivedKey = archivedIds.join('\u0000');

			// 面板列表就绪后批量查询一次行元信息；查询不阻塞渲染，结果随状态更新并入。
			React.useEffect(() => {
				if (loading) return;
				const missing = archivedIds.filter((id) => !requestedInfoIdsRef.current.has(id));
				if (missing.length === 0) return;
				missing.forEach((id) => requestedInfoIdsRef.current.add(id));
				(async () => {
					try {
						const response = await fetch(apiRouteUrl('delete-session/api/info'), {
							method: 'POST',
							headers: { 'content-type': 'application/json' },
							body: JSON.stringify({ sessionIds: missing })
						});
						const body = await response.json();
						if (!response.ok || body.ok !== true || !Array.isArray(body.results)) {
							// 查询失败静默忽略：行 meta 保持原样，重新查询推迟到下次列表变化。
							missing.forEach((id) => requestedInfoIdsRef.current.delete(id));
							return;
						}
						setInfoById((prev) => {
							const next = new Map(prev);
							for (const entry of body.results) {
								if (entry && typeof entry.sessionId === 'string') next.set(entry.sessionId, entry);
							}
							return next;
						});
					} catch {
						// 查询失败静默忽略：行 meta 保持原样，重新查询推迟到下次列表变化。
						missing.forEach((id) => requestedInfoIdsRef.current.delete(id));
					}
				})();
			}, [loading, archivedKey]);

			const { groups, ungroupedRows, total } = React.useMemo(() => {
				const archivedSet = new Set(archivedIds);
				const keyword = query.trim().toLowerCase();
				const rowOf = (id) => ({ id, summary: sessions.byId[id], info: infoById.get(id) });
				const matchRow = (row) => {
					if (!keyword) return true;
					const summary = row.summary;
					const haystack = [
						row.id,
						summary && summary.displayTitle,
						summary && summary.title,
						summary && summary.cwd,
						row.info && row.info.cwd
					].filter(Boolean).join('\n').toLowerCase();
					return haystack.includes(keyword);
				};
				const rowsOf = (ids) => ids
					.map(rowOf)
					.sort((a, b) => compareRows(a, b, sortBy))
					.filter(matchRow);
				const covered = new Set();
				const wsGroups = [];
				for (const workspace of workspaces.items) {
					const ids = workspace.sessionIds.filter((id) => archivedSet.has(id));
					if (ids.length === 0) continue;
					ids.forEach((id) => covered.add(id));
					const rows = rowsOf(ids);
					if (rows.length === 0) continue;
					wsGroups.push({ key: workspace.workspaceId, title: workspace.title, path: workspace.path, rows });
				}
				const ungrouped = rowsOf(archivedIds.filter((id) => !covered.has(id)));
				const matched = wsGroups.reduce((count, group) => count + group.rows.length, 0) + ungrouped.length;
				return { groups: wsGroups, ungroupedRows: ungrouped, total: matched };
			}, [archivedIds, sessions, workspaces, query, sortBy, infoById]);

			const toggleGroup = React.useCallback((key) => {
				setCollapsedKeys((prev) => {
					const next = new Set(prev);
					if (next.has(key)) next.delete(key);
					else next.add(key);
					return next;
				});
			}, []);

			const showMoreRows = React.useCallback((key, current) => {
				setVisibleCounts((prev) => new Map(prev).set(key, current + GROUP_PAGE_SIZE));
			}, []);

			const requestDelete = React.useCallback((row, triggerEl) => {
				triggerRef.current = triggerEl || null;
				setBanner(null);
				setConfirmRow(row);
			}, []);

			const performDelete = React.useCallback(async (row, origin) => {
				setConfirmRow(null);
				setPendingIds((prev) => new Set([...prev, row.id]));
				try {
					const response = await fetch(apiRouteUrl('delete-session/api/delete'), {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ sessionId: row.id })
					});
					const body = await response.json();
					if (!response.ok || body.ok !== true) {
						throw new Error(body && body.error && body.error.message ? body.error.message : `HTTP ${response.status}`);
					}
					const result = body.result;
					if (result.status === 'failed') {
						setBanner({
							kind: 'error',
							text: `${t('failedOne')} ${failureTextOf(t, result)}`,
							detail: result.message || ''
						});
					} else {
						setRemovedLocally((prev) => new Set([...prev, row.id]));
						setBanner({ kind: 'success', text: origin === 'export' ? t('exportDeletedOne') : t('deletedOne') });
					}
				} catch (error) {
					setBanner({
						kind: 'error',
						text: t('failedOne'),
						detail: String(error && error.message ? error.message : error)
					});
				} finally {
					setPendingIds((prev) => {
						const next = new Set(prev);
						next.delete(row.id);
						return next;
					});
				}
			}, [t]);

			const performUnarchive = React.useCallback(async (row) => {
				setBanner(null);
				setUnarchivePendingIds((prev) => new Set([...prev, row.id]));
				try {
					const response = await fetch(apiRouteUrl('delete-session/api/unarchive'), {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ sessionId: row.id })
					});
					const body = await response.json();
					if (!response.ok || body.ok !== true) {
						throw new Error(body && body.error && body.error.message ? body.error.message : `HTTP ${response.status}`);
					}
					const result = body.result;
					if (result.status === 'restored') {
						setRemovedLocally((prev) => new Set([...prev, row.id]));
						setBanner({ kind: 'success', text: t('unarchived') });
					} else {
						setBanner({
							kind: 'error',
							text: [t('unarchiveFailed'), failureTextOf(t, result, null)].filter(Boolean).join(' '),
							detail: result.message || ''
						});
					}
				} catch (error) {
					setBanner({
						kind: 'error',
						text: t('unarchiveFailed'),
						detail: String(error && error.message ? error.message : error)
					});
				} finally {
					setUnarchivePendingIds((prev) => {
						const next = new Set(prev);
						next.delete(row.id);
						return next;
					});
				}
			}, [t]);

			// 导入会话：文件原始字节发给宿主，由宿主解析产物并登记归档。
			const performImport = React.useCallback(async (file) => {
				setBanner(null);
				setImporting(true);
				try {
					const buffer = await file.arrayBuffer();
					const response = await fetch(apiRouteUrl('delete-session/api/import'), {
						method: 'POST',
						headers: { 'content-type': 'application/octet-stream' },
						body: buffer
					});
					const body = await response.json();
					if (!response.ok || body.ok !== true) {
						setBanner({
							kind: 'error',
							text: t('importFailed'),
							detail: body && body.error && body.error.message ? body.error.message : `HTTP ${response.status}`
						});
						return;
					}
					const result = body.result;
					if (result.status === 'imported') {
						// 此前被本地隐藏的同 id 行恢复显示；归档集合的推送更新由工作区 store 承接。
						setRemovedLocally((prev) => {
							if (!prev.has(result.sessionId)) return prev;
							const next = new Set(prev);
							next.delete(result.sessionId);
							return next;
						});
						setBanner({ kind: 'success', text: t('importedOne', { id: result.sessionId }) });
					} else {
						const codeKey = IMPORT_FAILURE_TEXT_KEYS[result.code];
						setBanner({
							kind: 'error',
							text: [t('importFailed'), codeKey ? t(codeKey) : ''].filter(Boolean).join(' '),
							detail: result.message || ''
						});
					}
				} catch (error) {
					setBanner({ kind: 'error', text: t('importFailed'), detail: String(error && error.message ? error.message : error) });
				} finally {
					setImporting(false);
					// 清空文件输入，便于重复选择同一文件。
					if (importInputRef.current) importInputRef.current.value = '';
				}
			}, [t]);

			const handleImportFile = React.useCallback((event) => {
				const file = event.target.files && event.target.files[0];
				if (!file) return;
				performImport(file);
			}, [performImport]);

			const hasQuery = query.trim() !== '';
			const allGroups = ungroupedRows.length > 0
				? [...groups, { key: '__ungrouped__', title: t('ungrouped'), path: null, rows: ungroupedRows }]
				: groups;

			const page = h('div', { className: 'dshds-page' },
				h('style', null, PAGE_CSS),
				h('header', { className: 'dshds-header' },
					h('h1', { className: 'dshds-title' }, t('panel')),
					h('span', { className: 'dshds-header-count' }, t('count', { count: total })),
					h('p', { className: 'dshds-subtitle' }, t('subtitle')),
					h('div', { className: 'dshds-header-tools' },
						h('input', {
							className: 'dshds-search',
							type: 'search',
							value: query,
							placeholder: t('searchPlaceholder'),
							'aria-label': t('searchPlaceholder'),
							onChange: (event) => setQuery(event.target.value)
						}),
						h('select', {
							className: 'dshds-sort',
							value: sortBy,
							'aria-label': t('sortLabel'),
							onChange: (event) => setSortBy(event.target.value)
						},
						h('option', { value: 'time-desc' }, t('sortTimeDesc')),
						h('option', { value: 'time-asc' }, t('sortTimeAsc')),
						h('option', { value: 'size-desc' }, t('sortSizeDesc')),
						h('option', { value: 'size-asc' }, t('sortSizeAsc'))),
						h('button', {
							type: 'button',
							className: 'dshds-btn',
							disabled: importing,
							onClick: () => importInputRef.current && importInputRef.current.click()
						}, importing ? t('importing') : t('importSession')),
						h('input', {
							className: 'dshds-file-input',
							type: 'file',
							ref: importInputRef,
							'aria-hidden': 'true',
							tabIndex: -1,
							onChange: handleImportFile
						}))),
				banner ? h('div', {
					className: banner.kind === 'error' ? 'dshds-banner dshds-banner-error' : 'dshds-banner dshds-banner-success',
					role: banner.kind === 'error' ? 'alert' : 'status'
				},
				h('span', {
					className: 'dshds-banner-text',
					title: banner.detail || undefined
				}, banner.text),
				h('button', {
					type: 'button',
					className: 'dshds-banner-close',
					'aria-label': 'close',
					onClick: () => setBanner(null)
				}, '×')) : null,
				loading
					? h('div', { className: 'dshds-empty' }, t('loading'))
					: allGroups.length === 0
						? h('div', { className: 'dshds-empty' }, hasQuery ? t('noMatch') : t('empty'))
						: h('div', { className: 'dshds-scroll' },
							allGroups.map((group) => h(Group, {
								key: group.key,
								t,
								groupKey: group.key,
								title: group.title,
								path: group.path,
								rows: group.rows,
								collapsed: collapsedKeys.has(group.key),
								onToggle: toggleGroup,
								visibleCount: visibleCounts.get(group.key) ?? GROUP_PAGE_SIZE,
								onShowMore: showMoreRows,
								pendingIds,
								unarchivePendingIds,
								onDelete: requestDelete,
								onUnarchive: performUnarchive
							}))),
				confirmRow ? h(ConfirmDialog, {
					t,
					row: confirmRow,
					info: infoById.get(confirmRow.id),
					triggerRef,
					onConfirm: (origin) => performDelete(confirmRow, origin),
					onCancel: () => setConfirmRow(null)
				}) : null);

			return page;
		}

		const PAGE_CSS = `
.dshds-page { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 13px; }
.dshds-header { padding: 20px 24px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dshds-title { margin: 0; font-size: 18px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dshds-header-count { margin-left: 10px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dshds-subtitle { margin: 8px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dshds-header-tools { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.dshds-search { flex: 1; min-width: 0; box-sizing: border-box; padding: 5px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12px; }
.dshds-sort { flex: none; box-sizing: border-box; padding: 5px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12px; cursor: pointer; }
.dshds-sort:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color); outline-offset: 1px; }
.dshds-file-input { display: none; }
.dshds-search::placeholder { color: var(--dsw-alias-label-tertiary); }
.dshds-search:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color); outline-offset: 1px; }
.dshds-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 16px 24px; }
.dshds-empty { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-tertiary); }
.dshds-group { margin-top: 16px; }
.dshds-group-header { display: flex; align-items: center; gap: 8px; padding: 6px 8px; }
.dshds-group-toggle { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: none; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); font-size: 10px; line-height: 1; cursor: pointer; }
.dshds-group-toggle:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshds-group-toggle:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color); outline-offset: 1px; }
.dshds-group-title { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.dshds-group-count { flex: none; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dshds-group-size { flex: none; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dshds-show-more { margin: 4px 8px 0 40px; }
.dshds-row { display: flex; align-items: center; gap: 12px; padding: 8px 8px 8px 12px; border-radius: var(--dsw-radius-md); }
.dshds-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dshds-row-main { flex: 1; min-width: 0; }
.dshds-row-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); }
.dshds-row-id { font-family: var(--dsw-font-mono); font-size: 12px; }
.dshds-row-meta { margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dshds-row-actions { flex: none; display: flex; align-items: center; gap: 6px; }
.dshds-btn, .dshds-btn-danger, .dshds-btn-danger-solid { flex: none; padding: 4px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-primary); font-size: 12px; cursor: pointer; }
.dshds-btn:hover:enabled { background: var(--dsw-alias-interactive-bg-hover); }
.dshds-btn-danger { border-color: transparent; color: var(--dsw-alias-state-error-primary); }
.dshds-btn-danger:hover:enabled { background: var(--dsw-alias-interactive-bg-hover-danger); }
.dshds-btn-danger-solid { border-color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-label-primary-foreground); }
.dshds-btn-danger-solid:hover:enabled { opacity: 0.88; }
.dshds-btn:disabled, .dshds-btn-danger:disabled, .dshds-btn-danger-solid:disabled { opacity: 0.5; cursor: default; }
.dshds-btn:focus-visible, .dshds-btn-danger:focus-visible, .dshds-btn-danger-solid:focus-visible, .dshds-banner-close:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color); outline-offset: 1px; }
a.dshds-btn { display: inline-flex; align-items: center; text-decoration: none; }
.dshds-banner { display: flex; align-items: flex-start; gap: 8px; margin: 12px 24px 0; padding: 8px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); font-size: 12px; }
.dshds-banner-error { color: var(--dsw-alias-state-error-primary); }
.dshds-banner-success { color: var(--dsw-alias-state-success-primary); }
.dshds-banner-text { flex: 1; white-space: pre-wrap; word-break: break-word; }
.dshds-banner-close { flex: none; border: none; background: transparent; color: inherit; font-size: 14px; line-height: 1; cursor: pointer; padding: 2px 4px; }
.dshds-modal-overlay { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; z-index: 20; }
.dshds-modal-scrim { position: absolute; inset: 0; background: var(--dsw-alias-bg-base); opacity: 0.72; }
.dshds-modal { position: relative; z-index: 21; width: min(440px, calc(100% - 48px)); max-height: calc(100% - 48px); overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding: 20px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-2); box-shadow: var(--dsw-elevation-prominent); }
.dshds-modal-title { margin: 0; font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dshds-modal-body { margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dshds-modal-list { margin: 0; padding-left: 18px; font-size: 12px; color: var(--dsw-alias-label-primary); overflow-y: auto; }
.dshds-modal-list li { margin: 2px 0; word-break: break-all; }
.dshds-modal-details { margin: 0; padding: 0; list-style: none; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dshds-modal-details li { margin: 2px 0; word-break: break-all; }
.dshds-modal-live-warning { color: var(--dsw-alias-state-error-primary); font-weight: 600; }
.dshds-modal-preview { display: flex; flex-direction: column; gap: 6px; }
.dshds-modal-preview-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.dshds-preview-item { display: flex; gap: 8px; align-items: baseline; min-width: 0; }
.dshds-preview-role { flex: none; padding: 1px 6px; border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); font-size: 11px; }
.dshds-preview-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--dsw-alias-label-primary); }
.dshds-preview-empty { font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dshds-modal-error { padding: 6px 10px; border: 1px solid var(--dsw-alias-state-error-primary); border-radius: var(--dsw-radius-sm); color: var(--dsw-alias-state-error-primary); font-size: 12px; }
.dshds-modal-actions { display: flex; justify-content: flex-end; gap: 8px; }
`;

		return {
			inject: ['slots', 'locale'],
			apply(ctx) {
				ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'delete-session: locale dictionary');
				const t = ctx.locale.bind(NS);
				ctx.slots.inject('main', () => ctx.slots.register({
					name: 'main',
					key: PANEL_ID,
					locale: NS
				}, DeleteSessionPage));
				ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
					name: 'sidebar.panellist',
					id: PANEL_ID,
					order: 100,
					locale: NS,
					label: () => t('panel')
				}, PanelIcon));
			}
		};
	}
});
