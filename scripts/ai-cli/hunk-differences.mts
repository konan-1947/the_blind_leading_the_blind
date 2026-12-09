/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * So cách gom hunk của extension cũ (`hunkCalculator.ts`, Myers của gói `diff`)
 * với diff của core (`linesDiffComputers.getDefault()`) trên bộ case
 * `src/vs/workbench/contrib/aiCli/test/common/hunkFixtures.ts`, rồi ghi
 * `docs/ai-cli/hunk-differences.md` để người dùng duyệt (D5, Task 3.2).
 *
 *   npm run compile (hoặc node build/next/index.ts build-fast --client-only)
 *   node scripts/ai-cli/hunk-differences.mts
 *
 * Cần `extensions/ai-cli-diff-view` còn `src/diff/hunkCalculator.ts` (xoá ở CP4).
 */

import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..', '..');
const extensionDir = path.join(root, 'extensions', 'ai-cli-diff-view');
const outFile = path.join(root, '.build', 'ai-cli', 'hunkCalculator.mjs');
// esbuild lives in build/node_modules.
const esbuild = createRequire(path.join(root, 'build', 'package.json'))('esbuild') as typeof import('esbuild');

await esbuild.build({
	entryPoints: [path.join(extensionDir, 'src', 'diff', 'hunkCalculator.ts')],
	outfile: outFile,
	bundle: true,
	format: 'esm',
	platform: 'node',
	nodePaths: [path.join(extensionDir, 'node_modules')],
	logLevel: 'error',
});

interface OldHunk { groupId: string; originalStart: number; removedLines: unknown[]; addedLines: unknown[] }
interface Range { startLineNumber: number; endLineNumberExclusive: number }
interface Change { original: Range; modified: Range }

const { calculateHunks } = await import(pathToFileURL(outFile).href) as { calculateHunks(a: string, b: string): OldHunk[] };
const { hunkFixtures } = await import(pathToFileURL(path.join(root, 'out/vs/workbench/contrib/aiCli/test/common/hunkFixtures.js')).href);
const { linesDiffComputers } = await import(pathToFileURL(path.join(root, 'out/vs/editor/common/diff/linesDiffComputers.js')).href);
const { toLf } = await import(pathToFileURL(path.join(root, 'out/vs/workbench/contrib/aiCli/common/eol.js')).href);

/** Old blocks (one per groupId) as "original start..end (−removed +added)", 1-based like the core. */
function oldBlocks(before: string, after: string): string[] {
	const groups = new Map<string, { start: number; removed: number; added: number }>();
	for (const h of calculateHunks(toLf(before), toLf(after))) {
		const g = groups.get(h.groupId) ?? { start: h.originalStart + 1, removed: 0, added: 0 };
		g.start = Math.min(g.start, h.originalStart + 1);
		g.removed += h.removedLines.length;
		g.added += h.addedLines.length;
		groups.set(h.groupId, g);
	}
	return [...groups.values()].map(g => `${g.start} −${g.removed} +${g.added}`);
}

function coreBlocks(before: string, after: string): string[] {
	const changes: Change[] = linesDiffComputers.getDefault().computeDiff(toLf(before).split('\n'), toLf(after).split('\n'), {
		ignoreTrimWhitespace: false, maxComputationTimeMs: 0, computeMoves: false,
	}).changes;
	return changes.map(c => {
		const removed = c.original.endLineNumberExclusive - c.original.startLineNumber;
		const added = c.modified.endLineNumberExclusive - c.modified.startLineNumber;
		return `${c.original.startLineNumber} −${removed} +${added}`;
	});
}

const rows: string[] = [];
let same = 0;
for (const fixture of hunkFixtures() as { name: string; before: string; after: string }[]) {
	const oldResult = oldBlocks(fixture.before, fixture.after);
	const coreResult = coreBlocks(fixture.before, fixture.after);
	const equal = JSON.stringify(oldResult) === JSON.stringify(coreResult);
	if (equal) {
		same++;
	}
	rows.push(`| ${fixture.name} | ${oldResult.join('<br>') || '—'} | ${coreResult.join('<br>') || '—'} | ${equal ? 'giống' : '**khác**'} |`);
}

const total = rows.length;
const doc = `# Cách gom hunk: extension cũ và diff của core

Sinh bởi \`node scripts/ai-cli/hunk-differences.mts\` (Task 3.2, quyết định D5 trong
[kế hoạch](../superpowers/plans/2026-12-09-ai-cli-diff-view-native-port.md)).

- **Cũ:** \`hunkCalculator.ts\` của extension (Myers, gói \`diff\`), mỗi dòng là một *khối* (\`groupId\`) trước khi webview tách nhỏ thêm.
- **Core:** \`linesDiffComputers.getDefault()\`, thuật toán diff editor của core dùng (không bật phát hiện di chuyển).
- Mỗi ô: \`dòng bắt đầu (bên cũ, từ 1) −số dòng xoá +số dòng thêm\`, một dòng cho mỗi khối.
- Dù gom khác nhau, test \`hunkParity.test.ts\` khẳng định accept/reject từng hunk của core luôn ra đúng nội dung mới/cũ.

**Kết quả:** ${same}/${total} case gom giống nhau.

| Case | Cũ | Core | |
|---|---|---|---|
${rows.join('\n')}

## Nhận xét (cần người dùng duyệt)

- **Khối trượt lên/xuống một dòng** (xoá cả hàm, thêm hàm cuối file, nhân đôi dòng): cùng số dòng, chỉ khác vị trí neo khi có dòng giống nhau ở biên (dòng trống, \`}\`). Nội dung hiển thị tương đương.
- **Đổi chỗ hai dòng:** cũ hiện xoá trước rồi thêm, core hiện thêm trước rồi xoá. Tương đương.
- **Di chuyển một hàm:** core gom phần thêm thành một khối (cũ tách làm hai). Core tốt hơn.
- **File mới / file bị xoá hết nội dung:** tính trên mảng dòng, \`''\` là một dòng rỗng nên core ra \`−1 +175\` thay vì \`+174\`. Diff editor của core (CP4) làm việc trên model nên vẫn hiện toàn bộ là dòng thêm; khi tự tính hunk từ chuỗi (accept/reject ở CP4–5) cần coi nội dung rỗng là 0 dòng, như bản cũ.
`;

const docPath = path.join(root, 'docs', 'ai-cli', 'hunk-differences.md');
fs.mkdirSync(path.dirname(docPath), { recursive: true });
fs.writeFileSync(docPath, doc);
console.log(`${same}/${total} same; wrote ${path.relative(root, docPath)}`);
