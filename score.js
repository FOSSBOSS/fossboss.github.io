'use strict';

// Browser-only SketchyScore. No Python bridge, PyVISA or USB.
const $ = id => document.getElementById(id);
const canvas = $('score'), pen = canvas.getContext('2d');
// The built-in colors. Their sounds can be edited, but scores rely on their colors.
const plainSine = {shape: 'sine', duty: .5, freq: 1, amp: 1, packet: 'steady', packets: 1};
const presets = [
  {name: 'Pure', color: '#f2f0e7', sound: {...plainSine, mod: 'none', rate: 5, depth: 0}},
  {name: 'Tremolo', color: '#68b6ff', sound: {...plainSine, mod: 'tremolo', rate: 5, depth: .7}},
  {name: 'Vibrato', color: '#9ce7a5', sound: {...plainSine, mod: 'vibrato', rate: 5, depth: 4}},
  {name: 'Bright FM', color: '#c29afa', sound: {...plainSine, mod: 'fm', rate: 110, depth: 180}}
];
const freshPreset = preset => ({name: preset.name, color: preset.color, preset, sound: {...preset.sound}});
const brushes = presets.map(freshPreset);
const MaxFRQ = 10000;
const octaves = -8;
let active = 0, strokes = [], drawing = null, pointer = null;
let tool = document.querySelector('[name=tool]:checked').value;
// press: a pointer that is down but may still turn out to be a tap rather than a drag.
let selectedStroke = null, press = null, dragMode = null, dragStart, originalPoints, endpointIndex, reach = 12;
const past = [];  // the score before each change, for Undo
let clip = null;  // the line last cut or copied
let seconds = 8, audio, source, origin = 0;
let w = 0, h = 0, ratio = 1;
let cursor = [0, .5], heldArrow = null, keyStroke = null;
const left = 52, topY = 13, right = 15, bottom = 30;
const freq = y => MaxFRQ * Math.pow(2, octaves * y);
const clamp = n => Math.max(0, Math.min(1, n));

function pick(i) {
  active = i;
  [...$('brushes').children].forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
}
function showBrushes() {
  const row = $('brushes');
  brushes.forEach((brush, i) => {
    let b = row.children[i];
    if (!b) {
      b = document.createElement('button');
      b.className = 'brush';
      b.append(document.createElement('b'), '');
      b.onclick = () => pick(i);
      row.append(b);
    }
    b.style.setProperty('--ink', brush.color);
    b.lastChild.data = brush.name;
  });
  while (row.children.length > brushes.length) row.lastChild.remove();
  pick(active);
}
showBrushes();

