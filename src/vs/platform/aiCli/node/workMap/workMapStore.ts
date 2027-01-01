/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { timeout } from '../../../../base/common/async.js';
import { join } from '../../../../base/common/path.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { IWorkMapEvidence, IWorkMapLine, IWorkMapOp, IWorkMapSession, IWorkMapSnapshot, IWorkMapStore, IWorkMapUpdate, WORK_MAP_APPROACH_STATUSES, WORK_MAP_MAX_DEPTH, WORK_MAP_NOTE_MAX_CHARS, WORK_MAP_OPS, WORK_MAP_OUTCOMES, WORK_MAP_ROOT, WORK_MAP_STATUSES, WORK_MAP_TITLE_MAX_WORDS, WORK_MAP_UNSORTED, WorkMapApproachStatus, WorkMapStatus } from '../../common/workMap.js';
import { WorkMapGit } from './workMapGit.js';
import { MIN_PARTIAL_QUOTE_CHARS, normalizeQuote, WorkMapTranscripts } from './workMapTranscript.js';

const JOURNAL_FILE = 'journal.jsonl';
const OPS_FILE = 'ops.jsonl';
const LOCK_DIR = '.lock';
const LOCK_STALE_MS = 30_000;
const LOCK_WAIT_MS = 10_000;
const LOCK_RETRY_MS = 50;
const TRANSCRIPT_LAG_MS = 500;
/** What renaming a folder over a non-empty one answers, by platform */
const LOCK_HELD_CODES = new Set(['ENOTEMPTY', 'EEXIST', 'EPERM', 'EACCES']);

const DONE: ReadonlySet<WorkMapStatus> = new Set<WorkMapStatus>(['merged', 'confirmed']);
const CLOSED: ReadonlySet<WorkMapStatus> = new Set<WorkMapStatus>([...DONE, 'answered', 'dropped']);
const QUESTION_STATUSES: ReadonlySet<WorkMapStatus> = new Set<WorkMapStatus>(['doing', 'answered', 'dropped']);
/** A goal set to one of these is being worked on, or just was */
const WORKED_ON: ReadonlySet<WorkMapStatus> = new Set<WorkMapStatus>(['doing', 'needs_user', 'unchecked']);
/** A goal right under the root that got this many different wishes takes the next one as a goal under it */
const MAX_WISHES = 3;
/** Goals named in the refusal; the agent can see all with `view` */
const MAX_NAMED_GOALS = 8;
const NEEDS_REASON: ReadonlySet<WorkMapApproachStatus> = new Set<WorkMapApproachStatus>(['chosen', 'rejected', 'agent_dropped', 'replaced']);

const SECRETS = [
	/\b(?:(?:sk|pk|ghp|gho|ghs|github_pat|xox[bp]|ovsxat|glpat)[-_]|AKIA|AIza)[A-Za-z0-9_-]{16,}/,
	/\bBearer\s+[A-Za-z0-9._-]{16,}/,
	// An e-mail address; not git@host, package@1.2.3 or icon@2x.png
	/(?<![\w.+-])(?!git@)[\w.+-]+@(?!\d+\.\d|\dx\.)(?:[\w-]+\.)+[a-z]{2,}\b/i,
];

/** An update or a request the rules refuse; the message tells the agent what to do instead. */
export class WorkMapError extends Error { }

/** Evidence as kept in the journal: with what git said when it was checked. */
interface ICheckedEvidence extends IWorkMapEvidence {
	readonly merged?: boolean;
	readonly description?: string;
}

interface ICheckedLine extends IWorkMapLine {
	readonly evidence: readonly ICheckedEvidence[];
}

/**
 * One line of the ops file: the changes of one update. It is written after the update's journal line
 * and makes it count: a journal line without its ops comes from an interrupted update and is ignored.
 */
interface IOpsRecord {
	readonly at: string;
	readonly sessionId: string;
	/** The journal line the changes are based on */
	readonly line: number;
	readonly ops: readonly IStoredOp[];
}

interface IStoredOp extends IWorkMapOp {
	/** Not work on the goal: made by the store itself, or only a new wording */
	readonly automatic?: boolean;
	/**
	 * Its status is `answered`. `status` is then `dropped`: an app from before there were questions
	 * takes one it does not know for unfinished work, but this for something closed.
	 */
	readonly answered?: boolean;
}

