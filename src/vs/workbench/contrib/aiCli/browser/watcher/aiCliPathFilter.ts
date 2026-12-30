/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { isLinux } from '../../../../../base/common/platform.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IUriIdentityService } from '../../../../../platform/uriIdentity/common/uriIdentity.js';
import { IWorkspaceContextService, IWorkspaceFolder } from '../../../../../platform/workspace/common/workspace.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { Gitignore } from '../../common/gitignore.js';
import { FileDetectionMode, hasExcludedSegment, isGitIgnored, stringList, TextFileRules } from '../../common/pathRules.js';

/** A file inside a workspace folder: the folder and the path below it. */
export interface IFolderPath {
	readonly folder: IWorkspaceFolder;
	readonly relParts: readonly string[];
}

/**
 * Which files the AI CLI watcher tracks: text files (built-in list plus
 * `aiCli.includedPaths`) outside the built-in excluded folders,
 * `aiCli.excludedPaths` and, with `aiCli.respectGitignore`, git-ignored paths.
 *
 * Paths are matched relative to their workspace folder, so folders above the
 * repo never count. `.gitignore` files are read once and cached; call
 * `clearGitignoreCache` when one changes.
 */
export class AiCliPathFilter extends Disposable {

	private textRules!: TextFileRules;
	private userExcludes: Gitignore | undefined;
	private respectGitignore = true;