function phase() {
  if (!source) return 0;
  const length = source.buffer.duration;  // the loop being heard, which may trail the slider
  return ((audio.currentTime - origin) % length + length) % length / length;
}
function render() {
  if (!w || !h) return;
  const dx = w - left - right, dy = h - topY - bottom;
  pen.clearRect(0, 0, w, h);
  pen.font = '12px monospace';
  pen.fillStyle = '#b4b7be';
  function line(x, y, ex, ey, color, width = 1) {
    pen.beginPath(); pen.moveTo(x, y); pen.lineTo(ex, ey);
    pen.strokeStyle = color; pen.lineWidth = width; pen.stroke();
  }
  for (let i = 0; i <= 16; i++) {
    const y = topY + dy * i / 16, x = left + dx * i / 16;
    line(left, y, w - right, y, i % 4 ? '#2a2c32' : '#393c43');
    line(x, topY, x, h - bottom, i % 4 ? '#2a2c32' : '#393c43');
    if (i % 4 === 0) {
      pen.textAlign = 'right'; pen.fillText(Math.round(freq(i / 16)) + '', left - 8, y + 4);
      pen.textAlign = i === 16 ? 'right' : 'center'; pen.fillText(seconds * i / 16 + 's', x, h - 9);
    }
  }
  pen.lineJoin = 'round'; pen.lineCap = 'round';
  for (const s of strokes) {
    pen.strokeStyle = brushes[s.ink].color;
    pen.lineWidth = 3; pen.beginPath();
    for (const [x, y] of s.points) pen.lineTo(left + dx * x, topY + dy * y);
    if (s.points.length === 1) {
      const [x, y] = s.points[0]; pen.lineTo(left + dx * x + .1, topY + dy * y);
    }
    pen.stroke();
  }
  $('delete').disabled = !selectedStroke;
  if (selectedStroke) {
    pen.save(); pen.strokeStyle = '#d3f58b'; pen.lineWidth = 7; pen.globalAlpha = .3;
    pen.beginPath(); selectedStroke.points.forEach((p,i) => { const [x,y] = screenPoint(p); if(i) pen.lineTo(x,y); else pen.moveTo(x,y); }); pen.stroke(); pen.globalAlpha = 1;
    const r = reach > 12 ? 8 : 5;
    for (const p of [selectedStroke.points[0], selectedStroke.points.at(-1)]) { const [x,y] = screenPoint(p); pen.fillStyle = '#fff'; pen.fillRect(x-r,y-r,2*r,2*r); pen.lineWidth=2; pen.strokeRect(x-r,y-r,2*r,2*r); }
    pen.restore();
  }
  if (document.activeElement === canvas && !selectedStroke && tool !== 'edit') {
    const x = left + dx * cursor[0], y = topY + dy * cursor[1];
    pen.strokeStyle = '#d3f58b'; pen.lineWidth = 2;
    pen.beginPath(); pen.arc(x, y, 6, 0, Math.PI * 2); pen.stroke();
    pen.textAlign = x > w - 95 ? 'right' : 'left'; pen.fillStyle = '#d3f58b';
    pen.fillText(Number(freq(cursor[1]).toFixed(1)) + ' Hz', x + (x > w - 95 ? -10 : 10), Math.max(15, y - 8));
  }
  const p = phase();
  if (source) line(left + p * dx, topY, left + p * dx, h - bottom, '#dcff94', 2);
  $('clock').textContent = (p * seconds).toFixed(1) + ' / ' + seconds + ' s';
  $('hint').hidden = strokes.length > 0 || document.activeElement === canvas;
  $('undo').disabled = !past.length; $('clear').disabled = !strokes.length;
}

new ResizeObserver(() => {
  w = canvas.clientWidth; h = canvas.clientHeight; ratio = devicePixelRatio || 1;
  canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  render();
}).observe(canvas);