interface IApproach {
	readonly id: string;
	title: string;
	status: WorkMapApproachStatus;
	reason: string;
	quote: string;
	replacedBy: string;
	readonly lines: number[];
}

interface IGoal {
	readonly id: string;
	readonly parent: string | undefined;
	readonly kind?: 'question';
	from?: string;
	title: string;
	status: WorkMapStatus;
	note: string;
	readonly approaches: Map<string, IApproach>;
	readonly lines: number[];
	started?: number[];
}

type Goals = Map<string, IGoal>;

interface IState {
	readonly goals: Goals;
	readonly journal: readonly IWorkMapLine[];
	readonly nextLine: number;
}

/**
 * Keeps the work map of one project in two files that are only appended to; the tree is the replay
 * of the ops file. Several windows (processes) may use the same folder.
 */
export class WorkMapStore implements IWorkMapStore {

	private readonly git: WorkMapGit;
	private readonly transcripts = new WorkMapTranscripts();

	constructor(
		private readonly dir: string,
		repo: string,
		private readonly projectName: string,
	) {
		this.git = new WorkMapGit(repo);
	}

	async view(goal?: string): Promise<string> {
		const { goals } = await this.load();
		if (!goal) {
			return `${viewShort(goals)}\n\nTo see the notes and approaches of one goal, ask for it by its id.`;
		}
		check(goals.has(goal), `there is no goal "${goal}"`);
		return viewDetails(goals, goal);
	}

	async snapshot(): Promise<IWorkMapSnapshot> {
		const { goals, journal } = await this.load();
		return { goals: [...goals.values()].map(goal => ({ ...goal, approaches: [...goal.approaches.values()] })), journal };
	}

	async update(update: IWorkMapUpdate, session: IWorkMapSession): Promise<string> {
		const { work, problems } = await this.checkWork(update, session);
		const plan = async () => {
			const state = await this.load();
			const line: ICheckedLine = { line: state.nextLine, at: session.at ?? new Date().toISOString(), sessionId: session.sessionId, ...work };
			const misplaced = bigGoalProblems(state, update.ops, line);
			const planned = planOps(state.goals, update.ops, line);
			// All at once: agents give up after a few refusals
			const all = [...problems, ...misplaced, ...planned.problems];
			check(!all.length, `Nothing was written. Fix all of this and send it again:\n${all.join('\n')}`);
			return { line, ...planned };
		};
		// Once without the lock, so that a refused update neither waits nor creates the folder
		await plan();
		await fs.mkdir(this.dir, { recursive: true });
		return this.withLock(async assertHeld => {
			const { line, ops, advice } = await plan();
			const record: IOpsRecord = { at: line.at, sessionId: line.sessionId, line: line.line, ops };
			await assertHeld();
			await this.append(JOURNAL_FILE, line);
			await this.append(OPS_FILE, record);
			return advice;
		});
	}

	/**
	 * Checks the reported work, and the quotes of the ops, against the conversation and git. Evidence
	 * that fails still counts for the checks after it, which would otherwise complain about it again.
	 */
	private async checkWork({ work, ops }: IWorkMapUpdate, session: IWorkMapSession) {
		const problems = findSecrets({ work, ops }).map(where => `${where} contains a key, a token or an e-mail address: leave it out`);
		if (!ops.length) {
			problems.push('at least one op is needed, for example attach the work to a goal');
		}
		if (!WORK_MAP_OUTCOMES.includes(work.outcome)) {
			problems.push(`work: outcome must be one of ${WORK_MAP_OUTCOMES.join(', ')}`);
		}
		const quotes = new Set<string>();
		let waited = false;
		const checkQuote = async (where: string, quote: string) => {
			if (quotes.has(quote)) {
				return;
			}
			quotes.add(quote);
			let found = await this.transcripts.userWrote(session.transcriptPath, session.startedByAgent, quote);
			if (!found && !waited) {
				// The CLI writes its transcript a little late
				waited = true;
				await timeout(TRANSCRIPT_LAG_MS);
				found = await this.transcripts.userWrote(session.transcriptPath, session.startedByAgent, quote);
			}
			if (found === undefined) {
				problems.push(`${where}: this conversation has no transcript to look quotes up in, so only git evidence is accepted`);
			} else if (!found) {
				problems.push(`${where}: the user did not write "${quote}" in this conversation. Copy their words exactly, whole words only; a quote under 8 characters must be their whole message; pasted text and a prompt written by a parent agent do not count`);
			}
		};
		const evidence: ICheckedEvidence[] = [];
		for (const { kind, quote, ref } of work.evidence ?? []) {
			if (kind === 'user') {
				if (quote?.trim()) {
					await checkQuote('work', quote);
				} else {
					problems.push('work: evidence of kind "user" needs a quote');
				}
				evidence.push({ kind, quote });
			} else if (ref?.trim()) {
				const { found, merged, description } = await this.git.check(ref);
				if (!found) {
					problems.push(`work: ${description}. Correct this evidence or leave it out`);
				}
				evidence.push({ kind: 'git', ref, merged: merged || !found, description });
			} else {
				problems.push('work: evidence of kind "git" needs a ref');
				evidence.push({ kind: 'git', merged: true });
			}
		}
		if (work.outcome === 'done' && !evidence.some(e => e.kind === 'user' || e.merged)) {
			problems.push('work: outcome "done" needs the user\'s own words or merged code in work.evidence; if only you say so, use "agent_says_done"');
		}
		for (const [index, op] of ops.entries()) {
			if (op.quote) {
				await checkQuote(opLabel(op, index), op.quote);
			}
		}
		return { work: { ...work, remaining: work.remaining ?? '', evidence }, problems };
	}

