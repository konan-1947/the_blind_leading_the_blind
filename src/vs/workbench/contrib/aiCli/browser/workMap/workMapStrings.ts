/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../../nls.js';
import { IWorkMapApproach, WorkMapApproachStatus, WorkMapStatus } from '../../../../../platform/aiCli/common/workMap.js';
import { IWorkMapCounts, IWorkMapNode, WorkMapColumns, WorkMapDays, WorkMapLevel } from '../../common/workMapModel.js';

/** Every text of the work map view, in one place so that the wording is easy to change */

export const STATUS_WORD: Record<WorkMapStatus, string> = {
	needs_user: localize('aiCli.workMap.needsUser', "Cần quyết định"),
	doing: localize('aiCli.workMap.doing', "Đang thực hiện"),
	unchecked: localize('aiCli.workMap.unchecked', "Agent báo xong, bạn chưa kiểm"),
	todo: localize('aiCli.workMap.todo', "Chưa bắt đầu"),
	merged: localize('aiCli.workMap.merged', "Đã merge"),
	confirmed: localize('aiCli.workMap.confirmed', "Bạn đã xác nhận"),
	dropped: localize('aiCli.workMap.dropped', "Đã bỏ"),
	unknown: localize('aiCli.workMap.unknown', "Chưa phân loại"),
};

export const APPROACH_WORD: Record<WorkMapApproachStatus, string> = {
	chosen: localize('aiCli.workMap.chosen', "Chốt dùng"),
	rejected: localize('aiCli.workMap.rejected', "Bạn đã bỏ"),
	agent_dropped: localize('aiCli.workMap.agentDropped', "Agent bỏ, bạn chưa quyết"),
	replaced: localize('aiCli.workMap.replaced', "Từng chốt, đã bị thay"),
	trying: localize('aiCli.workMap.trying', "Đang thử"),
	idea: localize('aiCli.workMap.idea', "Chưa thử"),
};

export const LEVELS: readonly { readonly level: WorkMapLevel; readonly label: string; readonly title: string }[] = [
	{ level: 'goals', label: localize('aiCli.workMap.levelGoals', "Mục tiêu"), title: localize('aiCli.workMap.levelGoalsTitle', "Chỉ hiện các mục tiêu lớn") },
	{ level: 'open', label: localize('aiCli.workMap.levelOpen', "Chưa xong"), title: localize('aiCli.workMap.levelOpenTitle', "Chỉ hiện việc chưa xong; việc đã xong nằm ở mức “Toàn bộ”") },
	{ level: 'all', label: localize('aiCli.workMap.levelAll', "Toàn bộ"), title: localize('aiCli.workMap.levelAllTitle', "Hiện mọi việc và mọi hướng đã thử") },
];

export const COLUMN_LABEL: Record<Exclude<WorkMapColumns, 'both'>, string> = {
	goals: localize('aiCli.workMap.goals', "Việc"),
	sessions: localize('aiCli.workMap.sessions', "Session"),
};

export function columnTitle(column: Exclude<WorkMapColumns, 'both'>, columns: WorkMapColumns): string {
	return columns === column ? localize('aiCli.workMap.lastColumn', "Phải hiện ít nhất một cột")
		: columns === 'both' ? localize('aiCli.workMap.hideColumn', "Ẩn cột {0}", COLUMN_LABEL[column])
			: localize('aiCli.workMap.showColumn', "Hiện cột {0}", COLUMN_LABEL[column]);
}

export const TEXT = {
	title: localize('aiCli.workMap.title', "Tiến độ dự án"),
	more: localize('aiCli.workMap.more', "Lọc theo ngày, mở mọi hướng, ý nghĩa ký hiệu"),
	newSession: localize('aiCli.workMap.newSession', "+ Session mới"),
	newSessionTitle: localize('aiCli.workMap.newSessionTitle', "Mở một session Claude mới"),
	finishedWithin: localize('aiCli.workMap.finishedWithin', "Việc đã xong trong"),
	allApproaches: localize('aiCli.workMap.allApproaches', "Mở mọi hướng"),
	legend: localize('aiCli.workMap.legend', "Ý nghĩa ký hiệu"),
	untitled: localize('aiCli.workMap.untitled', "(chưa có tên)"),
	unsorted: localize('aiCli.workMap.unsorted', "Chưa xếp vào đâu"),
	notOnTree: localize('aiCli.workMap.notOnTree', "Chat đang mở, chưa có việc nào trên cây"),
	openSessions: localize('aiCli.workMap.openSessions', "Đang mở"),
	closedRecently: localize('aiCli.workMap.closedRecently', "Đã đóng, trong 7 ngày qua"),
	closedBefore: localize('aiCli.workMap.closedBefore', "Đã đóng, cũ hơn"),
	noSessions: localize('aiCli.workMap.noSessions', "Chưa có session nào. Bấm “+ Session mới” để bắt đầu."),
	noFolder: localize('aiCli.workMap.noFolder', "Chưa mở thư mục nào. Mở thư mục của dự án thì cây tiến độ của nó hiện ở đây."),
	loading: localize('aiCli.workMap.loading', "Đang đọc cây tiến độ…"),
	notRead: localize('aiCli.workMap.notRead', "Không đọc được cây tiến độ. App sẽ thử đọc lại khi có thay đổi. Các session vẫn dùng được như thường."),
	noMap: localize('aiCli.workMap.noMap', "Chưa có cây tiến độ. Bạn cứ làm việc với Claude như thường: agent tự ghi các việc và kết quả vào đây, bạn không phải nhập gì."),
	allFinished: localize('aiCli.workMap.allFinished', "Không còn việc nào chưa xong. Bấm “Toàn bộ” để xem lại các việc đã xong."),
	fold: localize('aiCli.workMap.fold', "Đóng nhánh"),
	unfold: localize('aiCli.workMap.unfold', "Mở nhánh"),
	lessSessions: localize('aiCli.workMap.lessSessions', "▴ thu lại"),
	openSession: localize('aiCli.workMap.openSession', "● đang mở"),
	shownSession: localize('aiCli.workMap.shownSession', "◀ đang xem"),
	cannotOpen: localize('aiCli.workMap.cardCannotOpen', "Không mở lại được ở đây: nội dung chat đã bị xoá, hoặc thuộc thư mục (worktree) khác."),
};

