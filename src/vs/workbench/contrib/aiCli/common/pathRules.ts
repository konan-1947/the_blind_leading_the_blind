/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Which files AI CLI tracks (keeps a baseline for, opens diffs for), without
 * any file system access: callers pass paths relative to the workspace folder
 * (\`/\` separators) and lookups for what lives on disk.
 */

import { Gitignore } from './gitignore.js';

/** Built-in text file extensions (lowercase, matched as a suffix of the file name). */
export const DEFAULT_TEXT_EXTS: ReadonlySet<string> = new Set([
	'.agent.md', '.astro', '.ascx', '.asp', '.aspx', '.atom', '.axaml', '.axml',
	'.bash', '.bash_aliases', '.bash_login', '.bash_logout', '.bash_profile', '.bashrc',
	'.bat', '.bbx', '.bib', '.bpmn', '.brs',
	'.c', '.c++', '.c++m', '.cake', '.cbx', '.cc', '.ccm', '.cfg', '.cginc',
	'.chatmode.md', '.cjs', '.clj', '.cljc', '.cljs', '.cljx', '.clojure',
	'.cmake', '.cmd', '.code-profile', '.code-search', '.code-snippets',
	'.code-workspace', '.coffee', '.conf', '.containerfile', '.copilotmd',
	'.cpp', '.cppm', '.cs', '.csh', '.cshrc', '.cshtml', '.cson', '.css',
	'.css.map', '.csx', '.cts', '.cu', '.cuh', '.cxx', '.cxxm',
	'.dart', '.diff', '.directory', '.dita', '.ditamap', '.dsql', '.dtd', '.dtml',
	'.ebuild', '.eclass', '.edn', '.ejs', '.ent', '.erb', '.es6', '.eslintrc',
	'.eslintrc.json', '.eyaml', '.eyml',
	'.fish', '.fs', '.fsi', '.fsproj', '.fsscript', '.fsx', '.fxml', '.fx', '.fxh',
	'.geojson', '.git-blame-ignore-revs', '.gitattributes', '.gitconfig',
	'.gitignore', '.gitignore_global', '.gitmodules', '.go', '.gradle', '.gradle.kts',
	'.groovy', '.gvy', '.gyp', '.gypi',
	'.h', '.h++', '.h.in', '.handlebars', '.har', '.hbs', '.hh', '.hintrc',
	'.hjs',
	'.hlsl', '.hlsli', '.hpp', '.hpp.in', '.htm', '.html', '.hxx',
	'.i', '.iced', '.iml', '.ini', '.ino', '.inl', '.instructions.md', '.ipy',
	'.ipp', '.ipynb', '.isml', '.ixx',
	'.j2', '.jade', '.java', '.jav', '.jl', '.jmd', '.jenkinsfile', '.jinja2',
	'.jmx', '.js', '.js.map', '.jsfmtrc', '.jshintrc', '.jshtm', '.jslintrc',
	'.json', '.jsonc', '.jsonl', '.jsonld', '.jsp', '.jsx',
	'.ksh',
	'.launch', '.less', '.litcoffee', '.log', '.ltx', '.lua',
	'.m', '.mak', '.markdown', '.markdn', '.md', '.mdoc', '.mdown', '.mdtext',
	'.mdtxt', '.mk', '.mkd', '.mkdn', '.mjs', '.mm', '.mod', '.mts', '.mxml',
	'.ndjson', '.nf', '.nqp', '.npmignore', '.npmrc', '.nuspec',
	'.opml', '.owl',
	'.p6', '.pac', '.patch', '.php', '.php4', '.php5', '.phtml', '.pl', '.pl6',
	'.pm', '.pm6', '.pod', '.podspec', '.profile', '.proj', '.prompt.md',
	'.properties', '.props', '.ps1', '.psd1', '.psgi', '.psh', '.psm1',
	'.psrc', '.pssc', '.pt', '.pubxml', '.pubxml.user', '.publishsettings',
	'.pug', '.py', '.pyi', '.pyt', '.pyw',
	'.r', '.rake', '.raku', '.rakudoc', '.rakumod', '.rakutest', '.razor',
	'.rb', '.rbi', '.rbx', '.rbxlx', '.rbxmx', '.rdf', '.rej', '.repo',
	'.rhtml', '.rjs', '.rng', '.ron', '.ronn', '.rprofile', '.rpy', '.rs', '.rst',
	'.rt', '.ru',
	'.sass', '.scss', '.shader', '.sh', '.shproj', '.shtml', '.slnx', '.sql',
	'.storyboard', '.sty', '.svg', '.svelte', '.swift', '.swcrc',
	'.t', '.targets', '.tcshrc', '.tex', '.tld', '.tmx', '.toml', '.tpp', '.ts',
	'.ts.map', '.tsbuildinfo', '.tsx', '.txx', '.txt',
	'.vba', '.vb', '.vbs', '.vbproj', '.vbproj.user', '.vcxproj',
	'.vcxproj.filters', '.volt', '.vue',
	'.wat', '.webmanifest', '.winget', '.workbook', '.wsdl', '.wxi', '.wxl',
	'.wxs',
	'.xaml', '.xbl', '.xht', '.xhtml', '.xib', '.xlf', '.xliff', '.xml',
	'.xoml', '.xpdl', '.xprofile', '.xsession', '.xsessionrc', '.xsl', '.xslt',
	'.xsd', '.xul',
	'.yaml', '.yaml-tmlanguage', '.yaml-tmpreferences', '.yaml-tmtheme',
	'.yash_profile', '.yashrc', '.yml',
	'.zlogin', '.zlogout', '.zprofile', '.zsh', '.zsh-theme', '.zshenv', '.zshrc',
]);

/** Built-in text file names (lowercase). */
export const DEFAULT_TEXT_FILENAMES: ReadonlySet<string> = new Set([
	'.babelrc', '.condarc', '.containerignore', '.devcontainer-internal.json',
	'.dockerignore', '.editorconfig', '.env', '.envrc', '.flake8', '.flaskenv',
	'.git-blame-ignore-revs', '.gitattributes', '.gitconfig', '.gitignore',
	'.gitignore_global', '.gitmodules', '.hushlogin', '.jscsrc', '.jshintrc',
	'.npmignore', '.npmrc', '.pep8', '.pylintrc', '.pypirc', '.vuerc',
	'apkbuild', 'cmakecache.txt', 'cmakelists.txt', 'containerfile',
	'constraints.txt', 'devcontainer-feature.json', 'dockerfile', 'gnumakefile',
	'jenkinsfile', 'makefile', 'ocamlmakefile', 'pipfile', 'pipfile.lock',
	'pkgbuild', 'poetry.lock', 'requirements.in', 'requirements.txt', 'uv.lock',
	'user-dirs.dirs',
]);

/** Built-in text file name patterns (matched on the lowercase file name). */
export const DEFAULT_TEXT_FILENAME_PATTERNS: readonly RegExp[] = [
	/^.*\.containerfile$/i,
	/^.*\.dockerignore$/i,
	/^.*\.dockerfile$/i,
	/^.*constraints.*\.txt$/i,
	/^.*requirements.*\.(txt|in)$/i,
	/^containerfile\..*$/i,
	/^dockerfile\..*$/i,
	/^jenkinsfile.*$/i,
	/^.*\.env\..*$/i,
	/^.*\.log\..*$/i,
];

/**
 * Path segments never tracked, matched against whole components of the path
 * relative to the workspace folder (so a repo cloned under `~/build/proj` is
 * still tracked). `packages` is only excluded next to a `.sln` (NuGet).
 */
export const EXCLUDED_SEGMENTS: ReadonlySet<string> = new Set([
	'node_modules',
	'.git',
	'.next',
	'.nuxt',
	'out',
	'dist',
	'build',
	'.vscode',
	'.idea',
	'.claude',
	// .NET / Visual Studio
	'bin',
	'obj',
	'TestResults',
	'artifacts',
	'.vs',
	// Java / JVM
	'target',
	'.gradle',
	'.settings',
	'.classpath',
	'.project',
	// Python
	'venv',
	'.venv',
	'env',
	'.env',
	'__pycache__',
	'.pytest_cache',
	'.mypy_cache',
	'.ruff_cache',
	'site-packages',
	'dist-info',
	'egg-info',
]);

export type FileDetectionMode = 'defaultAndCustom' | 'customOnly';

export interface ITextFileRulesOptions {
	readonly mode: FileDetectionMode;
	/** `includedPaths` plus the deprecated settings, as `.gitignore` patterns. */
	readonly includedPatterns: readonly string[];
	/** Case-insensitive matching (Windows, macOS). */
	readonly ignoreCase: boolean;
}

export class TextFileRules {

	private readonly included: Gitignore | undefined;
	private readonly builtIn: boolean;

	constructor(options: ITextFileRulesOptions) {
		this.builtIn = options.mode !== 'customOnly';
		const included = new Gitignore(options.ignoreCase).add(options.includedPatterns);
		this.included = included.isEmpty ? undefined : included;
	}

	/**
	 * Whether a file is tracked. `relPath` is relative to its workspace folder,
	 * or just the file name when it is in no folder.
	 *
	 * 1. Matches a `!…` pattern of includedPaths → not tracked (removes built-in types too).
	 * 2. Matches an include pattern → tracked.
	 * 3. Otherwise the built-in lists decide (empty in `customOnly` mode).
	 */
	isTextFile(relPath: string): boolean {
		if (this.included) {
			const result = this.included.test(relPath);
			if (result.unignored) {
				return false;
			}
			if (result.ignored) {
				return true;
			}
		}
		if (!this.builtIn) {
			return false;
		}
		const lowerName = basename(relPath).toLowerCase();
		if (DEFAULT_TEXT_FILENAMES.has(lowerName)) {
			return true;
		}
		if (DEFAULT_TEXT_FILENAME_PATTERNS.some(pattern => pattern.test(lowerName))) {
			return true;
		}
		for (const ext of DEFAULT_TEXT_EXTS) {
			if (lowerName.endsWith(ext)) {
				return true;
			}
		}
		return false;
	}
}

/**
 * The content looks binary (a NUL byte in the first 8 KB): skipped even when a
 * pattern matches, since a broad pattern like `templates/` can pull in images.
 */
export function looksBinary(content: string): boolean {
	return content.slice(0, 8192).includes('\0');
}

export const LEGACY_INCLUDE_KEYS = ['supportedFileExtensions', 'supportedFilenames', 'supportedFilenamePatterns'] as const;
export type LegacyIncludeKey = typeof LEGACY_INCLUDE_KEYS[number];

/**
 * The three deprecated settings as `.gitignore` patterns: extension `.prisma`
 * → `*.prisma`; names and `*`/`?` patterns stay (they match the file name at
 * any depth, like a pattern without `/`).
 */
export function legacyToPattern(key: LegacyIncludeKey, value: string): string {
	const v = value.trim();
	if (key === 'supportedFileExtensions') {
		return `*${v.startsWith('.') ? v : `.${v}`}`;
	}
	// A leading `#` / `!` means something in .gitignore; `[` opens a class.
	const escaped = key === 'supportedFilenames' ? v.replace(/[*?[\\]/g, '\\$&') : v.replace(/\[/g, '\\[');
	return /^[#!]/.test(escaped) ? `\\${escaped}` : escaped;
}

/** Non-empty trimmed strings of a setting value; anything else is dropped. */
export function stringList(values: unknown): string[] {
	if (!Array.isArray(values)) {
		return [];
	}
	return values.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map(v => v.trim());
}

/**
 * Whether a path relative to a workspace folder has a built-in excluded segment.
 * `isNugetPackagesParent(parts)` says whether the folder `parts` (relative to
 * the same root) holds a `.sln`, which makes its `packages/` a NuGet folder.
 */
export function hasExcludedSegment(relParts: readonly string[], isNugetPackagesParent: (parentParts: readonly string[]) => boolean): boolean {
	for (let i = 0; i < relParts.length; i++) {
		const part = relParts[i];
		if (EXCLUDED_SEGMENTS.has(part)) {
			return true;
		}
		if (part === 'packages' && isNugetPackagesParent(relParts.slice(0, i))) {
			return true;
		}
	}
	return false;
}

export interface IGitignoreLookup {
	/** Rules of the folder `dirParts` (its `.gitignore`, plus `.git/info/exclude` at a repo root); undefined if none. */
	rulesOf(dirParts: readonly string[]): Gitignore | undefined;
	/** Whether the folder `dirParts` is a repo root (holds `.git`). */
	isRepoRoot(dirParts: readonly string[]): boolean;
}

/**
 * Walks from the repo root down to the file's folder, applying each folder's
 * rules to the path below it; a deeper match overrides a shallower one
 * (`!keep.log` re-includes), and a nested repo starts over with its own rules.
 * `parts` is relative to the repo root (or the workspace folder when in no repo).
 *
 * Known gaps versus git: the global `core.excludesFile` is not read, and a file
 * inside an ignored folder can still be re-included by a deeper `.gitignore`.
 */
export function isGitIgnored(parts: readonly string[], lookup: IGitignoreLookup): boolean {
	let ignored = false;
	for (let i = 0; i < parts.length; i++) {
		const dirParts = parts.slice(0, i);
		if (i > 0 && lookup.isRepoRoot(dirParts)) {
			ignored = false;
		}
		const rules = lookup.rulesOf(dirParts);
		if (!rules) {
			continue;
		}
		const result = rules.test(parts.slice(i).join('/'));
		if (result.ignored) {
			ignored = true;
		} else if (result.unignored) {
			ignored = false;
		}
	}
	return ignored;
}

function basename(relPath: string): string {
	const index = relPath.lastIndexOf('/');
	return index === -1 ? relPath : relPath.slice(index + 1);
}
