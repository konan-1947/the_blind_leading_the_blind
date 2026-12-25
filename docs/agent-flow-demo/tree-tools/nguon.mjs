// Đọc log phiên Claude Code thành lời thoại có đánh số, và kiểm bằng chứng trong git. Chỉ đọc, không ghi gì.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const kho = new Map(); // đường dẫn → { dau, tin, giao, uuid } (đọc lại khi file đổi)
const BAN = 1; // tăng khi đổi cách rút lời thoại, để bỏ bản lưu tạm cũ

/** Đọc từng dòng, không nạp cả file: log có file hơn trăm MB, mà nhiều agent chạy cùng lúc. */
function* tungDong(f) {
	const fd = fs.openSync(f, 'r'), b = Buffer.allocUnsafe(1 << 20); let du = [];
	try {
		for (let n; (n = fs.readSync(fd, b, 0, b.length, null)) > 0;) {
			let i = 0; for (let j; (j = b.subarray(0, n).indexOf(10, i)) >= 0; i = j + 1) { du.push(Buffer.from(b.subarray(i, j))); yield Buffer.concat(du).toString('utf8'); du = []; }
			if (i < n) { du.push(Buffer.from(b.subarray(i, n))); }
		}
		if (du.length) { yield Buffer.concat(du).toString('utf8'); }
	} finally { fs.closeSync(fd); }
}

export const che = s => s
	.replace(/\b(sk|pk|ghp|gho|ghs|github_pat|xox[bp]|AKIA|AIza|ovsxat|glpat)[-_]?[A-Za-z0-9_-]{16,}/g, '[đã che khoá]')
	.replace(/\bBearer\s+[A-Za-z0-9._-]{16,}/g, 'Bearer [đã che khoá]')
	.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[đã che email]');

const gonChu = s => (s = che(s.replace(/<(system-reminder|ide_[a-z_]+)>[\s\S]*?<\/\1>/g, '').trim())).length < 4000 ? s : s.slice(0, 2500) + '\n[...cắt bớt...]\n' + s.slice(-1200);

function docFile(f, tam) {
	const st = fs.statSync(f), dau = BAN + ':' + st.size + ':' + st.mtimeMs, cu = kho.get(f), luu = tam && path.join(tam, path.basename(f) + '.json');
	if (cu?.dau === dau) { return cu; }
	if (luu) { try { const r = JSON.parse(fs.readFileSync(luu, 'utf8')); if (r.dau === dau) { r.uuid = new Set(r.uuid); kho.set(f, r); return r; } } catch { /* chưa có hoặc hỏng: rút lại */ } }
	const r = { dau, id: path.basename(f, '.jsonl').slice(0, 8), sinh: st.birthtimeMs, sua: st.mtimeMs, ten: '', tin: [], giao: [], uuid: new Set() }, hoi = new Set();
	const them = (d, ai, chu) => { chu = gonChu(chu); if (chu) { r.tin.push({ n: r.tin.length + 1, luc: (d.timestamp || '').slice(0, 16), ai, chu, uuid: d.uuid }); } };
	for (const l of tungDong(f)) {
		if (!l) { continue; }
		let d; try { d = JSON.parse(l); } catch { continue; }
		if (d.type === 'ai-title') { r.ten = d.aiTitle || d.title || r.ten; }
		if ((d.type !== 'user' && d.type !== 'assistant') || d.isSidechain || d.isMeta) { continue; }
		if (d.uuid) { r.uuid.add(d.uuid); }
		let c = d.message?.content; if (typeof c === 'string') { c = [{ type: 'text', text: c }]; }
		for (const b of c || []) {
			if (b.type === 'text') {
				const s = b.text.trim();
				if (d.isCompactSummary) { them(d, 'HỆ THỐNG', '[tóm tắt nén] ' + s.slice(0, 300)); }
				else if (d.type === 'user') { const t = s.replace(/<(system-reminder|ide_[a-z_]+)>[\s\S]*?<\/\1>/g, '').trim(); them(d, t.startsWith('<') ? 'HỆ THỐNG' : 'NGƯỜI', t.startsWith('<') ? t.slice(0, 200) : t); }
				else { them(d, 'AGENT', s); }
			} else if (b.type === 'tool_use') {
				if (b.name === 'AskUserQuestion') { hoi.add(b.id); }
				if (b.name.endsWith('session_spawn')) { r.giao.push((b.input.prompt || '').trim()); }
				if (b.name === 'Bash' && /git commit|git push|gh pr (create|merge)/.test(b.input.command || '')) { them(d, 'LỆNH', b.input.command.slice(0, 300)); }
			} else if (b.type === 'tool_result' && hoi.has(b.tool_use_id)) {
				for (const [q, a] of Object.entries(d.toolUseResult?.answers || {})) { them(d, 'AGENT', '[hộp chọn] ' + q); them(d, 'NGƯỜI', String(a)); }
			}
		}
	}
	kho.set(f, r);
	if (luu) { fs.mkdirSync(tam, { recursive: true }); const t = `${luu}.${process.pid}`; fs.writeFileSync(t, JSON.stringify({ ...r, uuid: [...r.uuid] })); fs.renameSync(t, luu); }
	return r;
}