	private async load(): Promise<IState> {
		// The ops first: an update being written meanwhile then has its journal line too, or is not seen at all
		const records = (await this.readLines<IOpsRecord>(OPS_FILE)).filter(record => Array.isArray(record.ops));
		const lines = await this.readLines<IWorkMapLine>(JOURNAL_FILE);
		const goals: Goals = new Map();
		addGoal(goals, WORK_MAP_ROOT, undefined, this.projectName, 'doing');
		addGoal(goals, WORK_MAP_UNSORTED, WORK_MAP_ROOT, 'Unsorted', 'unknown');
		const written = new Set<number>();
		const starting = new Set(lines.filter(isStart).map(l => l.line));
		for (const record of records) {
			written.add(record.line);
			for (const op of record.ops) {
				applyOp(goals, op, record.line, starting.has(record.line));
			}
		}
		// Numbers are stored, not counted, so that a broken line does not shift the ones after it
		const nextLine = [...written, ...lines.map(l => l.line)].reduce((max, line) => line > max ? line : max, 0) + 1;
		return { goals, journal: lines.filter(l => written.has(l.line)), nextLine };
	}

	/** The objects in a file, without the lines that are broken or half written. */
	private async readLines<T extends object>(name: string): Promise<T[]> {
		let content: string;
		try {
			content = await fs.readFile(join(this.dir, name), 'utf8');
		} catch (error) {
			if (errorCode(error) === 'ENOENT') {
				return [];
			}
			throw error;
		}
		const result: T[] = [];
		for (const line of content.split('\n')) {
			try {
				const value: T | null = JSON.parse(line);
				if (value && typeof value === 'object') {
					result.push(value);
				}
			} catch {
				// Skipped
			}
		}
		return result;
	}

	private async append(name: string, value: object): Promise<void> {
		const handle = await fs.open(join(this.dir, name), 'a+');
		try {
			const { size } = await handle.stat();
			const last = Buffer.alloc(1);
			if (size > 0) {
				await handle.read(last, 0, 1, size - 1);
			}
			// An interrupted write may have left half a line
			const separator = size > 0 && last.toString() !== '\n' ? '\n' : '';
			await handle.appendFile(`${separator}${JSON.stringify(value)}\n`);
		} finally {
			await handle.close();
		}
	}

	/**
	 * One writer at a time, across processes. The lock is a folder holding one file named after its
	 * owner, put in place whole by a rename. Giving it up, or breaking a stale one, deletes that very
	 * file and then the folder only if empty, so nobody can remove a lock that is not the one they mean.
	 */
	private async withLock<T>(run: (assertHeld: () => Promise<void>) => Promise<T>): Promise<T> {
		const owner = generateUuid();
		const lock = join(this.dir, LOCK_DIR);
		const prepared = join(this.dir, `${LOCK_DIR}-${owner}`);
		try {
			await fs.mkdir(prepared);
			await fs.writeFile(join(prepared, owner), '');
			for (const start = Date.now(); !await this.tryLock(prepared, owner, lock);) {
				await removeStaleLock(lock);
				check(Date.now() - start < LOCK_WAIT_MS, 'Nothing was written: another agent is writing to the work map. Try again later.');
				await timeout(LOCK_RETRY_MS);
			}
		} catch (error) {
			await fs.rm(prepared, { recursive: true, force: true });
			throw error;
		}
		try {
			return await run(async () => {
				const held = await fs.stat(join(lock, owner)).then(() => true, () => false);
				check(held, 'Nothing was written: it took too long and another agent took over. Try again.');
			});
		} finally {
			await removeLock(lock, owner);
		}
	}

