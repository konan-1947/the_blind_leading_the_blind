#!/usr/bin/env node
// Đổ cây vào mockup sidebar. Dùng: node ve.mjs --nguon <log> --repo <repo> --du-lieu <thư mục> --mau <html mẫu> --ra <html kết quả>
import fs from 'node:fs';
import { KhoCay } from './cay.mjs';
import { docPhien } from './nguon.mjs';

const a = {}; for (let i = 2; i < process.argv.length; i += 2) { a[process.argv[i].slice(2)] = process.argv[i + 1]; }
const kho = new KhoCay({ nguon: a.nguon, repo: a.repo, duLieu: a['du-lieu'], tenGoc: 'tbltb' });
const cay = kho.dung(), dong = new Map(kho.moiDong().map(d => [d.so, d]));
const ngay = s => new Date(s + 'Z').toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }), nt = s => ngay(s).slice(8) + '/' + ngay(s).slice(5, 7);
const S = {}, so = new Map(), P = docPhien(a.nguon, a['du-lieu'] + '/tam').sort((x, y) => x.tin[0].luc < y.tin[0].luc ? -1 : 1);
P.forEach((p, i) => { so.set(p.id, i + 1); S[i + 1] = [p.id, p.ten || '(chưa có tên)', nt(p.tin[0].luc), nt(p.tin.at(-1).luc), Date.now() - p.sua < 10 * 60_000]; });
const TT = { chua_lam: 'todo', dang_lam: 'doing', can_ban: 'wait', cho_kiem: 'unk', da_merge: 'done', xac_nhan: 'ok', da_bo: 'drop', chua_ro: 'na' }, KQ = { chot: 'use', bo: 'drop', thu: 'try', chua: 'idea', agent_bo: 'ask', thay: 'old' };
// Phiên làm chính của một việc: dòng nhật ký gắn vào ít nút thì nói riêng về việc đó, dòng gắn khắp nơi (vd phiên chỉ để commit) thì không.
const soNut = new Map(); for (const n of Object.values(cay)) { for (const d of n.dong) { soNut.set(d, (soNut.get(d) || 0) + 1); } }
const rong = new Map(); for (const n of Object.values(cay)) { for (const i of new Set(n.dong.map(d => so.get(dong.get(d).phien)))) { rong.set(i, (rong.get(i) || 0) + 1); } }
/** Số phiên theo thứ tự phụ → chính (mẫu hiện phiên cuối danh sách); hoà thì chọn phiên đụng ít việc nhất, rồi tới phiên làm trước. */
const ses = ds => { const w = new Map(); for (const d of ds) { const i = so.get(d.phien); if (!i) { continue; } w.set(i, (w.get(i) || 0) + 1 / (soNut.get(d.so) || 1)); } return [...w.keys()].sort((x, y) => w.get(x) - w.get(y) || (rong.get(y) || 0) - (rong.get(x) || 0) || y - x); };
const L = n => n.dong.map(d => dong.get(d)).sort((x, y) => x.luc < y.luc ? -1 : 1), ngayCuoi = ds => Math.max(1, ...ds.map(d => +ngay(d.luc).slice(8)));
const N = Object.entries(cay).filter(([id, n]) => id !== 'chua-xep' || n.dong.length).map(([id, n]) => {
	const ds = L(n), pr = [...new Set(ds.flatMap(d => d.bang_chung.filter(b => b.merge && /#?\d{1,5}$/.test(b.ma) && b.ma.length < 7).map(b => +b.ma.match(/\d+/)[0])))].sort((x, y) => x - y);
	return { id: id === 'goc' ? 'root' : id, t: n.ten, s: TT[n.trang_thai], d: ngayCuoi(ds), sum: n.ghi_chu, ses: ses(ds), ...(pr.length ? { pr } : {}), ...(n.cha ? { p: n.cha === 'goc' ? 'root' : n.cha } : {}) };
});
const DIRS = {}; for (const [id, n] of Object.entries(cay)) { const h = Object.values(n.huong); if (h.length) { DIRS[id] = h.map(h => { const ds = L(h), s = ses(ds); const [nut, ma] = (h.thay_bang || '').split('/'), moi = ma ? cay[nut].huong[ma].ten : cay[nut]?.ten;
	return { n: h.ten, r: KQ[h.kq], w: (moi ? `thay bằng “${moi}”. ` : '') + (h.ly_do || ''), ...(h.cau ? { c: h.cau } : {}), a: +ngay(ds[0].luc).slice(8), b: ngayCuoi(ds), s: s.at(-1) }; }); } }
let html = fs.readFileSync(a.mau, 'utf8'); const js = x => JSON.stringify(x).replace(/</g, '\\u003c');
const thay = (tu, den) => { const i = typeof tu === 'string' ? html.includes(tu) : tu.test(html); if (!i) { throw new Error('mẫu đã đổi, không thấy: ' + tu); } html = html.replace(tu, () => den); };
thay(/^const TODAY = .*$/m, `const TODAY = ${+ngay(new Date().toISOString().slice(0, 16)).slice(8)};`); thay(/^const SES = .*$/m, `const SES = ${js(S)};`); thay(/^const N = .*$/m, `const N = ${js(N)};`); thay(/const DIRS = \{[\s\S]*?\n\};/, `const DIRS = ${js(DIRS)};`);
thay(/^\/\/ Cây do Sonnet.*$/m, '// Sinh bằng tree-tools/ve.mjs từ nhật ký và cây trong tree-tools/du-lieu. Đừng sửa tay phần dữ liệu.'); thay(/^\/\/ Lấy từ nhật ký phiên.*$/m, '// Do agent ghi qua tool sua_cay.');
// Trạng thái mẫu cũ chưa có: bạn đã xác nhận, đã bỏ, chưa rõ
thay("const ORDER = {wait:0, doing:1, unk:2, todo:3, done:4};", "const ORDER = {wait:0, doing:1, unk:2, todo:3, na:4, done:5, ok:5, drop:5}, HET=s=>s==='done'||s==='ok'||s==='drop';");
thay("const KEYS = ['wait','doing','unk','todo','done'];", "const KEYS = ['wait','doing','unk','todo','done','ok','drop','na'];");
thay("    case 'group':", "    case 'ok':    return `<circle ${extra} cx=\"${cx}\" cy=\"${cy}\" r=\"${r}\" fill=\"#5f8a51\" stroke=\"#4c7040\"/>`+t('✓','#fff',r*1.5);\n    case 'drop':  return `<circle ${extra} cx=\"${cx}\" cy=\"${cy}\" r=\"${r}\" fill=\"#f7e8e2\" stroke=\"#bb8577\"/>`+t('✕','#8f4c3c',r*1.3);\n    case 'na':    return `<circle ${extra} cx=\"${cx}\" cy=\"${cy}\" r=\"${r}\" fill=\"#f3f0ea\" stroke=\"#b9ad97\"/>`+t('–','#6b604e');\n    case 'group':");
thay("unk:'Agent báo xong, chưa có bằng chứng', todo:'Chưa bắt đầu', done:'Đã commit/merge'}", "unk:'Agent báo xong, bạn chưa kiểm', todo:'Chưa bắt đầu', done:'Đã merge', ok:'Bạn đã xác nhận', drop:'Đã bỏ', na:'Chưa phân loại'}");
// Cha chỉ xong khi mọi con xong VÀ chính nó được đánh dấu xong
thay(/^const st = .*$/m, "const st = n => { if (!n.kids.length) return n.s; const mo=n.kids.map(st).filter(s=>!HET(s)).sort((a,b)=>ORDER[a]-ORDER[b]); return mo[0]||(n.s&&!HET(n.s)&&!n.fold?n.s:'done'); };");
// Hướng: tách "bạn bỏ" với "agent bỏ", thêm "đã bị thay"
thay("const RW={use:'Chốt dùng',drop:'Đã bỏ',", "const CU=r=>r==='drop'||r==='old';\nconst RW={use:'Chốt dùng',drop:'Bạn đã bỏ',ask:'Agent bỏ, bạn chưa quyết',old:'Từng chốt, đã bị thay',");
thay("  if(r==='try') return", "  if(r==='ask') return c('fill=\"#fff\" stroke=\"#a8771c\" stroke-width=\"1.5\" stroke-dasharray=\"2 2\"')+`<text x=\"${cx}\" y=\"${cy+q*.5}\" text-anchor=\"middle\" style=\"fill:#6d4c0c;font-size:${q*1.4}px;font-weight:800;stroke:none\">?</text>`;\n  if(r==='old') return c('fill=\"#f3f0ea\" stroke=\"#a0937c\" stroke-width=\"1.5\"')+`<path d=\"M${cx-q*.55} ${cy} H${cx+q*.5} M${cx+q*.1} ${cy-q*.4} L${cx+q*.5} ${cy} L${cx+q*.1} ${cy+q*.4}\" fill=\"none\" stroke=\"#6b604e\" stroke-width=\"${q*.22}\"/>`;\n  if(r==='try') return");
html = html.replaceAll("d=>d.r==='drop'", 'd=>CU(d.r)').replaceAll("filter(d=>d.r!=='drop')", 'filter(d=>!CU(d.r))').replaceAll("d.r==='drop'||d.old?'done'", "CU(d.r)||d.old?'done'").replaceAll("${d.r==='drop'?'drop done':''}", "${CU(d.r)?'drop done':''}");
thay("const d=(DIRS[id]||[]).find(d=>d.r!=='drop');", "const D=DIRS[id]||[], d=D.find(d=>d.r==='use')||D.find(d=>d.r==='try');");
thay("${esc(RW[d.r]+': '+d.n+' — '+d.w)}", "${esc(RW[d.r]+': '+d.n+' — '+d.w+(d.c?'\\nBạn nói: “'+d.c+'”':''))}");
thay("${RW[d.r]}: ${esc(d.w)}</small>", "${RW[d.r]}: ${esc(d.w)}${d.c?` <q>${esc(d.c)}</q>`:''}</small>");
html = html.replaceAll("l.s!=='done'", '!HET(l.s)').replaceAll("l.s==='done'", 'HET(l.s)').replaceAll("st(n)!=='done'", '!HET(st(n))').replaceAll("st(d)!=='done'", '!HET(st(d))').replaceAll("st(d)==='done'", 'HET(st(d))').replaceAll("st(r.n)==='done'", 'HET(st(r.n))').replaceAll("${s==='done'?'done':''}", "${HET(s)?'done':''}");
html = html.replace("'dg', ...N.filter(n=>n.kids.length && n.id!=='root' && st(n)==='done')", "'dg', ...N.filter(n=>n.kids.length && n.id!=='root' && HET(st(n)))");
thay('.s-use{', '.s-ok{--bg:#dbe9d2;--bd:#7fa172;--ln:#a9c19c}\n.s-na{--bg:#f3f0ea;--bd:#cfc5b1;--ln:#cfc5b1}\n.s-ask{--bg:#fdf6e3;--bd:#d9c08a;--ln:#d9c08a}\n.s-old{--bg:#f3f0ea;--bd:#cfc5b1;--ln:#cfc5b1}\n.dir q{font-style:italic}\n.s-use{');
const chon = N.filter(n => DIRS[n.id] && !['done', 'ok', 'drop'].includes(n.s)).sort((x, y) => y.d - x.d)[0]?.id || 'root'; thay("sel='ban-do-tien-do'", `sel=${js(chon)}`);
fs.writeFileSync(a.ra, html); console.log(`${N.length} nút, ${Object.values(DIRS).flat().length} hướng ở ${Object.keys(DIRS).length} việc, ${P.length} phiên → ${a.ra}`);
