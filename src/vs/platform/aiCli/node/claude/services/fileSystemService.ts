/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * FileSystem Service
 * File operation wrappers + file search
 */

import { promises as fs, constants as fsConstants, Stats } from 'fs';
import { homedir, tmpdir } from 'os';
import * as path from '../../../../../base/common/path.js';
import { execFile, ExecFileException } from 'child_process';
import type FuseType from 'fuse.js';
import { rgDiskPath } from '../../../../../base/node/ripgrep.js';
import { IClaudeUiHost } from './claudeUiHost.js';
import { createDecorator } from '../../../../instantiation/common/instantiation.js';

/**
 * Whether an error is an ExecFileException
 */
function isExecException(error: unknown): error is ExecFileException {
	return error instanceof Error && ('code' in error || 'signal' in error);
}

export const IFileSystemService = createDecorator<IFileSystemService>('claudeUi.fileSystemService');

/**
 * File search result item
 */
export interface FileSearchResult {
	path: string;      // relative path
	name: string;      // file name
	type: 'file' | 'directory';
}

export interface IFileSystemService {
	readonly _serviceBrand: undefined;

	readFile(filePath: string): Promise<Uint8Array>;
	writeFile(filePath: string, content: Uint8Array): Promise<void>;
	delete(filePath: string, options?: { recursive?: boolean }): Promise<void>;
	rename(source: string, target: string): Promise<void>;
	createDirectory(dirPath: string): Promise<void>;
	/** Entries of a directory with whether each is a file or a directory (others are left out). */
	readDirectory(dirPath: string): Promise<[string, 'file' | 'directory'][]>;
	stat(filePath: string): Promise<Stats>;

	/**
	 * List files with Ripgrep (no search, returns the raw list)
	 * @param cwd working directory
	 * @returns array of file paths (relative)
	 */
	listFilesWithRipgrep(cwd: string): Promise<string[]>;

	/**
	 * Search files (full pipeline: Ripgrep + directory extraction + Fuse.js)
	 * @param pattern search pattern
	 * @param cwd working directory
	 * @returns array of file search results
	 */
	searchFiles(pattern: string, cwd: string): Promise<FileSearchResult[]>;

	/**
	 * Search files with the VS Code API (Ripgrep fallback)
	 * @param pattern search pattern
	 * @param cwd working directory
	 * @returns array of file search results
	 */
	searchFilesWithWorkspace(pattern: string, cwd: string): Promise<FileSearchResult[]>;

	/**
	 * Extract all parent directories from a list of file paths (matches the official implementation)
	 * @param filePaths array of file paths (relative)
	 * @returns deduplicated directory paths (relative, with a trailing /)
	 */
	extractParentDirectories(filePaths: string[]): string[];

	/**
	 * Get the top-level workspace directories (for an empty query)
	 * @param cwd working directory
	 * @returns array of top-level directories
	 */
	getTopLevelDirectories(cwd: string): Promise<FileSearchResult[]>;

	/**
	 * Normalize to an absolute path
	 * @param filePath file path (absolute or relative)
	 * @param cwd working directory
	 * @returns normalized absolute path
	 */
	normalizeAbsolutePath(filePath: string, cwd: string): string;

	/**
	 * Convert to a workspace-relative path
	 * @param absolutePath absolute path
	 * @param cwd working directory
	 * @returns relative path
	 */
	toWorkspaceRelative(absolutePath: string, cwd: string): string;

	/**
	 * Resolve a file path (supports ~ expansion and relative paths)
	 * @param filePath file path
	 * @param cwd working directory
	 * @returns normalized absolute path
	 */
	resolveFilePath(filePath: string, cwd: string): string;

	/**
	 * Check whether a path exists
	 * @param target target path
	 * @returns whether it exists
	 */
	pathExists(target: string): Promise<boolean>;

	/**
	 * Check whether a file is executable
	 * @param target target path
	 * @returns whether it is executable
	 */
	isExecutable(target: string): Promise<boolean>;

	/**
	 * Sanitize a file name (remove illegal characters)
	 * @param fileName original file name
	 * @returns sanitized file name
	 */
	sanitizeFileName(fileName: string): string;

	/**
	 * Create a temporary file
	 * @param fileName file name
	 * @param content file content
	 * @returns temporary file path
	 */
	createTempFile(fileName: string, content: string): Promise<string>;

	/**
	 * Resolve and find an existing path (with fuzzy search)
	 * @param filePath file path
	 * @param cwd working directory
	 * @param searchResults optional search results (if given, fuzzy matching is used)
	 * @returns existing absolute path
	 */
	resolveExistingPath(filePath: string, cwd: string, searchResults?: FileSearchResult[]): Promise<string>;