	private async tryLock(prepared: string, owner: string, lock: string): Promise<boolean> {
		// Staleness counts from when the lock is taken, not from when the wait began
		const now = new Date();
		await fs.utimes(join(prepared, owner), now, now);
		try {
			await fs.rename(prepared, lock);
			return true;
		} catch (error) {
			if (LOCK_HELD_CODES.has(errorCode(error) ?? '')) {
				return false;
			}
			throw error;
		}
	}
}

async function removeStaleLock(lock: string): Promise<void> {
	const owners = await fs.readdir(lock).catch(() => []);
	for (const owner of owners) {
		const stat = await fs.stat(join(lock, owner)).catch(() => undefined);
		if (stat && Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
			await removeLock(lock, owner);
		}
	}
	if (!owners.length) {
		// Left by a process that died while giving it up; Windows cannot rename over it
		await fs.rmdir(lock).catch(() => { });
	}
}

/** Never throws: the update is written by then, and a lock left behind goes stale. */
async function removeLock(lock: string, owner: string): Promise<void> {
	await fs.rm(join(lock, owner), { force: true }).catch(() => { });
	await fs.rmdir(lock).catch(() => { });
}

function errorCode(error: unknown): string | undefined {
	return (error as NodeJS.ErrnoException).code;
}

function check(condition: unknown, message: string): asserts condition {
	if (!condition) {
		throw new WorkMapError(message);
	}
}

/** Where in `value` there are secrets, e.g. `work.result` */
function findSecrets(value: unknown, path = ''): string[] {
	if (typeof value === 'string') {
		return SECRETS.some(secret => secret.test(value)) ? [path] : [];
	}
	return typeof value === 'object' && value !== null
		? Object.entries(value).flatMap(([key, child]) => findSecrets(child, Array.isArray(value) ? `${path}[${key}]` : path ? `${path}.${key}` : key))
		: [];
}

function opLabel(op: IWorkMapOp, index: number): string {
	return `op ${index + 1} (${op.op} ${op.id})`;
}

function addGoal(goals: Goals, id: string, parent: string | undefined, title: string, status: WorkMapStatus, note = '', kind?: 'question'): void {
	goals.set(id, { id, parent, kind, title, status, note, approaches: new Map(), lines: [] });
}

/** The record of work about to be done, not of what came of it */
function isStart(line: IWorkMapLine): boolean {
	return !line.result?.trim() && line.outcome === 'unfinished';
}

/**
 * Applies an op without checking the rules, so that old maps still load after a rule changes.
 * @param starts its journal line is the record of work about to be done
 */
function applyOp(goals: Goals, op: IStoredOp, line: number, starts: boolean): void {
	const status = op.answered ? 'answered' : op.status;
	if (op.op === 'add' && !goals.has(op.id)) {
		// The parent is only missing when its own line was lost
		const parent = op.parent !== undefined && goals.has(op.parent) ? op.parent : WORK_MAP_UNSORTED;
		addGoal(goals, op.id, parent, op.title ?? op.id, status ?? 'unknown', op.note, op.kind);
	}
	const goal = goals.get(op.id);
	if (!goal) {
		return;
	}
	if (op.op === 'status' && status) {
		goal.status = status;
	} else if (op.op === 'approach' && op.approach && op.approachStatus) {
		const before = goal.approaches.get(op.approach);
		goal.approaches.set(op.approach, {
			id: op.approach,
			title: op.title || before?.title || op.approach,
			status: op.approachStatus,
			reason: op.reason ?? '',
			quote: op.quote ?? '',
			replacedBy: op.replacedBy ?? '',
			lines: [...new Set([...before?.lines ?? [], line])],
		});
	} else if (op.op === 'reword') {
		const approach = op.approach ? goal.approaches.get(op.approach) : undefined;
		if (approach) {
			approach.title = op.title || approach.title;
			approach.reason = op.reason || approach.reason;
		} else if (!op.approach) {
			goal.title = op.title || goal.title;
		}
	}
	if (op.note) {
		goal.note = op.note;
	}
	if (op.from) {
		goal.from = op.from;
	}
	if (!op.automatic && !goal.lines.includes(line)) {
		goal.lines.push(line);
	}
	// A sub session only attaches to its goal, as the chat that started it has added it
	const takenUp = op.op === 'attach' ? starts && !op.coordinating : (op.op === 'add' || op.op === 'status') && op.status === 'doing';
	if (takenUp && !op.automatic && !goal.started?.includes(line)) {
		goal.started = [...goal.started ?? [], line];
	}
}

