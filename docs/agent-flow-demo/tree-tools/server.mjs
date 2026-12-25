#!/usr/bin/env node
// MCP server (stdio, không cần cài thư viện).
// Gắn vào agent đang code:  node server.mjs --vai phien --repo <repo> --du-lieu <thư mục lưu> [--mau <html> --ra <html>]
// Dựng cây từ lịch sử cũ:   node server.mjs --vai nhat-ky|cay --nguon <thư mục log> --repo <repo> --du-lieu <thư mục lưu>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KhoCay, Loi, TRANG_THAI, HUONG } from './cay.mjs';

const a = Object.fromEntries(process.argv.slice(2).join('\0').split('--').filter(Boolean).map(s => s.split('\0').filter(Boolean)));
const day = path.dirname(fileURLToPath(import.meta.url)), PHIEN = process.env.CLAUDE_CODE_SESSION_ID || '';
/** Thư mục log chứa phiên đang gọi tool. Tìm mỗi lần, vì lúc server mở thì phiên mới có thể chưa ghi file. */
function timNguon() {
	const goc = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
	try { return fs.readdirSync(goc).map(d => path.join(goc, d)).find(d => PHIEN && fs.existsSync(path.join(d, PHIEN + '.jsonl'))); } catch { return undefined; }
}
function veLai() { if (a.mau && a.ra && kho.nguon) { spawn(process.execPath, [path.join(day, 've.mjs'), '--nguon', kho.nguon, '--repo', a.repo, '--du-lieu', a['du-lieu'], '--mau', a.mau, '--ra', a.ra], { stdio: 'ignore', detached: true }).unref(); } }
const kho = new KhoCay({ nguon: a.nguon, repo: a.repo, duLieu: a['du-lieu'], nhanh: a.nhanh, tenGoc: a.ten });
const S = (mo_ta, k = {}) => ({ type: 'string', description: mo_ta, ...k }), I = mo_ta => ({ type: 'integer', description: mo_ta }), L = (items, mo_ta) => ({ type: 'array', items, description: mo_ta });
const O = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const NK = 'nhat-ky', CAY = 'cay', PH = 'phien';
const HUONG_DAN = `Cây tiến độ của dự án: chủ dự án nhìn cây để biết việc tới đâu thay vì đọc chat. Bạn tự giữ nó đúng, không cần ai nhắc.

KHI NÀO cập nhật (cuối lượt, ngay trước câu trả lời, tối đa một lần mỗi lượt), nếu trong lượt có:
- một việc xong, dừng dở, hoặc phải chờ người dùng quyết;
- PR/commit đã merge;
- người dùng chọn, chê hay đổi một hướng làm, hoặc xác nhận kết quả;
- một mục tiêu mới.
KHÔNG cập nhật khi chỉ hỏi đáp, đọc mã, hay đang giữa chừng. Subagent không gọi.

CÁCH: xem_cay → cap_nhat_cay. Ưu tiên nút có sẵn; nút là MỤC TIÊU, không phải hành động.

TRUNG THỰC: bạn đang chấm việc của chính mình. Bạn làm xong và đã test thì vẫn là cho_kiem. da_merge khi mã đã vào nhánh chính. xac_nhan chỉ khi người dùng nói KẾT QUẢ đã đạt; "ok làm đi" là cho phép làm. Hướng: bo cần câu người dùng nói; bạn tự bỏ thì là agent_bo. Trích nguyên văn, tool sẽ dò lại.

Làm lặng lẽ: đừng hỏi phép, đừng kể lại trong câu trả lời. Tool từ chối hai lần thì bỏ qua và làm tiếp việc chính.`;
const TOOL = [
	{ vai: [NK], name: 'phien_moi', ghi: 0, description: 'Liệt kê phiên có tin chưa ghi nhật ký. yen_phut: chỉ lấy phiên đã yên ít nhất ngần ấy phút.', inputSchema: O({ yen_phut: I('mặc định 0') }), chay: x => kho.phienMoi(x) },
	{ vai: [NK], name: 'doc_phien', ghi: 0, description: 'Đọc khúc lời thoại chưa ghi nhật ký của một phiên, mỗi tin có số thứ tự. Người nói: NGƯỜI (người dùng thật), AGENT, AGENT CHA (đề bài do agent khác viết, không phải ý người dùng), LỆNH, HỆ THỐNG.', inputSchema: O({ phien: S('8 ký tự đầu của id phiên'), tu: I('đọc lại từ tin số mấy; bỏ trống = đọc tiếp'), toi_da: I('số chữ tối đa, mặc định 40000') }, ['phien']), chay: x => kho.docPhien(x) },
	{ vai: [NK], name: 'kiem_bang_chung', ghi: 0, description: 'Kiểm PR (#83) hoặc mã commit có thật và đã merge vào nhánh chính chưa.', inputSchema: O({ ma: L(S('vd "#83" hoặc "a976e72"')) }, ['ma']), chay: x => kho.kiemBangChung(x) },
	{
		vai: [NK], name: 'ghi_nhat_ky', ghi: 1, description: 'Ghi nhật ký cho khúc vừa đọc và đánh dấu đã đọc tới tin "den". Mỗi dòng là một mục tiêu theo đuổi liên tục. Một dòng sai thì cả loạt không được ghi.',
		inputSchema: O({
			phien: S('id phiên'), den: I('số tin cuối của khúc, doc_phien cho biết'), ly_do_trong: S('chỉ khi dong rỗng: vì sao không có gì đáng ghi'),
			dong: L(O({
				tin: I('số tin nơi việc này kết thúc hoặc dừng'), muc_tieu: S('người dùng muốn đạt gì, 1 câu'), da_lam: S('kết quả thật, 1–2 câu'),
				trang_thai: S('xong cần bằng chứng; chỉ agent nói xong thì là agent_bao_xong', { enum: ['xong', 'agent_bao_xong', 'dang_do', 'cho_nguoi', 'bo'] }),
				bang_chung: L(O({ loai: S('', { enum: ['nguoi', 'git'] }), trich: S('loai=nguoi: chép nguyên văn câu người dùng XÁC NHẬN KẾT QUẢ hoặc QUYẾT ĐỊNH, không phải câu giao việc'), ma: S('loai=git: số PR hoặc mã commit') }, ['loai'])),
				con_lai: S('việc còn dở hoặc hoãn được nói rõ; rỗng nếu không có'), doi_y: S('người dùng đổi hướng/quyết định gì, vì sao; rỗng nếu không có'), ben_le: { type: 'boolean', description: 'true nếu không thuộc dự án' },
				huong: L(O({ ten: S('tên cách làm, ngắn'), ket_qua: S('bo = NGƯỜI DÙNG bỏ; agent_bo = agent khuyên bỏ hoặc tự bỏ, người dùng chưa nói gì', { enum: Object.keys(HUONG).filter(k => k !== 'thay') }), ly_do: S('vì sao chốt/bỏ, theo lời thoại'), trich: S('nguyên văn câu người dùng chọn/chê hướng này; bắt buộc với bo') }, ['ten', 'ket_qua']), 'các CÁCH LÀM khác nhau cho cùng mục tiêu đã được cân nhắc, thử, chọn hay bỏ'),
			}, ['tin', 'muc_tieu', 'da_lam', 'trang_thai', 'bang_chung', 'con_lai'])),
		}, ['phien', 'den', 'dong']), chay: x => kho.ghiNhatKy(x),
	},
	{ vai: [CAY], name: 'doc_cay', ghi: 0, description: 'Xem cây hiện tại, gồm trạng thái, ghi chú, hướng xử lý và số dòng nhật ký của từng nút.', inputSchema: O({ nut: S('chỉ xem từ nút này xuống; bỏ trống = cả cây') }), chay: x => kho.docCay(x) },
	{ vai: [CAY], name: 'doc_nhat_ky', ghi: 0, description: 'Đọc nhật ký. Không tham số: các dòng CHƯA gắn vào cây, cũ trước. dong: đọc đúng các dòng đó. nut: các dòng của một nút.', inputSchema: O({ dong: L(I('')), nut: S('id nút'), toi_da: I('mặc định 25') }), chay: x => kho.docNhatKy(x) },
	{
		vai: [CAY], name: 'sua_cay', ghi: 1, description: 'Sửa cây bằng một loạt thao tác, chạy theo thứ tự. Một thao tác sai thì cả loạt không được áp. Không có thao tác xoá, gộp, dời hay đổi tên.\nthem: id, cha, ten, trang_thai, dong. gan: id, dong. trang_thai: id, trang_thai, dong (bắt buộc với da_merge/xac_nhan). ghi_chu: id, ghi_chu. huong: id, huong, ten, ket_qua, ly_do, dong; trich, thay_bang; chot, bo, agent_bo, thay luôn cần ly_do; bo luôn cần trich; mỗi nút chỉ có MỘT hướng chot, nên hai câu hỏi khác nhau phải nằm ở hai nút.',
		inputSchema: O({
			thao_tac: L(O({
				lam: S('', { enum: ['them', 'gan', 'trang_thai', 'ghi_chu', 'huong'] }), id: S('id nút, vd "go-telemetry"; gốc là "goc", chưa chắc là "chua-xep"'), cha: S('id nút cha'), ten: S('tối đa 8 từ. Nút: là mục tiêu. Hướng: là cách làm'),
				trang_thai: S(Object.entries(TRANG_THAI).map(([k, v]) => `${k}=${v}`).join('; '), { enum: Object.keys(TRANG_THAI) }), dong: L(I(''), 'số dòng nhật ký làm căn cứ'), ghi_chu: S('một câu: đang ở đâu, còn gì. Tối đa 220 chữ'),
				ly_do: S('bắt buộc khi da_bo, hoặc hướng chot/bo'), viec_con_lai: S('khi đánh dấu xong mà dòng căn cứ có con_lai: id nút giữ việc đó, hoặc "bo qua: lý do"'),
				huong: S('mã hướng, vd "ban-native"'), ket_qua: S(Object.entries(HUONG).map(([k, v]) => `${k}=${v}`).join('; '), { enum: Object.keys(HUONG) }),
				trich: S('câu người dùng quyết định hướng này, chép từ trich trong dòng nhật ký'), thay_bang: S('với thay: "id-nut" hoặc "id-nut/ma-huong" đã thay nó'),
			}, ['lam', 'id'])),
		}, ['thao_tac']), chay: x => kho.suaCay(x),
	},
	{ vai: [PH], name: 'xem_cay', ghi: 0, description: 'Xem cây tiến độ dự án. Bỏ trống: cả cây, bản gọn. nut: chi tiết một nhánh, gồm ghi chú và các hướng xử lý.', inputSchema: O({ nut: S('mã nút') }), chay: x => kho.xemCay(x) },
	{
		vai: [PH], name: 'cap_nhat_cay', ghi: 1, description: 'Ghi điều vừa xảy ra trong phiên này vào cây tiến độ. viec: tóm tắt có bằng chứng. thao_tac: sửa cây dựa trên viec đó. Sai một chỗ thì không ghi gì. Không có lệnh xoá, dời hay đổi tên.\nthem: id, cha, ten, trang_thai. gan: id. trang_thai: id, trang_thai. ghi_chu: id, ghi_chu. huong: id, huong, ten, ket_qua, ly_do, trich (bắt buộc với bo), thay_bang (với thay). Mỗi nút chỉ một hướng chot.',
		inputSchema: O({
			viec: O({
				muc_tieu: S('người dùng muốn đạt gì, 1 câu'), da_lam: S('kết quả thật, 1–2 câu'), trang_thai: S('xong cần câu người dùng xác nhận hoặc mã đã merge; bạn tự thấy xong là agent_bao_xong', { enum: ['xong', 'agent_bao_xong', 'dang_do', 'cho_nguoi', 'bo'] }),
				bang_chung: L(O({ loai: S('', { enum: ['nguoi', 'git'] }), trich: S('loai=nguoi: nguyên văn câu người dùng'), ma: S('loai=git: số PR hoặc mã commit') }, ['loai'])), con_lai: S('việc còn dở; rỗng nếu không có'), doi_y: S('người dùng đổi ý gì, vì sao'),
			}, ['muc_tieu', 'da_lam', 'trang_thai', 'con_lai']),
			thao_tac: L(O({
				lam: S('', { enum: ['them', 'gan', 'trang_thai', 'ghi_chu', 'huong'] }), id: S('mã nút, vd "go-telemetry"'), cha: S('mã nút cha; "goc" là gốc'), ten: S('tối đa 8 từ'), trang_thai: S(Object.entries(TRANG_THAI).map(([k, v]) => `${k}=${v}`).join('; '), { enum: Object.keys(TRANG_THAI) }), ghi_chu: S('một câu: đang ở đâu, còn gì. Tối đa 220 chữ'),
				ly_do: S('bắt buộc khi da_bo, hoặc hướng chot/bo/agent_bo/thay'), viec_con_lai: S('khi đánh dấu xong mà con_lai có việc: mã nút giữ việc đó, hoặc "bo qua: lý do"'), huong: S('mã hướng'), ket_qua: S(Object.entries(HUONG).map(([k, v]) => `${k}=${v}`).join('; '), { enum: Object.keys(HUONG) }), trich: S('nguyên văn câu người dùng quyết định hướng này'), thay_bang: S('"ma-nut" hoặc "ma-nut/ma-huong"'),
			}, ['lam', 'id'])),
		}, ['viec', 'thao_tac']),
		chay: async x => { if (!x.thao_tac.length) { throw new Loi('cần ít nhất một thao tác, vd gan viec vào một nút'); } kho.nguon = timNguon() || a.nguon; const r = await kho.capNhat(x, kho.nguon ? PHIEN : ''); veLai(); return r; },
	},
].filter(t => !a.vai || t.vai.includes(a.vai));