export const days = (count: WorkMapDays) => count ? localize('aiCli.workMap.days', "{0} ngày", count) : localize('aiCli.workMap.allDays', "Tất cả");
export const finishedGoals = (count: number) => localize('aiCli.workMap.finishedGoals', "Epic hoàn thành ({0})", count);
export const finishedCount = (count: number, open: boolean) => open ? localize('aiCli.workMap.hideFinished', "Thu gọn {0} việc đã xong", count) : localize('aiCli.workMap.finished', "{0} việc đã xong", count);
export const droppedCount = (count: number, open: boolean) => open ? localize('aiCli.workMap.hideDropped', "Thu gọn các hướng đã bỏ") : localize('aiCli.workMap.droppedBefore', "{0} hướng đã bỏ trước đó", count);
export const moreSessions = (count: number) => localize('aiCli.workMap.moreSessions', "▾ {0} phiên nữa", count);
export const goToSession = (name: string) => localize('aiCli.workMap.goToSession', "Mở chat này: {0}", name);
export const sessionCount = (count: number) => localize('aiCli.workMap.sessionCount', "{0} phiên", count);
export const openMainSession = (name: string) => localize('aiCli.workMap.openMainSession', "Mở session chính của việc này: {0}", name);
export const groupTitle = (title: string, count: number) => `${title} (${count})`;
export const approachNumber = (number: number) => localize('aiCli.workMap.approachNumber', "Hướng {0}", number);
export const approachLegend = (status: WorkMapApproachStatus) => localize('aiCli.workMap.approachLegend', "Hướng: {0}", APPROACH_WORD[status]);
export const approachesTitle = (open: boolean, approaches: readonly IWorkMapApproach[]) =>
	[open ? localize('aiCli.workMap.closeApproaches', "Đóng các hướng xử lý") : localize('aiCli.workMap.openApproaches', "Mở các hướng xử lý"), ...approaches.map(a => `${APPROACH_WORD[a.status]}: ${a.title}`)].join('\n');

export const doneOf = (counts: IWorkMapCounts) => localize('aiCli.workMap.doneOf', "{0}/{1} xong", counts.done, counts.total);
export function countsTitle(counts: IWorkMapCounts): string {
	return [
		localize('aiCli.workMap.countsDone', "{0}/{1} việc đã xong", counts.done, counts.total),
		...counts.needsUser ? [localize('aiCli.workMap.countsNeedsUser', "{0} việc cần bạn quyết định", counts.needsUser)] : [],
		...counts.open ? [localize('aiCli.workMap.countsOpen', "có session đang mở")] : [],
	].join(', ');
}

/** The line below a goal's title: "đã chốt: …" */
export function approachInShort(approach: IWorkMapApproach): string {
	const word = approach.status === 'chosen' ? localize('aiCli.workMap.chosenShort', "đã chốt") : approach.status === 'trying' ? localize('aiCli.workMap.tryingShort', "đang thử") : APPROACH_WORD[approach.status];
	return `${word}: ${approach.title}`;
}

/** Why the approach stands where it does; `nameOf` names what replaced it */
export function approachReason(approach: IWorkMapApproach, nameOf: (goalOrApproach: string) => string | undefined): string {
	const by = approach.replacedBy && nameOf(approach.replacedBy);
	return `${by ? localize('aiCli.workMap.replacedBy', "thay bằng “{0}”. ", by) : ''}${approach.reason}`;
}

function approachLines(approach: IWorkMapApproach, reason: string): string[] {
	return [
		`${APPROACH_WORD[approach.status]}.${reason ? ` ${localize('aiCli.workMap.why', "Vì sao: {0}", withStop(reason))}` : ''}`,
		...approach.quote ? [localize('aiCli.workMap.youSaid', "Bạn nói: “{0}”", approach.quote)] : [],
	];
}

const withStop = (text: string) => /[.!?…]$/.test(text) ? text : `${text}.`;

/** The open text of a goal, below its title */
export function goalText(node: IWorkMapNode, approach: IWorkMapApproach | undefined, reason: string): string {
	const note = node.goal.note;
	const lines = approach ? approachLines(approach, reason) : [];
	return [
		`${STATUS_WORD[node.status]}.${note ? ` ${note}` : ''}`,
		...approach ? [localize('aiCli.workMap.approachIs', "Hướng “{0}”: {1}", approach.title, lines[0]), ...lines.slice(1)] : [],
	].join('\n');
}

export function approachText(approach: IWorkMapApproach, reason: string): string {
	return approachLines(approach, reason).join('\n');
}
