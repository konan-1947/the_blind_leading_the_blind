// Chuyển cây của bản thử (nhat-ky.jsonl, thao-tac.jsonl) sang định dạng của app (journal.jsonl, ops.jsonl;
// xem src/vs/platform/aiCli/node/workMap/workMapStore.ts). Chỉ đọc dữ liệu cũ, chỉ ghi vào thư mục được chỉ định.
//
//   node chuyen-sang-app.mjs <thư mục ra> [--du-lieu du-lieu] [--nguon <thư mục log Claude của dự án>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const DAY = path.dirname(fileURLToPath(import.meta.url)), REPO = path.resolve(DAY, '../../..');
const { values: v, positionals: [ra] } = parseArgs({
	allowPositionals: true,
	options: {
		'du-lieu': { type: 'string', default: path.join(DAY, 'du-lieu') },
		nguon: { type: 'string', default: path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects', REPO.replace(/[^a-zA-Z0-9]/g, '-')) },
	},
});
const dung = m => { console.error(m); process.exit(1); };
if (!ra) { dung('Cách dùng: node chuyen-sang-app.mjs <thư mục ra> [--du-lieu <thư mục>] [--nguon <thư mục log Claude>]'); }
const RA = ['journal.jsonl', 'ops.jsonl'].map(f => path.join(ra, f));
for (const f of RA) { if (fs.existsSync(f)) { dung(`Đã có ${f}: không ghi đè. Chưa ghi gì.`); } }

const KET_QUA = { xong: 'done', agent_bao_xong: 'agent_says_done', dang_do: 'unfinished', cho_nguoi: 'waiting_user', bo: 'dropped' };
const TRANG_THAI = { chua_lam: 'todo', dang_lam: 'doing', can_ban: 'needs_user', cho_kiem: 'unchecked', da_merge: 'merged', xac_nhan: 'confirmed', da_bo: 'dropped', chua_ro: 'unknown' };
const HUONG = { chua: 'idea', thu: 'trying', chot: 'chosen', bo: 'rejected', agent_bo: 'agent_dropped', thay: 'replaced' };
const LAM = { them: 'add', gan: 'attach', trang_thai: 'status', ghi_chu: 'note', huong: 'approach' };
/** Giá trị lạ thì dừng, không đoán. */
const doi = (bang, k) => bang[k] ?? dung(`Giá trị lạ "${k}", không có trong: ${Object.keys(bang).join(', ')}. Chưa ghi gì.`);
const nut = id => id === 'goc' ? 'root' : id === 'chua-xep' ? 'unsorted' : id;
const doc = f => fs.readFileSync(path.join(v['du-lieu'], f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));

// Mã phiên đầy đủ lấy từ tên file log (không mở file nào)
const tenLog = fs.readdirSync(v.nguon).filter(f => f.endsWith('.jsonl')).map(f => f.slice(0, -'.jsonl'.length)), khongThay = new Set();
const phienDayDu = ngan => {
	const g = tenLog.filter(f => f.startsWith(ngan));
	if (g.length > 1) { dung(`Mã phiên "${ngan}" khớp ${g.length} file log. Chưa ghi gì.`); }
	if (!g.length) { khongThay.add(ngan); }
	return g[0] ?? ngan;
};

const nhatKy = doc('nhat-ky.jsonl').flatMap(m => m.dong.map(d => ({ ...d, phien: phienDayDu(m.phien) }))).map((d, i) => ({
	line: i + 1,
	at: new Date(d.luc + 'Z').toISOString(), // bản thử lưu giờ UTC, cắt tới phút
	sessionId: d.phien,
	goal: d.muc_tieu,
	result: d.da_lam,
	outcome: doi(KET_QUA, d.trang_thai),
	evidence: (d.bang_chung || []).map(b => b.loai === 'nguoi' ? { kind: 'user', quote: b.trich } : { kind: 'git', ref: b.ma, merged: b.merge, description: b.mo_ta }),
	remaining: d.con_lai || '',
	...(d.doi_y ? { changedMind: d.doi_y } : {}),
}));

/** Một thao tác cũ, chưa kèm dòng nhật ký */
const thaoTac = o => Object.fromEntries(Object.entries({
	op: doi(LAM, o.lam), id: nut(o.id),
	parent: o.lam === 'them' ? nut(o.cha) : undefined,
	title: o.ten,
	status: o.trang_thai && doi(TRANG_THAI, o.trang_thai),
	note: o.lam === 'them' || o.lam === 'ghi_chu' ? o.ghi_chu : undefined,
	reason: o.ly_do,
	remainingGoal: o.viec_con_lai && (/^bo qua:/.test(o.viec_con_lai) ? o.viec_con_lai.replace(/^bo qua:/, 'skip:') : nut(o.viec_con_lai)),
	approach: o.huong,
	approachStatus: o.ket_qua && doi(HUONG, o.ket_qua),
	quote: o.trich,
	replacedBy: o.thay_bang && o.thay_bang.split('/').map((x, i) => i ? x : nut(x)).join('/'),
	automatic: o.tu_dong,
}).filter(([, x]) => x !== undefined && x !== ''));

// App gắn mỗi bản ghi thao tác với đúng một dòng nhật ký; bản thử cho một thao tác nhiều dòng hoặc không dòng nào.
const banGhi = [], dongCua = new Map();
const ghi = (luc, line, op) => {
	const cuoi = banGhi.at(-1);
	if (cuoi?.line === line && cuoi.at === luc) { cuoi.ops.push(op); } else { banGhi.push({ at: luc, sessionId: nhatKy[line - 1].sessionId, line, ops: [op] }); }
};
for (const { luc, ops } of doc('thao-tac.jsonl')) {
	for (const o of ops) {
		const op = thaoTac(o), cu = dongCua.get(op.id) || [], dong = o.dong || [];
		if (dong.length) {
			// Dòng thứ hai trở đi: hướng thì lặp lại (để hướng cũng giữ đủ dòng), còn lại chỉ gắn dòng
			dong.forEach((d, i) => ghi(luc, d, !i || op.op === 'approach' ? op : { op: 'attach', id: op.id }));
		} else {
			// Không dựa trên dòng nào: đi cùng dòng mới nhất nút đã có, để không thêm dòng cho nút
			ghi(luc, cu.at(-1) ?? banGhi.at(-1)?.line ?? 1, cu.length ? op : { ...op, automatic: true });
		}
		dongCua.set(op.id, [...cu, ...dong]);
	}
}
// App bỏ qua dòng nhật ký không có thao tác nào: để vào "chưa xếp" cho khỏi mất
const daGan = new Set(banGhi.map(b => b.line)), chuaGan = nhatKy.filter(d => !daGan.has(d.line));
for (const d of chuaGan) { ghi(d.at, d.line, { op: 'attach', id: 'unsorted' }); }

fs.mkdirSync(ra, { recursive: true, mode: 0o700 });
[nhatKy, banGhi].forEach((ds, i) => fs.writeFileSync(RA[i], ds.map(d => JSON.stringify(d) + '\n').join(''), { flag: 'wx' }));
console.log(`Đã ghi ${nhatKy.length} dòng nhật ký, ${banGhi.length} bản ghi thao tác vào ${ra}`);
if (chuaGan.length) { console.log(`Dòng chưa gắn vào nút nào, đưa vào "chưa xếp": ${chuaGan.map(d => d.line).join(', ')}`); }
if (khongThay.size) { console.log(`Không thấy file log, giữ mã ngắn: ${[...khongThay].join(', ')}`); }
