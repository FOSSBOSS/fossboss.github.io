'use strict';

// Browser-only SketchyScore. No Python bridge, PyVISA or USB.
const $ = id => document.getElementById(id);
const canvas = $('score'), pen = canvas.getContext('2d');
const brushes = [
  {name: 'Pure', color: '#f2f0e7'},
  {name: 'Tremolo', color: '#68b6ff'},
  {name: 'Vibrato', color: '#9ce7a5'},
  {name: 'Bright FM', color: '#c29afa'}
];
const MaxFRQ = 10000;
let active = 0, strokes = [], drawing = null, pointer = null;
let tool = "freehand", selectedStroke = null, dragMode = null, dragStart, originalPoints, endpointIndex;
let seconds = 8, audio, source, origin = 0;
let subSource, fx;
let w = 0, h = 0, ratio = 1;
let cursor = [0, .5], heldArrow = null, keyStroke = null;
const left = 52, topY = 13, right = 15, bottom = 30;
const freq = y => MaxFRQ * Math.pow(2, -4 * y);
const clamp = n => Math.max(0, Math.min(1, n));

function pick(i) {
  active = i;
  [...$('brushes').children].forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
}
brushes.forEach((brush, i) => {
  const b = document.createElement('button');
  b.className = 'brush';
  b.style.setProperty('--ink', brush.color);
  b.innerHTML = '<b></b>' + brush.name;
  b.onclick = () => pick(i);
  $('brushes').append(b);
});
pick(0);

