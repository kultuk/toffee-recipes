// Draws the recipe (title + table, like the printout) onto a canvas and shares it

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; }
    else line = next;
  }
  return [...lines, line];
}

function draw(): HTMLCanvasElement {
  // Lay out a clean copy of the table at a fixed width, then paint what the browser measured
  const holder = document.createElement('div');
  holder.className = 'export';
  holder.append(document.querySelector('.scroll')!.cloneNode(true));
  holder.querySelectorAll('.active, .added, .earlier').forEach((el) => el.classList.remove('active', 'added', 'earlier'));
  document.body.append(holder);

  const table = holder.querySelector('table')!;
  const box = table.getBoundingClientRect();
  const pad = 32, head = 90, foot = 40, ratio = 2;
  const canvas = document.createElement('canvas');
  canvas.width = (box.width + pad * 2) * ratio;
  canvas.height = (box.height + pad * 2 + head + foot) * ratio;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(ratio, ratio);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#222';
  ctx.textAlign = 'right';
  ctx.font = "700 56px 'Toffee', 'Amatic SC', serif";
  ctx.fillText(document.querySelector('h1')!.textContent!, pad + box.width, pad + 36);

  const line = (x: number, y: number, w: number, h: number, color: string) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  table.querySelectorAll<HTMLElement>('th, td').forEach((cell) => {
    const r = cell.getBoundingClientRect();
    const css = getComputedStyle(cell);
    const x = r.left - box.left + pad, y = r.top - box.top + pad + head;
    line(x, y, r.width, r.height, css.backgroundColor);
    if (parseFloat(css.borderBottomWidth)) line(x, y + r.height - 1, r.width, 1, css.borderBottomColor);
    if (parseFloat(css.borderLeftWidth)) line(x, y, 1, r.height, css.borderLeftColor);
    const text = cell.textContent!.trim();
    if (!text) return;
    ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    ctx.fillStyle = css.color;
    const right = css.textAlign === 'right';
    ctx.textAlign = right ? 'right' : 'center';
    const padding = parseFloat(css.paddingRight);
    const lines = wrap(ctx, text, r.width - padding * 2 + 1);
    const height = parseFloat(css.fontSize) * 1.5;
    lines.forEach((l, i) => ctx.fillText(l, right ? x + r.width - padding : x + r.width / 2, y + r.height / 2 + (i - (lines.length - 1) / 2) * height));
  });
  const edge = getComputedStyle(table).borderTopColor;
  line(pad, pad + head, box.width, 1, edge);
  line(pad + box.width - 1, pad + head, 1, box.height, edge);
  // The recipe's address under the table
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.font = '18px system-ui, Arial, sans-serif';
  ctx.fillStyle = '#6b2f14';
  ctx.fillText(location.origin + location.pathname, pad + box.width / 2, pad + head + box.height + foot * 0.75, box.width);
  holder.remove();
  return canvas;
}

export async function shareRecipe(): Promise<void> {
  const title = document.querySelector('h1')!.textContent!;
  await document.fonts.load("700 56px 'Toffee', 'Amatic SC'", title);
  const blob = await new Promise<Blob>((ok, fail) => draw().toBlob((b) => (b ? ok(b) : fail()), 'image/png'));
  const file = new File([blob], `${title}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title, text: `${title}\n${location.href}` }); return; }
    catch (e) { if ((e as Error).name === 'AbortError') return; } // closed by the user
  }
  // No file sharing in this browser: download the image instead
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