/** Mọi phiên trong thư mục. Lời mở đầu do agent cha viết được ghi là AGENT CHA; tin chép từ phiên khác bị bỏ nhưng số thứ tự giữ nguyên. */
export function docPhien(thuMuc, tam) {
	const P = fs.readdirSync(thuMuc).filter(f => f.endsWith('.jsonl')).map(f => docFile(path.join(thuMuc, f), tam)).sort((a, b) => a.sinh - b.sinh || (a.id < b.id ? -1 : 1));
	const giao = new Map(); for (const p of P) { for (const g of p.giao) { giao.set(gonChu(g), p.id); } }
	const thay = new Set();
	return P.map(p => {
		const cha = giao.get(p.tin[0]?.chu) || '';
		const tin = p.tin.filter(t => !t.uuid || !thay.has(t.uuid)).map(t => cha && t.n === p.tin[0].n ? { ...t, ai: 'AGENT CHA' } : t);
		p.uuid.forEach(u => thay.add(u));
		return { id: p.id, ten: p.ten, sua: p.sua, cha, tin };
	}).filter(p => p.tin.length);
}

/** PR #n hoặc mã commit có thật và đã nằm trong nhánh chính chưa. Xem cả bản trên máy lẫn bản origin tải về gần nhất, vì main trên máy hay bị chậm. */
export function kiemGit(repo, ma, nhanh = 'main') {
	const git = (...a) => { try { return execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return undefined; } };
	const N = [`refs/heads/${nhanh}`, `refs/remotes/origin/${nhanh}`].filter(n => git('rev-parse', '--verify', '-q', n) !== undefined);
	ma = String(ma).trim(); const khong = mo_ta => ({ co: false, merge: false, mo_ta });
	if (!N.length) { return khong(`repo không có nhánh ${nhanh}`); }
	const pr = /^(?:PR\s*)?#?(\d{1,5})$/i.exec(ma);
	if (pr) { const l = git('log', ...N, '-1', '--format=%h %cs %s', '-E', `--grep=^Merge pull request #${pr[1]} |\\(#${pr[1]}\\)$`, '--'); return l ? { co: true, merge: true, mo_ta: l } : khong(`không thấy PR #${pr[1]} đã merge vào ${nhanh} (có thể máy chưa git fetch)`); }
	if (!/^[0-9a-f]{7,40}$/i.test(ma)) { return khong(`"${ma}" không phải số PR hay mã commit`); }
	const l = git('log', '-1', '--format=%h %cs %s', ma, '--');
	return l ? { co: true, merge: N.some(n => git('merge-base', '--is-ancestor', ma, n) !== undefined), mo_ta: l } : khong(`không thấy commit ${ma} trong repo`);
}