function phase() {
  return source ? ((audio.currentTime - origin) % seconds + seconds) % seconds / seconds : 0;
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
    for (const p of [selectedStroke.points[0], selectedStroke.points.at(-1)]) { const [x,y] = screenPoint(p); pen.fillStyle = '#fff'; pen.fillRect(x-5,y-5,10,10); pen.lineWidth=2; pen.strokeRect(x-5,y-5,10,10); }
    pen.restore();
  }
  if (document.activeElement === canvas && tool !== 'select') {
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
  $('undo').disabled = $('clear').disabled = !strokes.length;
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
function findStroke(p) { return [...strokes].reverse().find(s=>s.points.length===1 ? pointDistance(p,s.points[0])<12 : s.points.some((a,i)=>i>0 && segmentDistance(p,s.points[i-1],a)<12)) || null; }
$('tool').onchange=e=>{ if(pointer!==null) finish({pointerId:pointer}); finishArrow(); tool=e.target.value; selectedStroke=null; canvas.style.cursor=tool==='select'?'default':'crosshair'; render(); };
canvas.onpointerdown = e => {
  if (pointer !== null || e.button !== 0) return;
  finishArrow(); canvas.focus(); cursor = point(e);
  pointer = e.pointerId; canvas.setPointerCapture(pointer);
  if(tool==='select') {
    if(selectedStroke) for(const i of [0,selectedStroke.points.length-1]) if(pointDistance(cursor,selectedStroke.points[i])<12) { dragMode='endpoint'; endpointIndex=i; render(); return; }
    selectedStroke=findStroke(cursor);
    if(selectedStroke) {dragMode='move'; dragStart=cursor; originalPoints=selectedStroke.points.map(p=>[...p]);}
  } else { selectedStroke=null; drawing={ink:active,points:tool==='line'?[cursor,cursor]:[cursor]}; strokes.push(drawing); }
  render();
};
canvas.onpointermove = e => {
  if(e.pointerId!==pointer) return; cursor=point(e);
  if(dragMode==='endpoint' && selectedStroke) selectedStroke.points[endpointIndex]=cursor;
  else if(dragMode==='move' && selectedStroke) {
    let dx=cursor[0]-dragStart[0],dy=cursor[1]-dragStart[1];
    for(const [x,y] of originalPoints) {dx=Math.max(-x,Math.min(1-x,dx));dy=Math.max(-y,Math.min(1-y,dy));}
    selectedStroke.points=originalPoints.map(([x,y])=>[x+dx,y+dy]);
  } else if(drawing) {if(tool==='line') drawing.points[1]=cursor; else drawing.points.push(cursor);}
  render();
};
function finish(e) {
  if(pointer!==e.pointerId) return;
  drawing=null; pointer=null; dragMode=null; originalPoints=null; updateSound(); render();
}
$('delete').onclick=()=>{if(!selectedStroke)return; strokes=strokes.filter(s=>s!==selectedStroke); selectedStroke=null; updateSound();render();};
canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = finish;
function finishArrow() {
  if (keyStroke) updateSound();
  heldArrow = null; keyStroke = null;
}
canvas.onfocus = render;
canvas.onblur = () => { finishArrow(); render(); };
window.addEventListener('blur', finishArrow);
canvas.onkeydown = e => {
  if (tool === 'select') { if(e.key==='Delete' || e.key==='Backspace') {e.preventDefault(); $('delete').click();} return; }
  if (pointer !== null || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const [x, y] = cursor;
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    finishArrow(); cursor = [x, clamp(y + (e.key === 'ArrowUp' ? -1 : 1) / 48)];
  } else {
    if (heldArrow !== e.key) finishArrow();
    const nextX = clamp(x + (e.key === 'ArrowRight' ? 1 : -1) / 64);
    if (nextX === x) return;
    if (!keyStroke) {
      heldArrow = e.key;
      keyStroke = {ink: active, points: [cursor]}; strokes.push(keyStroke);
    }
    cursor = [nextX, y]; keyStroke.points[1] = cursor;
  }
  render();
};
canvas.onkeyup = e => { if (e.key === heldArrow) finishArrow(); };

// Synthesize a looping PCM buffer entirely in the visitor's browser.
function makeBuffer() {
  const rate = 24000, buf = audio.createBuffer(1, rate * seconds, rate);
  const out = buf.getChannelData(0), tau = 2 * Math.PI;
  const subBuf = audio.createBuffer(1, buf.length, rate), subOut = subBuf.getChannelData(0);
  function voice(points, ink) {
    if (points.length > 1 && points[0][0] > points.at(-1)[0]) points = points.slice().reverse();
    const first = Math.min(out.length - 1, Math.round(points[0][0] * out.length));
    const end = Math.min(out.length, Math.max(first + 960, Math.round(points.at(-1)[0] * out.length)));
    let j = 0, angle = 0, bassAngle = 0;
    for (let k = first; k < end; k++) {
      const x = k / out.length;
      while (j + 1 < points.length && points[j + 1][0] <= x) j++;
      const [x0, y0] = points[j], [x1, y1] = points[j + 1] || points[j];
      const hz = freq(y0 + (y1 - y0) * (x1 > x0 ? clamp((x - x0) / (x1 - x0)) : 0));
      const t = (k - first) / rate, slow = Math.sin(tau * 5 * t);
      const fm = ink === 2 ? 4 * slow : ink === 3 ? 180 * Math.sin(tau * 110 * t) : 0;
      angle += tau * (hz + fm) / rate;
      bassAngle += tau * hz / rate;
      const envelope = Math.min(1, (k - first) / 120, (end - k) / 180);
      out[k] += .20 * envelope * Math.sin(angle) * (ink === 1 ? .65 + .35 * slow : 1);
      subOut[k] += .20 * envelope * (0.7 * Math.sin(bassAngle / 2) + 0.3 * Math.sin(bassAngle / 4)) * (ink === 1 ? .65 + .35 * slow : 1);
    }
  }
  for (const s of strokes) {
    let start = 0, dir = 0;
    for (let j = 1; j < s.points.length; j++) {
      const sign = Math.sign(s.points[j][0] - s.points[j - 1][0]);
      if (sign && dir && sign !== dir) { voice(s.points.slice(start, j), s.ink); start = j - 1; }
      if (sign) dir = sign;
    }
    voice(s.points.slice(start), s.ink);
  }
  let peak = 1;
  for (const n of out) peak = Math.max(peak, Math.abs(n));
  if (peak > 1) for (let i = 0; i < out.length; i++) out[i] /= peak;
  for (let i = 0; i < subOut.length; i++) subOut[i] /= peak;
  return [buf, subBuf];
}
// Persistent FX graph; faders never restart playback.
function fxAmount(id) { return Number($(id).value) / 100; }
function applyFx() {
  if (!fx) return;
  const r = fxAmount('fxReverb'), d = fxAmount('fxDistortion'), sub = fxAmount('fxSub');
  const now = audio.currentTime;
  const gain = (node, value) => node.gain.setTargetAtTime(value, now, .025);
  gain(fx.sub, sub * .8);
  gain(fx.clean, 1 - d);
  gain(fx.dist, d);
  gain(fx.wet, r * .65);
  gain(fx.drive, 1 + d * 5);
}
function ensureFx() {
  if (fx) return;
  const input = audio.createGain(), sub = audio.createGain(), clean = audio.createGain();
  const drive = audio.createGain(), shaper = audio.createWaveShaper(), dist = audio.createGain();
  const room = audio.createConvolver(), wet = audio.createGain(), mix = audio.createGain();
  const guard = audio.createWaveShaper();
  const curve = new Float32Array(4097), limit = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) {
    const x = i / 2048 - 1;
    curve[i] = Math.tanh(3 * x) / Math.tanh(3);
    limit[i] = x;
  }
  shaper.curve = curve; shaper.oversample = '4x';
  guard.curve = limit;
  const len = Math.floor(audio.sampleRate * 2.5);
  const ir = audio.createBuffer(2, len, audio.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = (Math.random()*2-1) * Math.pow(1-i/len, 3);
  }
  room.buffer = ir;
  sub.connect(input); input.connect(clean); clean.connect(mix);
  input.connect(drive); drive.connect(shaper); shaper.connect(dist); dist.connect(mix);
  mix.connect(guard); mix.connect(room); room.connect(wet); wet.connect(guard);
  guard.connect(audio.destination);
  sub.gain.value = 0; clean.gain.value = 1; dist.gain.value = 0; wet.gain.value = 0;
  fx = {input, sub, clean, drive, dist, wet};
  applyFx();
}
for (const id of ['fxReverb', 'fxDistortion', 'fxSub']) {
  const el = $(id);
  const change = () => { $(id+'Value').textContent = el.value+'%'; applyFx(); };
  el.addEventListener('input', change);
  el.addEventListener('dblclick', () => { el.value = 0; change(); });
}
function stopSources() {
  for (const node of [source, subSource]) if (node) { node.stop(); node.disconnect(); }
  source = subSource = null;
}
function start(p = 0) {
  ensureFx();
  const [buf, subBuf] = makeBuffer();
  stopSources();
  source = audio.createBufferSource(); source.buffer = buf; source.loop = true;
  subSource = audio.createBufferSource(); subSource.buffer = subBuf; subSource.loop = true;
  source.connect(fx.input); subSource.connect(fx.sub);
  const now = audio.currentTime;
  origin = now - p * seconds;
  source.start(now, p * seconds); subSource.start(now, p * seconds);
}
function updateSound() { if (source) start(phase()); }
function animate() { render(); if (source) requestAnimationFrame(animate); }
$('play').onclick = async () => {
  $('error').textContent = '';
  if (source) {
    stopSources(); $('play').textContent = '▶ Play'; render(); return;
  }
  try {
    audio ??= new AudioContext(); await audio.resume(); if (source) return;
    start(); $('play').textContent = '■ Stop'; animate();
  } catch (e) { $('error').textContent = 'Audio could not start. ' + e.message; }
};
$('duration').oninput = e => {
  const p = phase(); seconds = Number(e.target.value);
  $('length').value = seconds + ' s';
  if (source) start(p);
  render();
};
function edit(clear) {
  finishArrow(); pointer = null; drawing = null;
  selectedStroke = null; dragMode = null;
  if (clear) strokes = []; else strokes.pop();
  updateSound(); render();
}
$('undo').onclick = () => edit(false);
$('clear').onclick = () => edit(true);