function childrenOf(goals: Goals, id: string): IGoal[] {
	return [...goals.values()].filter(goal => goal.parent === id);
}

/** The goals above, nearest first */
function ancestorsOf(goals: Goals, id: string): IGoal[] {
	const result: IGoal[] = [];
	for (let goal = parentOf(goals, id); goal; goal = parentOf(goals, goal.id)) {
		result.push(goal);
	}
	return result;
}

function parentOf(goals: Goals, id: string): IGoal | undefined {
	const parent = goals.get(id)?.parent;
	return parent === undefined ? undefined : goals.get(parent);
}

/**
 * Work belongs to a small goal, so that the tree tells what is being done: a goal that has others
 * under it, or right under the root has become a heap of different wishes, takes none itself.
 * A session that only splits the work among sub sessions may be there. Call it before the ops are applied.
 */
function bigGoalProblems({ goals, journal }: IState, asked: readonly IWorkMapOp[], line: ICheckedLine): string[] {
	const starts = isStart(line);
	const isUnder = (op: IWorkMapOp, id: string) => {
		for (let at = goals.get(op.id)?.parent ?? op.parent, steps = 0; at !== undefined && steps <= asked.length + WORK_MAP_MAX_DEPTH; steps++) {
			if (at === id) {
				return true;
			}
			at = goals.get(at)?.parent ?? asked.find(other => other.op === 'add' && other.id === at)?.parent;
		}
		return false;
	};
	const problems = new Map<string, string>();
	for (const op of asked) {
		const goal = goals.get(op.id);
		const isWork = op.op === 'attach' ? !op.coordinating : op.op === 'status' ? !!op.status && WORKED_ON.has(op.status) : op.op === 'approach' && op.approachStatus === 'trying';
		if (!goal || !isWork || goal.id === WORK_MAP_ROOT || goal.id === WORK_MAP_UNSORTED || goal.kind === 'question' || asked.some(other => isUnder(other, goal.id))) {
			continue;
		}
		const under = childrenOf(goals, goal.id).filter(child => child.kind !== 'question');
		const wishes = new Set(journal.filter(l => goal.lines.includes(l.line) && isStart(l)).map(l => l.goal));
		const why = under.length ? `has goals under it (${under.slice(-MAX_NAMED_GOALS).map(child => child.id).join(', ')})`
			: starts && goal.parent === WORK_MAP_ROOT && wishes.size >= MAX_WISHES && !wishes.has(line.goal) ? `already holds ${wishes.size} different things the user wanted`
				: undefined;
		if (why) {
			problems.set(goal.id, `"${goal.id}" is a big goal: it ${why}. Put this work on a small goal under it: one that is exactly about this, else add one with parent "${goal.id}", titled with this problem only, and put its approach there. Only if this chat does none of the work itself but splits it among sub sessions: attach with coordinating true`);
		}
	}
	return [...problems.values()];
}

/** Checks the ops one after the other, each on the tree the ones before it left, and collects what is wrong. Changes `goals`; writes nothing. */
function planOps(goals: Goals, asked: readonly IWorkMapOp[], line: ICheckedLine): { ops: IStoredOp[]; problems: string[]; advice: string } {
	const ops: IStoredOp[] = [];
	const problems: string[] = [];
	const advice: string[] = [];
	asked.forEach((op, index) => {
		for (const problem of problemsOf(goals, op, asked, line)) {
			problems.push(`${opLabel(op, index)}: ${problem}`);
		}
		// Also after a problem: the ops after it would complain about what this one did not do
		const stored: IStoredOp = op.op === 'reword' ? { ...op, automatic: true } : op.status === 'answered' ? { ...op, status: 'dropped', answered: true } : op;
		applyOp(goals, stored, line.line, isStart(line));
		ops.push(stored);
		if ((op.op === 'add' || op.op === 'status') && op.status && !CLOSED.has(op.status)) {
			for (const goal of ancestorsOf(goals, op.id).filter(goal => CLOSED.has(goal.status))) {
				const reopen: IStoredOp = { op: 'status', id: goal.id, status: 'doing', reason: `reopened: "${op.id}" is not finished`, automatic: true };
				applyOp(goals, reopen, line.line, false);
				ops.push(reopen);
				advice.push(`"${goal.id}" was reopened, because a goal under it is not finished.`);
			}
		}
	});
	if (!problems.length) {
		advice.unshift(`Written: ${asked.length} ${asked.length === 1 ? 'op' : 'ops'}.`);
		advice.push(...reviewApproaches(goals, ops));
	}
	return { ops, problems, advice: advice.join('\n') };
}

