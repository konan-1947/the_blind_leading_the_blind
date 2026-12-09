/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { Gitignore } from '../../common/gitignore.js';
import { hasExcludedSegment, isGitIgnored, legacyToPattern, looksBinary, stringList, TextFileRules } from '../../common/pathRules.js';

suite('AiCli - pathRules', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	suite('Gitignore', () => {

		test('the includedPaths examples from the setting description', () => {
			const g = new Gitignore().add(['*.prisma', 'Jenkinsfile', 'config.*.local', 'templates/**/*.tpl', '/scripts/*']);
			assert.ok(g.ignores('schema.prisma'));
			assert.ok(g.ignores('db/deep/schema.prisma'));
			assert.ok(!g.ignores('schema.prisma.bak'));
			assert.ok(g.ignores('Jenkinsfile'));
			assert.ok(g.ignores('ci/Jenkinsfile'));
			assert.ok(!g.ignores('Jenkinsfile.groovy'));
			assert.ok(g.ignores('config.dev.local'));
			assert.ok(g.ignores('app/config.prod.local'));
			assert.ok(g.ignores('templates/a.tpl'));
			assert.ok(g.ignores('templates/x/y/a.tpl'));
			assert.ok(!g.ignores('other/templates/a.tpl'));
			assert.ok(g.ignores('scripts/run.sh'));
			assert.ok(!g.ignores('sub/scripts/run.sh'));
			assert.ok(g.ignores('scripts/deep/run.sh'), 'parent folder scripts/deep is matched by /scripts/*');
		});

		test('.prisma alone only matches a file named .prisma', () => {
			const g = new Gitignore().add(['.prisma']);
			assert.ok(g.ignores('.prisma'));
			assert.ok(!g.ignores('schema.prisma'));
		});

		test('negation: last match wins, test reports unignored', () => {
			const g = new Gitignore().add(['*.log', '!keep.log']);
			assert.deepStrictEqual(g.test('a.log'), { ignored: true, unignored: false });
			assert.deepStrictEqual(g.test('keep.log'), { ignored: false, unignored: true });
			assert.deepStrictEqual(g.test('a.txt'), { ignored: false, unignored: false });
			assert.deepStrictEqual(new Gitignore().add(['!*.lock']).test('yarn.lock'), { ignored: false, unignored: true });
		});

		test('an ignored folder cannot be re-included below', () => {
			const g = new Gitignore().add(['build/', '!build/keep.txt']);
			assert.ok(g.ignores('build/keep.txt'));
			assert.ok(!g.ignores('build'), 'build/ matches folders only');
			assert.ok(g.ignores('build/'), 'trailing slash marks a folder');
		});

		test('** forms', () => {
			const g = new Gitignore().add(['**/logs', 'a/**/b', 'out/**']);
			assert.ok(g.ignores('logs'));
			assert.ok(g.ignores('x/y/logs'));
			assert.ok(g.ignores('x/logs/file'));
			assert.ok(g.ignores('a/b'));
			assert.ok(g.ignores('a/x/y/b'));
			assert.ok(g.ignores('out/x/y.js'));
			assert.ok(!g.ignores('out'));
		});

		test('comments, escapes, classes and ?', () => {
			const g = new Gitignore().add('# comment\n\n\\#hash\n\\!bang\nfile[0-9].txt\nx?.md\n[!a]b\n');
			assert.ok(g.ignores('#hash'));
			assert.ok(g.ignores('!bang'));
			assert.ok(g.ignores('file3.txt'));
			assert.ok(!g.ignores('fileA.txt'));
			assert.ok(g.ignores('x1.md'));
			assert.ok(!g.ignores('x12.md'));
			assert.ok(g.ignores('cb'));
			assert.ok(!g.ignores('ab'));
			assert.ok(!g.ignores('# comment'));
		});

		test('ignoreCase', () => {
			assert.ok(new Gitignore(true).add(['*.LOG']).ignores('a.log'));
			assert.ok(!new Gitignore(false).add(['*.LOG']).ignores('a.log'));
		});

		test('regex characters in patterns are literal', () => {
			const g = new Gitignore().add(['a+b(1).ts', 'c.d']);
			assert.ok(g.ignores('a+b(1).ts'));
			assert.ok(!g.ignores('aab(1).ts'));
			assert.ok(!g.ignores('cxd'));
		});
	});

	suite('TextFileRules', () => {

		test('built-in list', () => {
			const rules = new TextFileRules({ mode: 'defaultAndCustom', includedPatterns: [], ignoreCase: false });
			assert.ok(rules.isTextFile('src/a.ts'));
			assert.ok(rules.isTextFile('Dockerfile'));
			assert.ok(rules.isTextFile('deploy/Dockerfile.prod'));
			assert.ok(rules.isTextFile('requirements-dev.txt'));
			assert.ok(rules.isTextFile('README.MD'), 'names are compared in lowercase');
			assert.ok(!rules.isTextFile('image.png'));
			assert.ok(!rules.isTextFile('schema.prisma'));
		});

		test('includedPaths add and remove', () => {
			const rules = new TextFileRules({ mode: 'defaultAndCustom', includedPatterns: ['*.prisma', '!*.lock'], ignoreCase: false });
			assert.ok(rules.isTextFile('db/schema.prisma'));
			assert.ok(!rules.isTextFile('poetry.lock'), '!*.lock removes a built-in type');
			assert.ok(!rules.isTextFile('uv.lock'));
			assert.ok(rules.isTextFile('src/a.ts'));
		});

		test('customOnly uses includedPaths only', () => {
			const rules = new TextFileRules({ mode: 'customOnly', includedPatterns: ['*.prisma'], ignoreCase: false });
			assert.ok(rules.isTextFile('schema.prisma'));
			assert.ok(!rules.isTextFile('a.ts'));
		});
	});

	test('legacy settings become patterns', () => {
		assert.strictEqual(legacyToPattern('supportedFileExtensions', 'prisma'), '*.prisma');
		assert.strictEqual(legacyToPattern('supportedFileExtensions', '.prisma'), '*.prisma');
		assert.strictEqual(legacyToPattern('supportedFilenames', 'Make*file'), 'Make\\*file');
		assert.strictEqual(legacyToPattern('supportedFilenames', '#notes'), '\\#notes');
		assert.strictEqual(legacyToPattern('supportedFilenamePatterns', 'config.*.local'), 'config.*.local');
		assert.strictEqual(legacyToPattern('supportedFilenamePatterns', '!x[1]'), '\\!x\\[1]');
		const rules = new TextFileRules({ mode: 'customOnly', includedPatterns: [legacyToPattern('supportedFilenames', 'Make*file')], ignoreCase: false });
		assert.ok(rules.isTextFile('Make*file'));
		assert.ok(!rules.isTextFile('Makefile'));
	});

	test('stringList', () => {
		assert.deepStrictEqual(stringList([' a ', '', 3, 'b', null]), ['a', 'b']);
		assert.deepStrictEqual(stringList('a'), []);
	});

	test('looksBinary', () => {
		assert.ok(looksBinary('abc\0def'));
		assert.ok(!looksBinary('plain text'));
		assert.ok(!looksBinary('x'.repeat(8192) + '\0'), 'only the first 8 KB are checked');
	});

	test('excluded segments, packages only next to a .sln', () => {
		const slnFolders = new Set(['legacy']);
		const isNuget = (parts: readonly string[]) => slnFolders.has(parts.join('/'));
		assert.ok(hasExcludedSegment(['node_modules', 'x', 'a.js'], isNuget));
		assert.ok(hasExcludedSegment(['src', 'bin', 'a.dll'], isNuget));
		assert.ok(!hasExcludedSegment(['src', 'binary.ts'], isNuget));
		assert.ok(!hasExcludedSegment(['packages', 'web', 'a.ts'], isNuget), 'npm workspaces folder');
		assert.ok(hasExcludedSegment(['legacy', 'packages', 'Foo', 'a.cs'], isNuget));
	});

	test('isGitIgnored walks nested .gitignore files and nested repos', () => {
		const rules = new Map<string, Gitignore>([
			['', new Gitignore().add(['*.log', 'tmp/'])],
			['app', new Gitignore().add(['!keep.log'])],
			['vendor/lib', new Gitignore().add(['generated.ts'])],
		]);
		const repoRoots = new Set(['', 'vendor/lib']);
		const lookup = {
			rulesOf: (parts: readonly string[]) => rules.get(parts.join('/')),
			isRepoRoot: (parts: readonly string[]) => repoRoots.has(parts.join('/')),
		};
		const ignored = (p: string) => isGitIgnored(p.split('/'), lookup);
		assert.ok(ignored('a.log'));
		assert.ok(ignored('app/x.log'));
		assert.ok(!ignored('app/keep.log'), 'deeper .gitignore re-includes');
		assert.ok(ignored('tmp/a.ts'));
		assert.ok(!ignored('src/a.ts'));
		assert.ok(ignored('vendor/lib/generated.ts'));
		assert.ok(!ignored('vendor/lib/x.log'), 'a nested repo starts over with its own rules');
	});
});
