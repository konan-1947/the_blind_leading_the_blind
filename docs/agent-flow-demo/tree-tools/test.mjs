// Chạy: node --test test.mjs  — gọi server thật qua stdio, trên log giả và repo git giả.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const D = fs.mkdtempSync(path.join(os.tmpdir(), 'cay-')), log = path.join(D, 'log'), repo = path.join(D, 'repo'); fs.mkdirSync(log); fs.mkdirSync(repo);
const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).trim();
git('init', '-qb', 'main'); git('commit', '-q', '--allow-empty', '-m', 'dau'); git('checkout', '-qb', 'n'); git('commit', '-q', '--allow-empty', '-m', 'viec'); git('checkout', '-q', 'main'); git('merge', '-q', '--no-ff', 'n', '-m', 'Merge pull request #7 from a/n'); git('checkout', '-qb', 'do'); git('commit', '-q', '--allow-empty', '-m', 'do'); git('checkout', '-q', 'main');
// origin/main đi trước main trên máy: PR #12 chỉ có ở origin
git('checkout', '-q', '--detach', 'main'); git('merge', '-q', '--no-ff', 'do', '-m', 'Merge pull request #12 from a/do'); git('update-ref', 'refs/remotes/origin/main', 'HEAD'); git('checkout', '-qb', 'do2', 'main'); git('commit', '-q', '--allow-empty', '-m', 'do2'); const chuaMerge = git('rev-parse', '--short', 'HEAD'); git('checkout', '-q', 'main');
let u = 0; const tin = (type, content, them = {}) => JSON.stringify({ type, uuid: 'u' + ++u, timestamp: `2026-12-01T10:${String(u).padStart(2, '0')}:00Z`, message: { content }, ...them });
const A = 'aaaaaaaa-1', B = 'bbbbbbbb-1', C = 'cccccccc-1', KHOA = 'sk-ant-' + 'x'.repeat(30);
const chung = [tin('user', 'Làm logo cho app đi'), tin('assistant', [{ type: 'text', text: 'Xong rồi. Khoá ' + KHOA + ' của a@b.com' }])];
fs.writeFileSync(path.join(log, A + '.jsonl'), [...chung,
	tin('assistant', [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: {} }, { type: 'tool_use', id: 's1', name: 'mcp__tabs__session_spawn', input: { prompt: 'Đề bài của agent cha' } }]),
	tin('user', [{ type: 'tool_result', tool_use_id: 'q1', content: 'x' }], { toolUseResult: { answers: { 'Dùng logo nào?': 'Dùng logo gốc' } } }),
	tin('user', 'ok làm đi'), tin('user', 'Logo đẹp rồi, đúng ý tôi')].join('\n') + '\n');
await new Promise(r => setTimeout(r, 20));
fs.writeFileSync(path.join(log, B + '.jsonl'), [tin('user', 'Đề bài của agent cha'), tin('assistant', 'đã làm')].join('\n') + '\n{hỏng\n');
await new Promise(r => setTimeout(r, 20));
fs.writeFileSync(path.join(log, C + '.jsonl'), [...chung, tin('user', 'Tin riêng của phiên rẽ nhánh')].join('\n') + '\n');

