#!/usr/bin/env node
// Tự cập nhật cây: phiên đã yên → ghi nhật ký → vá cây → vẽ lại.
// Dùng: node cap-nhat.mjs --nguon <log> --repo <repo> --du-lieu <thư mục> --mau <html> --ra <html> [--yen 10] [--model sonnet] [--theo-doi 60] [--thu]
//   --theo-doi N: chạy mãi, N giây kiểm một lần. --thu: chỉ nói sẽ làm gì, không gọi AI.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KhoCay } from './cay.mjs';

const o = { yen: '10', model: 'sonnet' }; for (let i = 2; i < process.argv.length; i++) { const k = process.argv[i].slice(2); o[k] = process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[++i]; }
for (const k of ['nguon', 'repo', 'du-lieu', 'mau', 'ra']) { if (!o[k]) { console.error('thiếu --' + k); process.exit(2); } o[k] = path.resolve(o[k]); }
const day = path.dirname(fileURLToPath(import.meta.url)), kho = new KhoCay({ nguon: o.nguon, repo: o.repo, duLieu: o['du-lieu'] });
const ghi = s => { const l = new Date().toLocaleTimeString('vi-VN') + ' ' + s; console.log(l); fs.appendFileSync(path.join(o['du-lieu'], 'cap-nhat.log'), new Date().toISOString() + ' ' + s + '\n'); };
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('CLAUDE') || k === 'CLAUDE_CONFIG_DIR'));

/** Một agent chỉ có tool của vai đó: không Bash, không sửa file, không để lại phiên trong log (nếu không cây sẽ đọc chính nó). */
function agent(vai, loi) {
	const mcp = { mcpServers: { cay: { command: process.execPath, args: [path.join(day, 'server.mjs'), '--vai', vai, '--nguon', o.nguon, '--repo', o.repo, '--du-lieu', o['du-lieu']] } } };
	const p = spawn('claude', ['-p', '--model', o.model, '--tools', '', '--strict-mcp-config', '--mcp-config', JSON.stringify(mcp), '--allowedTools', 'mcp__cay', '--setting-sources', '', '--no-session-persistence', '--max-budget-usd', '2', '--output-format', 'json', '--system-prompt', fs.readFileSync(path.join(day, `SKILL-${vai}.md`), 'utf8').replace(/^---[\s\S]*?\n---\n/, '')], { cwd: o['du-lieu'], env, stdio: ['pipe', 'pipe', 'pipe'] });
	let ra = '', loiRa = ''; p.stdout.on('data', d => ra += d); p.stderr.on('data', d => loiRa += d); p.stdin.end(loi);
	const gio = setTimeout(() => p.kill(), 10 * 60_000);
	return new Promise(r => { p.on('error', e => r({ loi: e.message, usd: 0, giay: 0 })); p.on('close', () => { clearTimeout(gio); try { const d = JSON.parse(ra); r({ loi: d.is_error ? String(d.result || d.subtype).slice(0, 200) : '', usd: d.total_cost_usd || 0, giay: Math.round(d.duration_ms / 1000) }); } catch { r({ loi: (loiRa || ra || 'agent bị dừng').slice(0, 200), usd: 0, giay: 0 }); } }); });
}

async function mot() {
	// Chỉ phiên có người dùng nói thêm mới đáng gọi AI; phiên con thì có lời agent là đủ.
	const ds = kho.dsPhienMoi(+o.yen).filter(x => x.p.cha ? x.t.some(t => t.ai === 'AGENT') : x.t.some(t => t.ai === 'NGƯỜI')), cho = kho.soDongChuaGan();
	if (!ds.length && !cho) { return 'trong'; }
	ghi(`${ds.length} phiên có tin mới${ds.length ? ': ' + ds.map(x => `${x.p.id} (${x.t.length} tin)`).join(', ') : ''}; ${cho} dòng nhật ký chờ gắn`);
	if (o.thu) { return 'thu'; }
	let usd = 0, hong = 0; const hang = [...ds];
	await Promise.all(Array.from({ length: 3 }, async () => { for (let x; (x = hang.shift());) { const k = await agent('nhat-ky', `Ghi nhật ký cho phiên ${x.p.id}.`); usd += k.usd; hong += k.loi ? 1 : 0; ghi(`nhật ký ${x.p.id}: ${k.loi ? 'LỖI ' + k.loi : 'xong'} · ${k.giay} giây · ${k.usd.toFixed(3)} USD`); } }));
	const n = kho.soDongChuaGan();
	if (n) { const k = await agent('cay', `Có ${n} dòng nhật ký mới. Cập nhật cây từ các dòng chưa gắn.`); usd += k.usd; hong += k.loi ? 1 : 0; ghi(`cây (+${n} dòng): ${k.loi ? 'LỖI ' + k.loi : 'xong'} · ${k.giay} giây · ${k.usd.toFixed(3)} USD`); }
	await new Promise(r => spawn(process.execPath, [path.join(day, 've.mjs'), ...['nguon', 'repo', 'du-lieu', 'mau', 'ra'].flatMap(k => ['--' + k, o[k]])], { stdio: 'inherit' }).on('close', r));
	ghi(`hết lượt · tổng ${usd.toFixed(3)} USD`); return hong ? 'loi' : 'xong';
}

// Hai bản chạy cùng lúc sẽ đọc trùng phiên, nên giữ khoá theo tiến trình.
const khoa = path.join(o['du-lieu'], '.cap-nhat'); const song = () => { try { process.kill(+fs.readFileSync(khoa, 'utf8'), 0); return true; } catch { return false; } };
if (song()) { console.error('đã có một bản cap-nhat đang chạy'); process.exit(3); }
fs.writeFileSync(khoa, String(process.pid)); process.on('exit', () => fs.rmSync(khoa, { force: true })); for (const s of ['SIGINT', 'SIGTERM']) { process.on(s, () => process.exit(0)); }
if (!o['theo-doi']) { const k = await mot(); if (k === 'trong') { console.log('Không có gì mới.'); } process.exitCode = k === 'loi' ? 1 : 0; }
else { ghi(`theo dõi, ${o['theo-doi']} giây kiểm một lần, phiên yên ${o.yen} phút`); for (let nghi = 0; ;) { const truoc = Date.now(); let ok = true; try { ok = await mot() !== 'loi'; } catch (e) { ok = false; ghi('LỖI ' + e.message); } /* lỗi (vd hết hạn mức) thì giãn dần, không gọi AI dồn dập */ nghi = ok ? 0 : Math.min((nghi || 1) * 2, 60); await new Promise(r => setTimeout(r, Math.max(1000, +o['theo-doi'] * 1000 * (nghi || 1) - (Date.now() - truoc)))); } }
