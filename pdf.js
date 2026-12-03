/* k.physio — صناعة ملف PDF على الجهاز (بدون مكتبات): كل صفحة بترسم على canvas علشان العربي يطلع مظبوط */
(function () {
'use strict';
const W = 1240, H = 1754, M = 80, CW = W - M * 2;
const FONT = 'Almarai, Tahoma, Arial, sans-serif';

const loadImage = src => new Promise((ok, fail) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = () => fail(new Error('image'));
  img.src = src;
});

function wrap(ctx, text, width) {
  const out = [];
  for (const para of String(text == null ? '' : text).split('\n')) {
    let line = '';
    for (let word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word;
      if (ctx.measureText(next).width <= width) { line = next; continue; }
      if (line) out.push(line);
      while (word.length > 1 && ctx.measureText(word).width > width) {
        let n = word.length - 1;
        while (n > 1 && ctx.measureText(word.slice(0, n)).width > width) n--;
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}

async function renderPages(blocks) {
  if (document.fonts) {
    try { await Promise.all(['400', '700', '800'].map(w => document.fonts.load(`${w} 24px Almarai`, 'ابجد 123'))); } catch (e) { /* خط الجهاز */ }
  }
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const pages = [];
  let y = 0;
  const font = (size, weight) => { ctx.font = `${weight || 400} ${size}px ${FONT}`; };
  const start = () => {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    y = M;
  };
  const finish = () => {
    font(18); ctx.fillStyle = '#5d7a80';
    ctx.textAlign = 'center'; ctx.fillText(`k.physio — صفحة ${pages.length + 1}`, W / 2, H - 40); ctx.textAlign = 'right';
    const bin = atob(canvas.toDataURL('image/jpeg', 0.9).split(',')[1]);
    pages.push(Uint8Array.from(bin, c => c.charCodeAt(0)));
  };
  const newPage = () => { finish(); start(); };
  const need = h => { if (y + h > H - M) newPage(); };
  const text = (value, x, size, weight, color) => { font(size, weight); ctx.fillStyle = color || '#153238'; ctx.fillText(value, x, y + size * 0.8); };
  const paragraph = (value, size, weight, color, indent, mark) => {
    font(size, weight);
    wrap(ctx, value, CW - (indent || 0)).forEach((line, i) => {
      need(size * 1.7);
      if (mark && i === 0) text(mark, W - M, size, 700, '#0f7c8c');
      text(line, W - M - (indent || 0), size, weight, color);
      y += size * 1.7;
    });
  };

  function table(t) {
    const total = t.widths.reduce((a, b) => a + b, 0);
    const widths = t.widths.map(w => w / total * CW);
    const size = 20, lineH = 32;
    const layout = (cells, weight) => {
      font(size, weight);
      const lines = cells.map((c, i) => wrap(ctx, c, widths[i] - 16));
      return { lines, rows: Math.max(...lines.map(l => l.length)) };
    };
    const draw = (lines, from, count, weight, fill) => {
      const h = count * lineH + 12;
      if (fill) { ctx.fillStyle = fill; ctx.fillRect(M, y, CW, h); }
      let x = W - M;
      lines.forEach((cell, i) => {
        cell.slice(from, from + count).forEach((line, k) => {
          font(size, weight); ctx.fillStyle = '#153238';
          ctx.fillText(line, x - 8, y + 6 + k * lineH + lineH / 2);
        });
        x -= widths[i];
      });
      y += h;
      ctx.fillStyle = '#d7e7ea'; ctx.fillRect(M, y, CW, 1);
    };
    const head = layout(t.head, 700);
    const drawHead = () => draw(head.lines, 0, head.rows, 700, '#e2f3f4');
    const headH = head.rows * lineH + 12;
    need(headH + lineH + 12);
    drawHead();
    for (const row of t.rows) {
      const r = layout(row.map(String), 400);
      let from = 0;
      while (from < r.rows) {
        let fits = Math.floor((H - M - y - 12) / lineH);
        const whole = r.rows * lineH + 12 <= H - M * 2 - headH;
        if (fits < 1 || (from === 0 && whole && fits < r.rows)) { newPage(); drawHead(); fits = Math.floor((H - M - y - 12) / lineH); }
        const count = Math.min(fits, r.rows - from);
        draw(r.lines, from, count, 400);
        from += count;
      }
    }
    y += 18;
  }

  start();
  for (const b of blocks) {
    if (b.h1) { paragraph(b.h1, 38, 800, '#0f7c8c'); ctx.fillStyle = '#0f7c8c'; ctx.fillRect(M, y, CW, 4); y += 24; }
    else if (b.h2) { need(130); y += 12; paragraph(b.h2, 28, 700, '#0f7c8c'); y += 4; }
    else if (b.p !== undefined) { paragraph(b.p, b.small ? 19 : 23, b.bold ? 700 : 400, b.small ? '#5d7a80' : '#153238'); y += 6; }
    else if (b.kv) { for (const [k, v] of b.kv) paragraph(`${k}: ${v}`, 23); y += 8; }
    else if (b.bullets) { for (const item of b.bullets) { paragraph(item, 23, 400, '#153238', 36, '•'); y += 4; } }
    else if (b.table) { if (b.table.rows.length) table(b.table); else { paragraph('لا يوجد', 21, 400, '#5d7a80'); y += 6; } }
    else if (b.image) {
      let img;
      try { img = await loadImage(b.image); } catch (e) { paragraph('تعذر عرض الصورة: ' + (b.caption || ''), 21); continue; }
      const scale = Math.min(CW / img.width, (H - M * 2 - 160) / img.height);
      const w = img.width * scale, h = img.height * scale;
      need(h + 70 + (b.title ? 70 : 0));
      if (b.title) { paragraph(b.title, 28, 700, '#0f7c8c'); y += 4; need(h + 50); }
      paragraph(b.caption || '', 21, 700);
      ctx.drawImage(img, (W - w) / 2, y, w, h);
      y += h + 24;
    }
  }
  finish();
  return pages;
}

function assemble(pages) {
  const enc = new TextEncoder();
  const chunks = [], offsets = [];
  let length = 0;
  const push = x => { const bytes = typeof x === 'string' ? enc.encode(x) : x; chunks.push(bytes); length += bytes.length; };
  const obj = (n, body) => { offsets[n] = length; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
  push('%PDF-1.4\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`));
  pages.forEach((jpg, i) => {
    const n = 3 + i * 3;
    const content = 'q 595 0 0 842 0 0 cm /Im0 Do Q';
    obj(n, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`));
    obj(n + 1, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(n + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
      push(jpg);
      push('\nendstream');
    });
  });
  const xref = length, count = 3 + pages.length * 3;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) push(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

window.PDF = { build: async blocks => assemble(await renderPages(blocks)) };
})();