function mo(vai, duLieu = path.join(D, 'dl'), phien = '') {
	const p = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url)), ...(vai ? ['--vai', vai] : []), '--nguon', log, '--repo', repo, '--du-lieu', duLieu], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, CLAUDE_CODE_SESSION_ID: phien, CLAUDE_CONFIG_DIR: D } }); let id = 0; const cho = new Map();
	readline.createInterface({ input: p.stdout }).on('line', l => { const m = JSON.parse(l); cho.get(m.id)(m); });
	const goi = (method, params = {}) => new Promise(r => { cho.set(++id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
	const t = async (name, args) => { const { result } = await goi('tools/call', { name, arguments: args }); return result; };
	return { goi, t, duoc: async (n, a) => { const r = await t(n, a); assert.equal(r.isError, false, r.content[0].text); return r.content[0].text; }, loi: async (n, a, re) => { const r = await t(n, a); assert.equal(r.isError, true, 'đáng lẽ bị từ chối'); assert.match(r.content[0].text, re); }, dong: () => p.kill() };
}
const s = mo(); test.after(() => { s.dong(); fs.rmSync(D, { recursive: true, force: true }); });
const dong = (x = {}) => ({ tin: 6, muc_tieu: 'Có logo', da_lam: 'Làm logo', trang_thai: 'agent_bao_xong', bang_chung: [], con_lai: '', ...x });
const nk = (d, x = {}) => ({ phien: 'aaaaaaaa', den: 6, dong: d, ...x });
const sua = (...thao_tac) => ({ thao_tac });

test('giao thức và chia vai', async () => {
	assert.equal((await s.goi('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'cay-du-an');
	assert.equal((await s.goi('tools/list')).result.tools.length, 9);
	const c = mo('cay'); assert.deepEqual((await c.goi('tools/list')).result.tools.map(t => t.name), ['doc_cay', 'doc_nhat_ky', 'sua_cay']); await c.loi('doc_phien', { phien: 'aaaaaaaa' }, /không có tool/); c.dong();
	assert.equal((await s.goi('la')).error.code, -32601);
});
test('đọc phiên: che khoá, hộp chọn, lời agent cha, tin trùng, dòng hỏng', async () => {
	const a = await s.duoc('doc_phien', { phien: 'aaaaaaaa' });
	assert.ok(!a.includes(KHOA) && !a.includes('a@b.com')); assert.match(a, /NGƯỜI: Dùng logo gốc/); assert.match(a, /AGENT: \[hộp chọn\] Dùng logo nào/);
	const b = await s.duoc('doc_phien', { phien: 'bbbbbbbb' }); assert.match(b, /AGENT CHA: Đề bài/); assert.match(b, /phiên con của aaaaaaaa/);
	const c = await s.duoc('doc_phien', { phien: 'cccccccc' }); assert.ok(!c.includes('Làm logo')); assert.match(c, /\[3\].*Tin riêng/);
	assert.match(await s.duoc('doc_phien', { phien: 'aaaaaaaa', toi_da: 10 }), /den=1\. Còn 5 tin/);
	await s.loi('doc_phien', { phien: 'zzz' }, /không có phiên/);
});
test('kiểm git', async () => assert.match(await s.duoc('kiem_bang_chung', { ma: ['#7', '#12', '#8', chuaMerge, '--help'] }), /#7: ĐÃ MERGE.*\n#12: ĐÃ MERGE.*\n#8: KHÔNG THẤY.*\n.*CÓ, CHƯA MERGE.*\n--help: KHÔNG THẤY/));
test('nhật ký: từ chối bằng chứng giả', async () => {
	const X = (d, re) => s.loi('ghi_nhat_ky', nk([dong(d)]), re), N = trich => [{ loai: 'nguoi', trich }];
	await X({ trang_thai: 'xong' }, /"xong" cần/); await X({ trang_thai: 'xong', bang_chung: N('tuyệt vời ông mặt trời') }, /không thấy người dùng nói/); await X({ bang_chung: N('ok') }, /trọn tin nhắn/);
	await X({ trang_thai: 'xong', bang_chung: [{ loai: 'git', ma: chuaMerge }] }, /"xong" cần/); await X({ bang_chung: [{ loai: 'git', ma: '#99' }] }, /không thấy PR/);
	await X({ huong: [{ ten: 'x', ket_qua: 'bo' }] }, /ly_do/); const HX = x => ({ huong: [{ ten: 'x', ly_do: 'y', ...x }] }); await X(HX({ ket_qua: 'bo' }), /dùng agent_bo/); await X(HX({ ket_qua: 'bo', trich: 'xấu quá bỏ đi' }), /không thấy người dùng/); await X(HX({ ket_qua: 'chot' }), /.chot. cần/); await X(HX({ ket_qua: 'thay' }), /một trong/); await X({ tin: 99 }, /phải nằm trong/); await X({ da_lam: KHOA }, /khoá/); await X({ la: 1 }, /không có trường/); await X({ trang_thai: 'xongg' }, /một trong/);
	await s.loi('ghi_nhat_ky', { phien: 'bbbbbbbb', den: 2, dong: [dong({ tin: 2, bang_chung: N('Đề bài của agent cha') })] }, /không thấy người dùng/);
	await s.loi('ghi_nhat_ky', nk([]), /ly_do_trong/); await s.loi('ghi_nhat_ky', nk([dong(), dong({ tin: 99 })]), /CHƯA GHI GÌ/);
	assert.match(await s.duoc('doc_nhat_ky', {}), /Mọi dòng/);
});
test('nhật ký: ghi được, không ghi lại lần hai', async () => {
	const den = +/den=(\d+)/.exec(await s.duoc('doc_phien', { phien: 'aaaaaaaa' }))[1];
	await s.duoc('ghi_nhat_ky', nk([dong(), dong({ trang_thai: 'xong', bang_chung: [{ loai: 'nguoi', trich: 'logo đẹp rồi' }], con_lai: 'Chưa có icon file', huong: [{ ten: 'goc', ket_qua: 'chot', ly_do: 'y', trich: 'Dùng logo gốc' }] }), dong({ trang_thai: 'xong', bang_chung: [{ loai: 'git', ma: '#7' }] })], { den }));
	await s.loi('ghi_nhat_ky', nk([dong()], { den }), /đã ghi tới/); assert.ok(!/^aaaaaaaa/m.test(await s.duoc('phien_moi', {})));
});
test('cây: luật xong, hướng, mở lại, cả loạt', async () => {
	const T = (id, x = {}) => ({ lam: 'them', id, cha: 'goc', ten: 'Tên', trang_thai: 'dang_lam', dong: [1], ...x }), X = (re, ...o) => s.loi('sua_cay', sua(...o), re);
	await X(/chưa dùng|git đã merge/, T('a', { trang_thai: 'da_merge' })); await X(/câu người dùng/, T('a', { trang_thai: 'xac_nhan' })); await X(/còn dở "Chưa có icon file"/, T('a', { trang_thai: 'xac_nhan', dong: [2] }));
	await X(/không phải nút/, T('a', { trang_thai: 'xac_nhan', dong: [2], viec_con_lai: 'ma' })); await X(/nút cha/, T('a', { cha: 'x' })); await X(/dòng nhật ký 9/, T('a', { dong: [9] })); await X(/tối đa 220/, T('a', { ghi_chu: 'x'.repeat(221) })); await X(/CHƯA SỬA/, T('a'), T('a'));
	assert.ok(!(await s.duoc('doc_cay', {})).includes('id=a)'));
	await s.duoc('sua_cay', sua(T('a'), T('a1', { cha: 'a', trang_thai: 'xac_nhan', dong: [2], viec_con_lai: 'a2' }), T('a2', { cha: 'a', trang_thai: 'chua_lam', dong: [2] }), T('a3', { cha: 'a1' }), { lam: 'gan', id: 'a1', dong: [3] }));
	assert.match(await s.duoc('doc_cay', { nut: 'a1' }), /▶ đang làm/); // có việc con dở nên tự mở lại
	await X(/3 cấp/, T('a4', { cha: 'a3' })); await X(/việc con chưa xong: a1, a2/, { lam: 'trang_thai', id: 'a', trang_thai: 'da_merge', dong: [3] }); await X(/da_bo cần/, { lam: 'trang_thai', id: 'a2', trang_thai: 'da_bo' });
	const H = (huong, ket_qua, x = {}) => ({ lam: 'huong', id: 'a2', huong, ten: huong, ket_qua, dong: [2], ly_do: 'vì', ...x }), G = { trich: 'dùng logo gốc' };
	await X(/dùng thu/, H('goc', 'chot')); await X(/bo cần ly_do/, H('moi', 'bo', { ly_do: '' })); await X(/dùng agent_bo/, H('moi', 'bo')); await X(/không có trong dòng/, H('moi', 'bo', { trich: 'bịa ra câu này' })); await X(/đang chốt/, H('goc', 'chot', G), H('moi', 'chot', G)); await X(/việc cụ thể/, H('m', 'thu', { id: 'goc' }));
	assert.ok(!(await s.duoc('sua_cay', sua(H('moi', 'agent_bo'), H('nhap', 'bo', { ...G, ly_do: 'xấu' }), H('goc', 'chot', G)))).includes('chốt trước đó'));
	// hướng mới ở nút khác thay hướng cũ: tool nhắc soát, chỉ nhận thay_bang có thật
	assert.match(await s.duoc('sua_cay', sua(H('native', 'chot', { id: 'a3', ...G }))), /chốt trước đó.*a2\/goc/); await X(/thay_bang phải/, H('goc', 'thay')); await X(/không có hướng "x"/, H('goc', 'thay', { thay_bang: 'a3/x' })); await X(/tự thay/, H('goc', 'thay', { thay_bang: 'a2/goc' })); await X(/đang chốt hoặc đang thử/, H('nhap', 'thay', { thay_bang: 'a3' }));
	await s.duoc('sua_cay', sua(H('goc', 'thay', { thay_bang: 'a3/native' })));
	assert.match(await s.duoc('sua_cay', sua({ lam: 'them', id: 'b', cha: 'goc', ten: 'B', trang_thai: 'da_merge', dong: [3] }, H('t', 'thu', { id: 'b' }))), /"b" đã xong mà hướng t còn/);
	const c = await s.duoc('doc_cay', {}); assert.match(c, /"nhap" .*✗ bạn bỏ: xấu · bạn nói/); assert.match(c, /"moi" .*bạn chưa quyết/); assert.match(c, /"goc" .*đã bị thay.*a3\/native/);
});
test('mở lại server thì cây còn nguyên; hai agent ghi cùng lúc không mất dòng', async () => {
	const a = mo('cay'), b = mo('cay'), truoc = await s.duoc('doc_cay', {}); assert.equal(await a.duoc('doc_cay', {}), truoc);
	await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).duoc('sua_cay', sua({ lam: 'them', id: 'k' + i, cha: 'goc', ten: 'K', trang_thai: 'dang_lam', dong: [1] }))));
	assert.equal((await s.duoc('doc_cay', {})).match(/id=k\d+/g).length, 20); a.dong(); b.dong();
});
test('agent đang code tự ghi: tìm đúng phiên, dò lời bạn, ghi cả hai hoặc không ghi gì', async () => {
	const P = path.join(D, 'projects', 'du-an'); fs.mkdirSync(P, { recursive: true }); fs.copyFileSync(path.join(log, A + '.jsonl'), path.join(P, A + '.jsonl'));
	const dl = path.join(D, 'dl2'), p = mo('phien', dl, A), v = (x = {}) => ({ muc_tieu: 'Có logo', da_lam: 'Làm logo', trang_thai: 'agent_bao_xong', con_lai: '', ...x }), T = { lam: 'them', id: 'logo', cha: 'goc', ten: 'Logo', trang_thai: 'cho_kiem' }, N = [{ loai: 'nguoi', trich: 'Logo đẹp rồi' }];
	assert.match((await p.goi('initialize', { protocolVersion: '1' })).result.instructions, /KHI NÀO/); assert.ok((await p.goi('initialize', { protocolVersion: '1' })).result.instructions.length < 2000);
	assert.deepEqual((await p.goi('tools/list')).result.tools.map(t => t.name), ['xem_cay', 'cap_nhat_cay']);
	await p.loi('cap_nhat_cay', { viec: v(), thao_tac: [{ ...T, trang_thai: 'xac_nhan' }] }, /câu người dùng/); await p.loi('cap_nhat_cay', { viec: v({ trang_thai: 'xong', bang_chung: [{ loai: 'nguoi', trich: 'quá tuyệt vời luôn' }] }), thao_tac: [T] }, /không thấy người dùng/); await p.loi('cap_nhat_cay', { viec: v(), thao_tac: [] }, /ít nhất một/);
	assert.ok(!fs.existsSync(path.join(dl, 'nhat-ky.jsonl')) && !fs.existsSync(path.join(dl, 'thao-tac.jsonl')));
	await p.duoc('cap_nhat_cay', { viec: v(), thao_tac: [T, { lam: 'huong', id: 'logo', huong: 've', ten: 'Vẽ mới', ket_qua: 'bo', ly_do: 'bạn chọn cái cũ', trich: 'Dùng logo gốc' }] });
	await p.duoc('cap_nhat_cay', { viec: v({ trang_thai: 'xong', bang_chung: N }), thao_tac: [{ lam: 'trang_thai', id: 'logo', trang_thai: 'xac_nhan' }] });
	assert.match(await p.duoc('xem_cay', { nut: 'logo' }), /✓✓ bạn xác nhận · dòng 1,2[\s\S]*Dùng logo gốc/); assert.ok(!(await p.duoc('xem_cay', {})).includes('dòng 1')); p.dong();
	// agent không có log Claude: nhận git, không nhận lời bạn
	const q = mo('phien', dl); await q.loi('cap_nhat_cay', { viec: v({ trang_thai: 'xong', bang_chung: N }), thao_tac: [{ lam: 'gan', id: 'logo' }] }, /không thấy người dùng/); await q.duoc('cap_nhat_cay', { viec: v({ trang_thai: 'xong', bang_chung: [{ loai: 'git', ma: '#7' }] }), thao_tac: [{ lam: 'trang_thai', id: 'logo', trang_thai: 'da_merge' }] }); q.dong();
});