	/** Folder URI (comparison key) -> its rules (`.gitignore`, plus `info/exclude` at a repo root). */
	private readonly dirRules = new Map<string, Promise<Gitignore | undefined>>();
	private readonly repoRoots = new Map<string, Promise<boolean>>();
	private readonly nugetParents = new Map<string, Promise<boolean>>();
	private readonly gitBaseCache = new Map<string, Promise<URI>>();

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.refreshRules();
	}

	/** Re-reads the settings (and forgets cached `.gitignore` rules). */
	refreshRules(): void {
		const config = this.configurationService;
		this.textRules = new TextFileRules({
			mode: config.getValue<FileDetectionMode>(AiCliSetting.SupportedFileDetectionMode) ?? 'defaultAndCustom',
			includedPatterns: stringList(config.getValue(AiCliSetting.IncludedPaths)),
			ignoreCase: !isLinux,
		});
		const excludes = new Gitignore(!isLinux).add(stringList(config.getValue(AiCliSetting.ExcludedPaths)));
		this.userExcludes = excludes.isEmpty ? undefined : excludes;
		this.respectGitignore = config.getValue<boolean>(AiCliSetting.RespectGitignore) !== false;
		this.clearGitignoreCache();
	}

	clearGitignoreCache(): void {
		this.gitBaseCache.clear();
		this.dirRules.clear();
		this.repoRoots.clear();
		this.nugetParents.clear();
	}

	/** The innermost workspace folder holding `file` and the path below it; undefined outside every folder. */
	split(file: URI): IFolderPath | undefined {
		const folder = this.workspaceService.getWorkspaceFolder(file);
		if (!folder) {
			return undefined;
		}
		const relative = this.uriIdentityService.extUri.relativePath(folder.uri, file);
		if (!relative) {
			return undefined;
		}
		return { folder, relParts: relative.split('/') };
	}

	isTextFile(file: URI): boolean {
		const inFolder = this.split(file);
		return this.textRules.isTextFile(inFolder ? inFolder.relParts.join('/') : file.path.split('/').pop() ?? '');
	}

	/**
	 * Below a built-in excluded folder (or one itself), as far as the path alone tells: no I/O, so
	 * not the NuGet `packages` folders. For events that come by the thousand (an install, a build).
	 */
	hasExcludedName(file: URI): boolean {
		const inFolder = this.split(file);
		return !!inFolder && hasExcludedSegment(inFolder.relParts, () => false);
	}

	/** Built-in excluded folder names only (cheap, no I/O but the NuGet check). */
	async hasExcludedSegment(file: URI): Promise<boolean> {
		const inFolder = this.split(file);
		if (!inFolder) {
			return false;
		}
		return this.excludedSegment(inFolder);
	}

	private async excludedSegment({ folder, relParts }: IFolderPath): Promise<boolean> {
		const nugetDirs: (readonly string[])[] = [];
		const sync = hasExcludedSegment(relParts, parentParts => {
			nugetDirs.push(parentParts);
			return false;
		});
		if (sync) {
			return true;
		}
		// `packages/` is excluded only next to a `.sln` (a NuGet folder), not in an npm workspace.
		for (const parentParts of nugetDirs) {
			if (await this.isNugetParent(joinPath(folder.uri, ...parentParts))) {
				return true;
			}
		}
		return false;
	}

	/** Whether `file` (or folder) is never tracked: excluded folder, `excludedPaths`, `.gitignore`. */
	async isExcluded(file: URI): Promise<boolean> {
		const inFolder = this.split(file);
		if (!inFolder) {
			return true;
		}
		if (await this.excludedSegment(inFolder)) {
			return true;
		}
		if (this.userExcludes?.ignores(inFolder.relParts.join('/'))) {
			return true;
		}
		return this.respectGitignore && this.isGitIgnored(inFolder);
	}

	private async isGitIgnored({ folder, relParts }: IFolderPath): Promise<boolean> {
		// Walk from the repo root (which may be above the workspace folder) down to the file.
		const base = await this.gitBase(folder.uri);
		const above = this.uriIdentityService.extUri.relativePath(base, folder.uri);
		const parts = above ? [...above.split('/'), ...relParts] : [...relParts];
		// dirs[i] is the folder `parts[0..i)` below the repo root, as isGitIgnored() asks for them.
		const dirs = parts.map((_, i) => joinPath(base, ...parts.slice(0, i)));
		const [rules, roots] = await Promise.all([
			Promise.all(dirs.map(dir => this.rulesOf(dir))),
			Promise.all(dirs.map(dir => this.isRepoRoot(dir))),
		]);
		return isGitIgnored(parts, {
			rulesOf: dirParts => rules[dirParts.length],
			isRepoRoot: dirParts => roots[dirParts.length],
		});
	}

	private key(uri: URI): string {
		return this.uriIdentityService.extUri.getComparisonKey(uri);
	}

	private isRepoRoot(dir: URI): Promise<boolean> {
		const key = this.key(dir);
		let result = this.repoRoots.get(key);
		if (!result) {
			result = this.fileService.exists(joinPath(dir, '.git'));
			this.repoRoots.set(key, result);
		}
		return result;
	}


	/** Innermost repo root at or above `folder`; `folder` itself when it is in no repo. */
	private gitBase(folder: URI): Promise<URI> {
		const key = this.key(folder);
		let result = this.gitBaseCache.get(key);
		if (!result) {
			result = (async () => {
				const extUri = this.uriIdentityService.extUri;
				for (let dir = folder; ; dir = extUri.dirname(dir)) {
					if (await this.isRepoRoot(dir)) {
						return dir;
					}
					if (extUri.isEqual(extUri.dirname(dir), dir)) {
						return folder;
					}
				}
			})();
			this.gitBaseCache.set(key, result);
		}
		return result;
	}

	private rulesOf(dir: URI): Promise<Gitignore | undefined> {
		const key = this.key(dir);
		let result = this.dirRules.get(key);
		if (!result) {
			result = (async () => {
				// info/exclude first so the folder's .gitignore wins, as in git.
				const [exclude, gitignore] = await Promise.all([
					this.isRepoRoot(dir).then(isRoot => isRoot ? this.readIfExists(joinPath(dir, '.git', 'info', 'exclude')) : undefined),
					this.readIfExists(joinPath(dir, '.gitignore')),
				]);
				if (exclude === undefined && gitignore === undefined) {
					return undefined;
				}
				try {
					return new Gitignore(!isLinux).add(exclude ?? '').add(gitignore ?? '');
				} catch (error) {
					this.logService.warn(`[aiCli] unreadable ignore rules in ${dir.toString()}`, error);
					return undefined;
				}
			})();
			this.dirRules.set(key, result);
		}
		return result;
	}

	private isNugetParent(dir: URI): Promise<boolean> {
		const key = this.key(dir);
		let result = this.nugetParents.get(key);
		if (!result) {
			result = this.fileService.resolve(dir).then(
				stat => (stat.children ?? []).some(child => child.name.toLowerCase().endsWith('.sln')),
				() => false);
			this.nugetParents.set(key, result);
		}
		return result;
	}

	private async readIfExists(file: URI): Promise<string | undefined> {
		try {
			return (await this.fileService.readFile(file)).value.toString();
		} catch {
			return undefined;
		}
	}

	override dispose(): void {
		this.clearGitignoreCache();
		super.dispose();
	}
}