// Kiểm kiểu dữ liệu theo inputSchema, vì không phải client nào cũng kiểm trước khi gửi.
function kiem(s, v, o = 'tham số') {
	const loai = Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : v === null ? 'null' : typeof v;
	if (loai !== s.type) { throw new Loi(`${o}: cần ${s.type}, nhận ${loai}`); }
	if (s.enum && !s.enum.includes(v)) { throw new Loi(`${o}: "${v}" phải là một trong ${s.enum.join(', ')}`); }
	if (s.type === 'array') { v.forEach((x, i) => kiem(s.items, x, `${o}[${i}]`)); }
	if (s.type === 'object') { for (const r of s.required) { if (!(r in v)) { throw new Loi(`${o}: thiếu ${r}`); } } for (const k in v) { if (!Object.hasOwn(s.properties, k)) { throw new Loi(`${o}: không có trường "${k}"`); } kiem(s.properties[k], v[k], `${o}.${k}`); } }
}
async function xuLy({ method, params }) {
	if (method === 'initialize') { return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'cay-du-an', version: '0.2.0' }, ...(a.vai === PH ? { instructions: HUONG_DAN } : {}) }; }
	if (method === 'ping') { return {}; }
	if (method === 'tools/list') { return { tools: TOOL.map(({ name, description, inputSchema, ghi }) => ({ name, description, inputSchema, annotations: { readOnlyHint: !ghi, destructiveHint: false } })) }; }
	if (method === 'tools/call') {
		const t = TOOL.find(t => t.name === params.name); let text, isError = false;
		try { if (!t) { throw new Loi(`không có tool ${params.name}`); } const x = params.arguments || {}; kiem(t.inputSchema, x); text = await t.chay(x); } catch (e) { isError = true; text = e instanceof Loi ? e.message : 'Lỗi trong tool: ' + e.message; }
		return { content: [{ type: 'text', text }], isError };
	}
	throw Object.assign(new Error('không hỗ trợ ' + method), { code: -32601 });
}
readline.createInterface({ input: process.stdin }).on('line', async l => {
	let m; try { m = JSON.parse(l); } catch { return; } if (m.id === undefined) { return; }
	let r; try { r = { result: await xuLy(m) }; } catch (e) { r = { error: { code: e.code || -32603, message: e.message } }; }
	process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...r }) + '\n');
});