	/**
	 * Find files (full business logic)
	 * - An empty query returns top-level content (directories + top-level files)
	 * - A non-empty query: Ripgrep + directory extraction + Fuse.js
	 * - Falls back to the VS Code API automatically
	 * @param pattern search pattern (optional; an empty query returns top-level content)
	 * @param cwd working directory
	 * @returns array of file search results
	 */
	findFiles(pattern: string | undefined, cwd: string): Promise<FileSearchResult[]>;
}

export class FileSystemService implements IFileSystemService {
	readonly _serviceBrand: undefined;

	// ===== Basic file operations =====

	constructor(@IClaudeUiHost private readonly host: IClaudeUiHost) { }

	readFile(filePath: string): Promise<Uint8Array> {
		return fs.readFile(filePath);
	}

	writeFile(filePath: string, content: Uint8Array): Promise<void> {
		return fs.writeFile(filePath, content);
	}

	delete(filePath: string, options?: { recursive?: boolean }): Promise<void> {
		return fs.rm(filePath, { recursive: options?.recursive ?? false, force: false });
	}

	rename(source: string, target: string): Promise<void> {
		return fs.rename(source, target);
	}

	async createDirectory(dirPath: string): Promise<void> {
		await fs.mkdir(dirPath, { recursive: true });
	}

	async readDirectory(dirPath: string): Promise<[string, 'file' | 'directory'][]> {
		const entries = await fs.readdir(dirPath, { withFileTypes: true });
		const result: [string, 'file' | 'directory'][] = [];
		for (const entry of entries) {
			if (entry.isDirectory()) {
				result.push([entry.name, 'directory']);
			} else if (entry.isFile()) {
				result.push([entry.name, 'file']);
			}
		}
		return result;
	}

	stat(filePath: string): Promise<Stats> {
		return fs.stat(filePath);
	}

	// ===== File search (fully matches the official implementation) =====