function* problemsOf(goals: Goals, op: IWorkMapOp, asked: readonly IWorkMapOp[], line: ICheckedLine): Iterable<string> {
	if (!WORK_MAP_OPS.includes(op.op)) {
		yield `op must be one of ${WORK_MAP_OPS.join(', ')}`;
		return;
	}
	if (op.op === 'add') {
		if (goals.has(op.id)) {
			yield `goal "${op.id}" exists already, use attach`;
			return;
		}
		if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(op.id)) {
			yield 'the id must be lower-case letters and digits joined by dashes';
		}
		if (!op.title?.trim()) {
			yield 'a title is needed';
		}
		if (op.parent === undefined || !goals.has(op.parent)) {
			yield `there is no parent goal "${op.parent ?? ''}"`;
		} else if (op.parent === WORK_MAP_UNSORTED) {
			yield `nothing can be added under "${WORK_MAP_UNSORTED}"`;
		} else if (goals.get(op.parent)!.kind === 'question') {
			yield `nothing can be added under a question: add it under "${goals.get(op.parent)!.parent}", with from "${op.parent}"`;
		} else if (ancestorsOf(goals, op.parent).length >= WORK_MAP_MAX_DEPTH) {
			yield `the tree may have at most ${WORK_MAP_MAX_DEPTH} levels under the root`;
		}
	} else if (!goals.has(op.id)) {
		yield `there is no goal "${op.id}"`;
		return;
	}
	const isQuestion = (op.op === 'add' ? op : goals.get(op.id)!).kind === 'question';
	if (op.kind && (op.kind !== 'question' || !isQuestion)) {
		yield 'kind can only be "question", and only from the start: add the question as a new goal';
	}
	if (op.from !== undefined) {
		if (op.op !== 'add' && op.op !== 'attach') {
			yield 'from goes with add or attach';
		}
		if (op.from === op.id || goals.get(op.from)?.kind !== 'question') {
			yield `from must be the id of another goal that is a question; "${op.from}" is not`;
		}
	}
	if ((op.op === 'add' || op.op === 'reword') && op.title && op.title.trim().split(/\s+/).length > WORK_MAP_TITLE_MAX_WORDS) {
		yield `the title may have at most ${WORK_MAP_TITLE_MAX_WORDS} words`;
	}
	if (op.op === 'note' && !op.note) {
		yield 'a note is needed';
	}
	if (op.note && op.note.length > WORK_MAP_NOTE_MAX_CHARS) {
		yield `the note has ${op.note.length} characters, at most ${WORK_MAP_NOTE_MAX_CHARS} are allowed`;
	}
	if (op.op === 'add' || op.op === 'status') {
		yield* statusProblems(goals, op, isQuestion, asked, line);
	} else if (op.op === 'approach') {
		yield* approachProblems(goals, op, line);
	} else if (op.op === 'reword') {
		yield* rewordProblems(goals, op);
	}
}

/** A new wording must not pass for a decision: what the user decided and said stays as it is */
function* rewordProblems(goals: Goals, op: IWorkMapOp): Iterable<string> {
	if (op.id === WORK_MAP_ROOT || op.id === WORK_MAP_UNSORTED) {
		yield `"${op.id}" cannot be reworded`;
	}
	if (op.status || op.approachStatus || op.quote || op.replacedBy) {
		yield 'reword changes only title, note and reason; use status or approach for the rest';
	}
	if (op.approach) {
		if (!goals.get(op.id)!.approaches.has(op.approach)) {
			yield `goal "${op.id}" has no approach "${op.approach}"`;
		}
		if (op.note) {
			yield 'an approach has no note, only a title and a reason';
		}
		if (!op.title?.trim() && !op.reason?.trim()) {
			yield 'a title or a reason is needed';
		}
	} else if (!op.title?.trim() && !op.note?.trim()) {
		yield 'a title or a note is needed';
	}
}