function point(e) {
  const r = canvas.getBoundingClientRect();
  return [clamp((e.clientX - r.left - left) / (w - left - right)),
          clamp((e.clientY - r.top - topY) / (h - topY - bottom))];
}
function screenPoint([x,y]) { return [left+x*(w-left-right), topY+y*(h-topY-bottom)]; }
function pointDistance(a,b) { const [x,y]=screenPoint(a), [u,v]=screenPoint(b); return Math.hypot(x-u,y-v); }
function segmentDistance(p,a,b) { const [x,y]=screenPoint(p), [u,v]=screenPoint(a), [r,t]=screenPoint(b); const dx=r-u,dy=t-v; const q=dx*dx+dy*dy ? clamp(((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy)) : 0; return Math.hypot(x-u-q*dx,y-v-q*dy); }
function strokeDistance(p,s) { return s.points.length===1 ? pointDistance(p,s.points[0]) : Math.min(...s.points.slice(1).map((b,i)=>segmentDistance(p,s.points[i],b))); }
function findStroke(p) {
  let best = null, near = reach;
  for (const s of strokes) { const d = strokeDistance(p, s); if (d <= near) { best = s; near = d; } }
  return best;
}
function findEndpoint(p, s) {
  // Short lines get smaller end grips, so their middle can still be grabbed.
  const xy = s.points.map(screenPoint), xs = xy.map(q => q[0]), ys = xy.map(q => q[1]);
  const size = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const grip = Math.min(reach, Math.max(6, size / 3));
  const last = s.points.length - 1, a = pointDistance(p, s.points[0]), b = pointDistance(p, s.points[last]);
  return Math.min(a, b) > grip ? -1 : a <= b ? 0 : last;
}
$('tool').onchange = e => {
  if (pointer !== null) finish({pointerId: pointer});
  finishArrow(); tool = e.target.value;
  if (tool !== 'edit') selectedStroke = null;
  canvas.style.cursor = tool === 'edit' ? 'default' : 'crosshair'; render();
};
// Edit grabs whatever line is pressed and never draws. Freehand and Line can
// edit too: tap a line to select it; drag the selected
// line to move it or an end to reshape it; any other drag draws a new line.
canvas.onpointerdown = e => {
  if (pointer !== null || e.button !== 0) return;
  finishArrow(); canvas.focus(); cursor = point(e);
  pointer = e.pointerId; canvas.setPointerCapture(pointer);
  reach = e.pointerType === 'mouse' ? 12 : 22;
  press = {at: cursor, hit: findStroke(cursor), slop: e.pointerType === 'mouse' ? 3 : 8};
  if (selectedStroke) {
    endpointIndex = findEndpoint(cursor, selectedStroke);
    press.mode = endpointIndex >= 0 ? 'endpoint' : strokeDistance(cursor, selectedStroke) <= reach ? 'move' : null;
  }
  if (tool === 'edit' && !press.mode) {
    selectedStroke = press.hit;
    if (press.hit) { press.mode = 'move'; press.fresh = true; }
  }
  render();
};
function beginDrag() {
  if (press.mode) {
    remember(); dragMode = press.mode; dragStart = press.at;
    originalPoints = selectedStroke.points.map(p => [...p]);
  } else if (tool !== 'edit') {
    selectedStroke = null; remember();
    drawing = {ink: active, points: tool === 'line' ? [press.at, press.at] : [press.at]};
    strokes.push(drawing);
  }
  press = null;
}
canvas.onpointermove = e => {
  if (e.pointerId !== pointer) return;
  cursor = point(e);
  if (press) { if (pointDistance(press.at, cursor) < press.slop) return; beginDrag(); }
  let dx = cursor[0] - (dragStart?.[0] ?? 0), dy = cursor[1] - (dragStart?.[1] ?? 0);
  if (dragMode === 'endpoint') {
    selectedStroke.points = originalPoints.map(([x, y], i) => i === endpointIndex ? [clamp(x + dx), clamp(y + dy)] : [x, y]);
  } else if (dragMode === 'move') {
    for (const [x, y] of originalPoints) { dx = Math.max(-x, Math.min(1 - x, dx)); dy = Math.max(-y, Math.min(1 - y, dy)); }
    selectedStroke.points = originalPoints.map(([x, y]) => [x + dx, y + dy]);
  } else if (drawing) { if (tool === 'line') drawing.points[1] = cursor; else drawing.points.push(cursor); }
  render();
};
function tap() {
  if (press.fresh) return;                            // Edit just selected it: keep it
  if (press.mode) selectedStroke = null;             // tap the selected line again: let go
  else if (press.hit) selectedStroke = press.hit;    // tap a line: select it
  else if (selectedStroke) selectedStroke = null;    // tap empty space: let go
  else if (tool !== 'edit') { remember(); strokes.push({ink: active, points: [press.at]}); }  // nothing selected: a dot
}
function finish(e) {
  if (pointer !== e.pointerId) return;
  if (press && e.type === 'pointerup') tap();
  const changed = drawing || dragMode || press;
  press = null; drawing = null; pointer = null; dragMode = null; originalPoints = null;
  if (changed) updateSound();
  render();
}
$('delete').onclick=()=>{if(!selectedStroke)return; remember(); strokes=strokes.filter(s=>s!==selectedStroke); selectedStroke=null; updateSound();render();};
canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = finish;
function finishArrow() {
  if (keyStroke) updateSound();
  heldArrow = null; keyStroke = null;
}
canvas.onfocus = render;
canvas.onblur = () => { finishArrow(); render(); };
window.addEventListener('blur', finishArrow);
canvas.onkeydown = e => {
  if (pointer === null && selectedStroke) {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); $('delete').click(); return; }
    if (e.key === 'Escape') { selectedStroke = null; render(); return; }
  }
  if (pointer !== null || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  if (tool === 'edit') return;
  e.preventDefault(); selectedStroke = null;
  const [x, y] = cursor;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    finishArrow(); cursor = [x, clamp(y + (e.key === 'ArrowUp' ? -1 : 1) / (12 * Math.abs(octaves)))];
  } else {
    if (heldArrow !== e.key) finishArrow();
    const nextX = clamp(x + (e.key === 'ArrowRight' ? 1 : -1) / 64);
    if (nextX === x) return;
    if (!keyStroke) {
      heldArrow = e.key; remember();
      keyStroke = {ink: active, points: [cursor]}; strokes.push(keyStroke);
    }
    cursor = [nextX, y]; keyStroke.points[1] = cursor;
  }
  render();
};
canvas.onkeyup = e => { if (e.key === heldArrow) finishArrow(); };