	/**
	 * List all files with Ripgrep (no search, returns the raw list)
	 */
	async listFilesWithRipgrep(cwd: string): Promise<string[]> {
		// 1. Build the ripgrep arguments
		const args = ['--files', '--follow', '--hidden'];

		// 2. Add exclusion rules
		const excludeGlobs = await this.buildExcludePatterns();
		for (const glob of excludeGlobs) {
			args.push('--glob', `!${glob}`);
		}

		// 3. Run ripgrep and return the raw file path list
		const rawPaths = await this.execRipgrep(args, cwd);

		// 4. Convert to relative paths
		return rawPaths.map(rawPath => {
			const absolute = this.normalizeAbsolutePath(rawPath.replace(/^\.\//, ''), cwd);
			return this.toWorkspaceRelative(absolute, cwd);
		});
	}

	/**
	 * Search files (full pipeline: matches the official implementation)
	 * 1. Ripgrep lists all files
	 * 2. Extract parent directories
	 * 3. Merge [directories, files]
	 * 4. Fuse.js fuzzy search over the whole list
	 */
	async searchFiles(pattern: string, cwd: string): Promise<FileSearchResult[]> {
		// 1. Get the file list with Ripgrep
		const files = await this.listFilesWithRipgrep(cwd);

		// 2. Extract all parent directories (with a trailing /)
		const directories = this.extractParentDirectories(files);

		// 3. Merge: [directories first, files after]
		const allPaths = [...directories, ...files];

		// 4. Fuse.js search over the whole list (matches official)
		return this.fuseSearchPaths(allPaths, pattern);
	}

	/**
	 * Fallback when ripgrep fails: walk the folder (bounded) and match names containing the pattern
	 */
	async searchFilesWithWorkspace(pattern: string, cwd: string): Promise<FileSearchResult[]> {
		const needle = pattern.replace(/[*?]/g, '').toLowerCase();
		const skip = new Set(['node_modules', '.git']);
		const results: FileSearchResult[] = [];
		const queue: string[] = [cwd];
		let visited = 0;
		while (queue.length && results.length < 100 && visited < 5000) {
			const dir = queue.shift()!;
			visited++;
			let entries: [string, 'file' | 'directory'][];
			try {
				entries = await this.readDirectory(dir);
			} catch {
				continue;
			}
			for (const [name, type] of entries) {
				const full = path.join(dir, name);
				if (type === 'directory') {
					if (!skip.has(name)) {
						queue.push(full);
					}
				} else if (name.toLowerCase().includes(needle)) {
					results.push({ path: this.toWorkspaceRelative(full, cwd), name, type: 'file' });
				}
			}
		}
		return results;
	}

	/**
	 * Extract all parent directories from a list of file paths (fully matches the official implementation)
	 */
	extractParentDirectories(filePaths: string[]): string[] {
		const dirSet = new Set<string>();

		filePaths.forEach(filePath => {
			let current = path.dirname(filePath);

			// Walk upwards, adding every parent directory
			while (current !== '.' && current !== path.parse(current).root) {
				dirSet.add(current);
				current = path.dirname(current);
			}
		});

		// Return the directory list with a trailing / marking directories
		return Array.from(dirSet).map(dir => dir + path.sep);
	}

	/**
	 * Get the top-level workspace directories (for an empty query)
	 */
	async getTopLevelDirectories(cwd: string): Promise<FileSearchResult[]> {
		try {
			const entries = await this.readDirectory(cwd);
			const results: FileSearchResult[] = [];

			for (const [name, type] of entries) {
				if (type === 'directory') {
					results.push({
						path: name,
						name: name,
						type: 'directory'
					});
				}
			}

			return results.sort((a, b) => a.name.localeCompare(b.name));
		} catch {
			return [];
		}
	}

	/**
	 * Get the top-level workspace content (directories + top-level files, for an empty query)
	 */
	async getTopLevelContents(cwd: string): Promise<FileSearchResult[]> {
		try {
			const files = await this.listFilesWithRipgrep(cwd);
			const directories = this.extractParentDirectories(files);
			const allPaths = [...directories, ...files];

			return this.extractTopLevelItems(allPaths);

		} catch (error) {
			// Ripgrep failed, fall back to the VS Code API
			console.warn('[FileSystemService] Ripgrep failed in getTopLevelContents, falling back to readDirectory:', error);

			try {
				const entries = await this.readDirectory(cwd);
				const results: FileSearchResult[] = [];

				for (const [name, type] of entries) {
					if (type === 'directory') {
						results.push({ path: name, name: name, type: 'directory' });
					} else {
						results.push({ path: name, name: name, type: 'file' });
					}
				}

				return results.sort((a, b) => {
					if (a.type === 'directory' && b.type === 'file') { return -1; }
					if (a.type === 'file' && b.type === 'directory') { return 1; }
					return a.name.localeCompare(b.name);
				});
			} catch (fallbackError) {
				console.error('[FileSystemService] getTopLevelContents fallback also failed:', fallbackError);
				return [];
			}
		}
	}

	/**
	 * Extract top-level items
	 * Takes the first path segment of every path and determines whether it is a directory
	 */
	extractTopLevelItems(allPaths: string[]): FileSearchResult[] {
		const topLevelSet = new Set<string>();
		const maxItems = 200;

		for (const filePath of allPaths) {
			const firstLevel = filePath.split(path.sep)[0];
			if (firstLevel) {
				topLevelSet.add(firstLevel);
				if (topLevelSet.size >= maxItems) { break; }
			}
		}

		return Array.from(topLevelSet).sort().map(topLevel => {
			const hasChildren = allPaths.some(p => p.startsWith(topLevel + path.sep));

			return {
				path: hasChildren ? topLevel + path.sep : topLevel,
				name: path.basename(topLevel),
				type: hasChildren ? 'directory' as const : 'file' as const
			};
		});
	}

	// ===== Private helpers =====

	/**
	 * Run a Ripgrep command (matches the official implementation)
	 */
	private async execRipgrep(args: string[], cwd: string): Promise<string[]> {
		const { command, args: defaultArgs } = await this.getRipgrepCommand();

		return new Promise((resolve, reject) => {
			execFile(command, [...defaultArgs, ...args], {
				cwd,
				maxBuffer: 20 * 1024 * 1024,  // 20MB (matches official)
				timeout: 10_000                // 10 seconds (matches official)
			}, (error, stdout) => {
				// No error, return normally
				if (!error) {
					resolve(stdout.split(/\r?\n/).filter(Boolean));
					return;
				}

				// Use a type guard to access error properties safely
				if (isExecException(error)) {
					// code === 1 means no matches, not an error
					if (error.code === 1) {
						resolve([]);
						return;
					}

					// Timed out or buffer overflowed, but there are partial results
					const hasOutput = stdout && stdout.trim().length > 0;
					if ((error.signal === 'SIGTERM' || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') && hasOutput) {
						const lines = stdout.split(/\r?\n/).filter(Boolean);
						// Drop the possibly incomplete last line
						resolve(lines.length > 0 ? lines.slice(0, -1) : []);
						return;
					}
				}

				reject(error);
			});
		});
	}

	/**
	 * Get the Ripgrep command path (matches the official implementation, skips system detection)
	 */
	private async getRipgrepCommand(): Promise<{ command: string; args: string[] }> {
		// The ripgrep that ships with the app
		return { command: await rgDiskPath(), args: [] };
	}

	/**
	 * Search a path list with Fuse.js (fully matches the official implementation)
	 * @param paths path list (relative, directories with a trailing /)
	 * @param pattern search pattern
	 * @returns search results
	 */
	private async fuseSearchPaths(paths: string[], pattern: string): Promise<FileSearchResult[]> {
		const Fuse = (await import('fuse.js')).default as typeof FuseType;
		// 1. Prepare data items
		const items = paths.map(filePath => {
			const isDirectory = filePath.endsWith(path.sep);
			const cleanPath = isDirectory ? filePath.slice(0, -1) : filePath;

			return {
				path: filePath,
				filename: path.basename(cleanPath),
				testPenalty: cleanPath.includes('test') || cleanPath.includes('spec') ? 1 : 0,
				isDirectory
			};
		});

		// 2. If the query contains a path separator, keep only items with the same parent directory
		const lastSep = pattern.lastIndexOf(path.sep);
		let filteredItems = items;

		if (lastSep > 2) {
			const dirPrefix = pattern.substring(0, lastSep);
			filteredItems = items.filter(item =>
				item.path.substring(0, lastSep).startsWith(dirPrefix)
			);
		}

		// 3. Fuzzy search with Fuse.js (fully matches the official config)
		const fuse = new Fuse(filteredItems, {
			includeScore: true,
			threshold: 0.5,
			keys: [
				{ name: 'path', weight: 1 },
				{ name: 'filename', weight: 2 }  // file name weighs more
			]
		});

		const results = fuse.search(pattern, { limit: 100 });

		// 4. Secondary sort: by score when the difference > 0.05, otherwise test files go last
		const sorted = results.sort((a, b) => {
			const scoreA = a.score ?? 0;
			const scoreB = b.score ?? 0;

			if (Math.abs(scoreA - scoreB) > 0.05) {
				return scoreA - scoreB;
			}
			return a.item.testPenalty - b.item.testPenalty;
		});

		// 5. Convert to the result format (limit 100)
		return sorted.slice(0, 100).map(r => {
			const cleanPath = r.item.isDirectory ? r.item.path.slice(0, -1) : r.item.path;

			return {
				path: cleanPath,
				name: r.item.filename,
				type: r.item.isDirectory ? 'directory' : 'file'
			};
		});
	}

	/**
	 * Normalize an absolute path (public, used by handlers)
	 */
	normalizeAbsolutePath(filePath: string, cwd: string): string {
		return path.isAbsolute(filePath)
			? path.normalize(filePath)
			: path.normalize(path.join(cwd, filePath));
	}

	/**
	 * Convert to a workspace-relative path (public, used by handlers)
	 */
	toWorkspaceRelative(absolutePath: string, cwd: string): string {
		const normalized = path.normalize(absolutePath);
		const normalizedCwd = path.normalize(cwd);

		if (normalized.startsWith(normalizedCwd)) {
			return normalized.substring(normalizedCwd.length + 1);
		}

		return normalized;
	}

	/**
	 * Resolve a file path (supports ~ expansion and relative paths)
	 */
	resolveFilePath(filePath: string, cwd: string): string {
		if (!filePath) {
			return cwd;
		}

		// Expand ~ to the user's home directory
		const expanded = filePath.startsWith('~')
			? path.join(homedir(), filePath.slice(1))
			: filePath;

		// Make absolute
		const absolute = path.isAbsolute(expanded)
			? expanded
			: path.join(cwd, expanded);

		return path.normalize(absolute);
	}

	/**
	 * Check whether a file is executable
	 * @param target target path
	 * @returns whether it is executable
	 */
	async isExecutable(target: string): Promise<boolean> {
		try {
			await fs.access(target, fsConstants.X_OK);
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * Check whether a path exists
	 */
	async pathExists(target: string): Promise<boolean> {
		try {
			await fs.access(target, fsConstants.F_OK);
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * Sanitize a file name (remove illegal characters)
	 */
	sanitizeFileName(fileName: string): string {
		const fallback = fileName && fileName.trim() ? fileName.trim() : 'claude.txt';
		return fallback.replace(/[<>:"\\/|?*\x00-\x1F]/g, '_');
	}

	/**
	 * Create a temporary file
	 */
	async createTempFile(fileName: string, content: string): Promise<string> {
		const tempDir = await fs.mkdtemp(path.join(tmpdir(), 'claude-'));
		const sanitized = this.sanitizeFileName(fileName);
		const filePath = path.join(tempDir, sanitized);
		await fs.writeFile(filePath, content, 'utf8');
		return filePath;
	}

	/**
	 * Resolve and find an existing path (with fuzzy search)
	 */
	async resolveExistingPath(filePath: string, cwd: string, searchResults?: FileSearchResult[]): Promise<string> {
		// 1. Try resolving the path directly
		const absoluteCandidate = this.resolveFilePath(filePath, cwd);
		if (await this.pathExists(absoluteCandidate)) {
			return absoluteCandidate;
		}

		// 2. If search results were given, use the first match
		if (searchResults && searchResults.length > 0) {
			const candidate = searchResults[0].path;
			const absolute = this.resolveFilePath(candidate, cwd);
			if (await this.pathExists(absolute)) {
				return absolute;
			}
		}

		// 3. Return the original candidate path (even if it does not exist)
		return absoluteCandidate;
	}

	/**
	 * Find files (full business logic)
	 */
	async findFiles(pattern: string | undefined, cwd: string): Promise<FileSearchResult[]> {
		// An empty query returns top-level content (directories + top-level files)
		if (!pattern || !pattern.trim()) {
			return await this.getTopLevelContents(cwd);
		}

		// Other patterns use the full search pipeline (Ripgrep + directory extraction + Fuse.js)
		try {
			return await this.searchFiles(pattern, cwd);
		} catch (error) {
			// Ripgrep failed, fall back to the VS Code API
			console.warn(`[FileSystemService] Ripgrep search failed, falling back to VSCode API:`, error);

			try {
				return await this.searchFilesWithWorkspace(pattern, cwd);
			} catch (fallbackError) {
				console.error(`[FileSystemService] Fallback search also failed:`, fallbackError);
				return [];
			}
		}
	}

	/**
	 * Build the exclusion pattern array (read from VS Code config and .gitignore)
	 * Private, used internally by searchFilesWithRipgrep
	 */
	private async buildExcludePatterns(): Promise<string[]> {
		const patterns = new Set<string>([
			'**/node_modules/**',
			'**/.git/**',
			'**/dist/**',
			'**/build/**',
			'**/.next/**',
			'**/.nuxt/**',
			'**/.DS_Store',
			'**/Thumbs.db',
			'**/*.log',
			'**/.env',
			'**/.env.*'
		]);

		try {
			const searchExclude = this.host.getSetting<Record<string, boolean>>('search.exclude') ?? {};
			const filesExclude = this.host.getSetting<Record<string, boolean>>('files.exclude') ?? {};

			for (const [glob, enabled] of Object.entries(searchExclude)) {
				if (enabled && typeof glob === 'string' && glob.length > 0) {
					patterns.add(glob);
				}
			}

			for (const [glob, enabled] of Object.entries(filesExclude)) {
				if (enabled && typeof glob === 'string' && glob.length > 0) {
					patterns.add(glob);
				}
			}

			const useIgnoreFiles = this.host.getSetting<boolean>('search.useIgnoreFiles') ?? true;
			if (useIgnoreFiles) {
				for (const folder of this.host.workspaceFolders) {
					const gitignorePatterns = await this.readGitignoreFile(path.join(folder.path, '.gitignore'));
					gitignorePatterns.forEach(p => patterns.add(p));
				}
				const globalPatterns = await this.readGitignoreFile(path.join(homedir(), '.config', 'git', 'ignore'));
				globalPatterns.forEach(p => patterns.add(p));
			}
		} catch {
			// ignore errors
		}

		return Array.from(patterns);
	}

	/**
	 * Read and parse a gitignore file
	 */
	private async readGitignoreFile(filePath: string): Promise<string[]> {
		try {
			return this.parseGitignore(await fs.readFile(filePath, 'utf8'));
		} catch {
			// ignore errors
		}
		return [];
	}

	/**
	 * Parse .gitignore content
	 */
	private parseGitignore(content: string): string[] {
		const results: string[] = [];

		for (const rawLine of content.split(/\r?\n/)) {
			const line = rawLine.trim();
			if (!line || line.startsWith('#') || line.startsWith('!')) {
				continue;
			}

			let transformed = line;
			if (transformed.endsWith('/')) {
				transformed = `${transformed.slice(0, -1)}/**`;
			}
			if (transformed.startsWith('/')) {
				transformed = transformed.slice(1);
			} else {
				transformed = `**/${transformed}`;
			}
			results.push(transformed);
		}

		return results;
	}
}