function* statusProblems(goals: Goals, op: IWorkMapOp, isQuestion: boolean, asked: readonly IWorkMapOp[], line: ICheckedLine): Iterable<string> {
	const status = op.status;
	if (!status || !WORK_MAP_STATUSES.includes(status)) {
		yield `status must be one of ${WORK_MAP_STATUSES.join(', ')}`;
		return;
	}
	if (isQuestion && !QUESTION_STATUSES.has(status)) {
		yield `a question is only ${[...QUESTION_STATUSES].join(', ')}: doing while it is being asked, answered once it has a conclusion`;
		return;
	}
	if (status === 'answered') {
		if (!isQuestion) {
			yield 'answered is only for a question (added with kind "question")';
		} else if (!op.note?.trim() && !goals.get(op.id)?.note.trim()) {
			yield 'answered needs the conclusion: give it as note';
		}
	}
	if (status === 'dropped' && !op.reason?.trim()) {
		yield 'dropped needs a reason';
	}
	if (!DONE.has(status)) {
		return;
	}
	if (status === 'merged' && !line.evidence.some(e => e.merged)) {
		yield 'merged needs git evidence that is in the main branch; without it use unchecked';
	}
	if (status === 'confirmed' && !line.evidence.some(e => e.kind === 'user')) {
		yield 'confirmed needs the user\'s own words in work.evidence (the quote of an approach does not count); without them use unchecked';
	}
	const open = childrenOf(goals, op.id).filter(child => !CLOSED.has(child.status));
	if (open.length) {
		yield `goals under it are not finished: ${open.map(child => child.id).join(', ')}`;
	}
	if (line.remaining.trim()) {
		const holder = op.remainingGoal?.trim();
		if (!holder) {
			yield `the work still has something open: "${line.remaining}". Give remainingGoal: the id of the goal that holds it, or "skip: why"`;
		} else if (!/^skip:\s*\S/.test(holder) && (holder === op.id || !goals.has(holder) && !asked.some(other => other.op === 'add' && other.id === holder))) {
			yield `remainingGoal "${holder}" is not another goal; or write "skip: why"`;
		}
	}
}

function* approachProblems(goals: Goals, op: IWorkMapOp, line: ICheckedLine): Iterable<string> {
	const status = op.approachStatus;
	if (op.id === WORK_MAP_ROOT || op.id === WORK_MAP_UNSORTED) {
		yield 'an approach belongs to a specific goal';
	}
	if (goals.get(op.id)!.kind === 'question') {
		yield `a question has no approaches: put its conclusion in note, and work that comes of it in a goal of its own with from "${op.id}"`;
	}
	if (!op.approach) {
		yield 'the approach\'s id is needed';
	}
	if (!status || !WORK_MAP_APPROACH_STATUSES.includes(status)) {
		yield `approachStatus must be one of ${WORK_MAP_APPROACH_STATUSES.join(', ')}`;
	}
	if (!op.approach || !status) {
		return;
	}
	const approaches = goals.get(op.id)!.approaches;
	const before = approaches.get(op.approach);
	if (!op.title && !before) {
		yield 'a new approach needs a title';
	}
	if (NEEDS_REASON.has(status) && !op.reason?.trim()) {
		yield `${status} needs a reason`;
	}
	if (status === 'rejected' && !op.quote) {
		yield 'rejected needs a quote of the user; without one use agent_dropped';
	}
	if (before?.status === 'rejected' && status !== 'rejected' && !isNewQuote(op.quote, before.quote)) {
		yield `the user rejected "${op.approach}" ("${before.quote}"); to change that, quote what they said since then`;
	} else if (status === 'chosen' && !op.quote && !line.evidence.some(e => e.merged)) {
		yield 'chosen needs a quote of the user choosing it, or merged code as evidence; without them use trying';
	}
	if (status === 'chosen') {
		const other = [...approaches.values()].find(a => a.status === 'chosen' && a.id !== op.approach);
		if (other) {
			yield `approach "${other.id}" is chosen already. If the new one replaces it: write the new one as trying, set the old one to replaced, then choose the new one. If it answers another question, put it on another goal`;
		}
	} else if (status === 'replaced') {
		if (before?.status !== 'chosen' && before?.status !== 'trying') {
			yield 'only an approach that is chosen or being tried can be replaced';
		}
		const [goal, ...rest] = (op.replacedBy ?? '').split('/');
		const approach = rest.join('/');
		const target = goals.get(goal);
		if (!target) {
			yield 'replacedBy must be "goal" or "goal/approach"';
		} else if (approach && !target.approaches.has(approach)) {
			yield `goal "${goal}" has no approach "${approach}"`;
		} else if (goal === op.id && (!approach || approach === op.approach)) {
			yield 'an approach cannot replace itself';
		}
	}
}