// The sound is made in the visitor's browser. mix is every line added together, and
// mixed holds the lines in it with their sounds. A change to the score then only has to
// take out the old line and add the new one, however long the song is.
const rate = 24000;
let mix = new Float64Array(0), mixed = new Map(), todo = null, stale = false, mixTimer = null;
function planMix() {
  const sounds = brushes.map(b => JSON.stringify(b.sound)), length = rate * seconds;
  // A line still being drawn keeps changing, so note its points as they are now.
  const wanted = new Map(strokes.map(s => [s === drawing || s === keyStroke ? s.points.slice() : s.points, sounds[s.ink]]));
  let drop = [...mixed].filter(([points, sound]) => wanted.get(points) !== sound);
  if (mix.length !== length || drop.length > mixed.size / 2) { mix = new Float64Array(length); mixed = new Map(); drop = []; }
  const add = [...wanted].filter(([points, sound]) => mixed.get(points) !== sound);
  todo = [...drop.map(line => [...line, -1]), ...add.map(line => [...line, 1])].reverse();
}
function mixFor(ms) {
  const stop = performance.now() + ms;
  while (todo.length && performance.now() < stop) {
    const [points, sound, sign] = todo.pop();
    addStroke(points, JSON.parse(sound), sign);
    if (sign > 0) mixed.set(points, sound); else mixed.delete(points);
  }
}
// A line that turns back in time sounds as several, each going one way.
function addStroke(points, sound, sign) {
  let start = 0, dir = 0;
  for (let j = 1; j < points.length; j++) {
    const way = Math.sign(points[j][0] - points[j - 1][0]);
    if (way && dir && way !== dir) { addLine(mix, points.slice(start, j), sound, rate, sign); start = j - 1; }
    if (way) dir = way;
  }
  addLine(mix, points.slice(start), sound, rate, sign);
}
// Call after every change. Small changes are heard at once. Big ones are worked on in
// short turns, so the page stays quick and the old sound plays until the new is ready.
// This also runs while stopped, so that Play can start right away.
function updateSound() { stale = true; if (mixTimer === null) work(); }
function work() {
  mixTimer = null;
  if (!todo) { stale = false; planMix(); }
  mixFor(16);
  if (!todo.length) { todo = null; if (source) start(phase()); }
  if (todo || stale) mixTimer = setTimeout(work);
}
function finishMix() {
  clearTimeout(mixTimer); mixTimer = null; stale = false;
  planMix(); mixFor(Infinity); todo = null;
}
function makeBuffer() {
  const buf = audio.createBuffer(1, mix.length, rate), out = buf.getChannelData(0);
  let peak = 1;
  for (let i = 0; i < mix.length; i++) peak = Math.max(peak, Math.abs(mix[i]));
  for (let i = 0; i < mix.length; i++) out[i] = mix[i] / peak;
  return buf;
}
function start(p = 0) {
  const buf = makeBuffer();
  if (source) source.stop();
  source = audio.createBufferSource(); source.buffer = buf; source.loop = true;
  source.connect(audio.destination);
  const now = audio.currentTime;
  origin = now - p * buf.duration; source.start(now, p * buf.duration);
}
function animate() { render(); if (source) requestAnimationFrame(animate); }
$('play').onclick = async () => {
  $('error').textContent = '';
  if (source) {
    source.stop(); source = null; $('play').textContent = '▶ Play'; render(); return;
  }
  try {
    audio ??= new AudioContext(); await audio.resume(); if (source) return;
    finishMix(); start(); $('play').textContent = '■ Stop'; animate();
  } catch (e) { $('error').textContent = 'Audio could not start. ' + e.message; }
};
$('duration').oninput = e => {
  seconds = Number(e.target.value);
  $('length').value = seconds + ' s';
  updateSound(); render();
};

// Call before every change to the lines. A finished line's points are replaced,
// never altered, so these copies can share them. They hold the brush itself, as
// removing a color renumbers the rest. Opening a score also passes the loop length.
function remember(length) {
  past.push({lines: strokes.map(s => ({brush: brushes[s.ink], points: s.points})), chosen: strokes.indexOf(selectedStroke), length});
  if (past.length > 200) past.shift();
}
function letGo() { finishArrow(); pointer = null; drawing = null; selectedStroke = null; dragMode = null; press = null; }
$('undo').onclick = () => {
  letGo();
  const {lines, chosen, length} = past.pop();
  strokes = lines.map(({brush, points}) => ({ink: inkOf(brush, true), points}));
  selectedStroke = strokes[chosen] ?? null;
  if (length) { seconds = length; $('duration').value = length; $('length').value = length + ' s'; }
  updateSound(); render();
};
$('clear').onclick = () => { letGo(); remember(); strokes = []; updateSound(); render(); };

function copyLine(cut) { clip = {brush: brushes[selectedStroke.ink], points: selectedStroke.points, cut}; }
// A cut line goes back where it was. A copy goes right after the line before it, at
// the same pitch, so pasting again repeats it. With no time left, it steps in pitch.
function pasteLine() {
  const xs = clip.points.map(p => p[0]), ys = clip.points.map(p => p[1]), end = Math.max(...xs);
  let dx = 0, dy = 0;
  if (!clip.cut) {
    dx = Math.min(1 - end, Math.max(1 / 64, end - Math.min(...xs)));
    if (dx < 1 / 256) { dy = 1 / (12 * Math.abs(octaves)); if (Math.max(...ys) + dy > 1) dy = -Math.min(dy, Math.min(...ys)); }
  }
  const points = clip.points.map(([x, y]) => [x + dx, y + dy]);
  remember();
  selectedStroke = {ink: inkOf(clip.brush), points}; strokes.push(selectedStroke);
  clip = {brush: brushes[selectedStroke.ink], points};
  updateSound(); render(); syncWave();
}
// Edit shortcuts. Cmd does the same on a Mac.
document.addEventListener('keydown', e => {
  if (tool !== 'edit' || pointer !== null || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
  if ($('wave').contains(e.target)) return;
  const key = e.key.toLowerCase();
  if (key === 'z') $('undo').click();
  else if (key === 'v' && clip) pasteLine();
  else if (key === 'x' && selectedStroke) { copyLine(true); $('delete').click(); }
  else if (key === 'c' && selectedStroke) { copyLine(); return; }  // text selected on the page still copies
  else return;
  e.preventDefault();
});