/** Not the quote that rejected the approach, nor a part of it or more around it */
function isNewQuote(quote: string | undefined, rejection: string): boolean {
	const now = normalizeQuote(quote ?? ''), then = normalizeQuote(rejection);
	const isPart = (part: string, whole: string) => part.length >= MIN_PARTIAL_QUOTE_CHARS && whole.includes(part);
	return now.length > 0 && now !== then && !isPart(now, then) && !isPart(then, now);
}

/** What a new choice may have made untrue, for the agent to look at. */
function reviewApproaches(goals: Goals, ops: readonly IStoredOp[]): string[] {
	const result: string[] = [];
	/** The goal right under the root that holds this one */
	const areaOf = (id: string) => [id, ...ancestorsOf(goals, id).map(goal => goal.id)].filter(i => i !== WORK_MAP_ROOT).at(-1);
	const chosenNow = ops.filter(op => op.op === 'approach' && op.approachStatus === 'chosen');
	const areas = new Set(chosenNow.map(op => areaOf(op.id)));
	const earlier = [...goals.values()].filter(goal => areas.has(areaOf(goal.id))).flatMap(goal => [...goal.approaches.values()]
		.filter(a => a.status === 'chosen' && !chosenNow.some(op => op.id === goal.id && op.approach === a.id))
		.map(a => `${goal.id}/${a.id} "${a.title}"`));
	if (earlier.length) {
		result.push(`You chose a new approach. Chosen before in the same area: ${earlier.join('; ')}. Set those that no longer hold to replaced, with replacedBy.`);
	}
	for (const id of new Set(ops.map(op => op.id))) {
		const goal = goals.get(id)!;
		const trying = DONE.has(goal.status) ? [...goal.approaches.values()].filter(a => a.status === 'trying').map(a => a.id) : [];
		if (trying.length) {
			result.push(`"${id}" is done but still has approaches being tried: ${trying.join(', ')}. Set the one that was used to chosen, the others to rejected or agent_dropped.`);
		}
	}
	return result;
}

function stateOf(goal: IGoal): string {
	return goal.kind === 'question' ? `[question, ${goal.status}]` : `[${goal.status}]`;
}

function viewShort(goals: Goals): string {
	const lines: string[] = [];
	const visit = (goal: IGoal, depth: number) => {
		const count = goal.approaches.size;
		lines.push(`${'  '.repeat(depth)}- ${goal.title} (${goal.id}) ${stateOf(goal)}${count ? ` · ${count} ${count === 1 ? 'approach' : 'approaches'}` : ''}`);
		childrenOf(goals, goal.id).forEach(child => visit(child, depth + 1));
	};
	visit(goals.get(WORK_MAP_ROOT)!, 0);
	return lines.join('\n');
}

function viewDetails(goals: Goals, id: string): string {
	const lines: string[] = [];
	const visit = (goal: IGoal, depth: number) => {
		const indent = '  '.repeat(depth);
		lines.push(`${indent}- ${goal.title} (${goal.id}) ${stateOf(goal)}${goal.from ? ` · from question "${goal.from}"` : ''}${goal.lines.length ? ` · journal ${goal.lines.join(', ')}` : ''}${goal.note ? ` — ${goal.note}` : ''}`);
		for (const a of goal.approaches.values()) {
			lines.push(`${indent}    approach "${a.title}" (${a.id}) [${a.status}]${a.reason ? `: ${a.reason}` : ''}${a.quote ? ` · the user said: "${a.quote}"` : ''}${a.replacedBy ? ` · replaced by ${a.replacedBy}` : ''}`);
		}
		childrenOf(goals, goal.id).forEach(child => visit(child, depth + 1));
	};
	visit(goals.get(id)!, 0);
	return lines.join('\n');
}
