'use strict';

// Every color plays a wave as its tone: the built-in ones and those you make yourself.
// A sound is {shape, duty, freq, amp, packet, packets, mod, rate, depth}. freq multiplies
// the drawn pitch, amp is volume from 0 to 1, packets shape the loudness along a line,
// and mod wobbles the loudness or the pitch, rate times a second.

// One cycle of each shape, as [start, end, value] parts. Duty moves the split.
const ramp = (a, b) => u => a + (b - a) * u;
const waveShapes = {
  sine:     d => [[0, d, u => Math.sin(Math.PI * u)], [d, 1, u => -Math.sin(Math.PI * u)]],
  square:   d => [[0, d, () => 1], [d, 1, () => -1]],
  triangle: d => [[0, d / 2, ramp(0, 1)], [d / 2, 1 - d / 2, ramp(1, -1)], [1 - d / 2, 1, ramp(-1, 0)]],
  saw:      d => [[0, d, ramp(-1, 1)], [d, 1, () => -1]],
  pulse:    d => [[0, d, () => 1], [d, 1, () => 0]]
};
const usualDuty = {sine: .5, square: .5, triangle: .5, saw: 1, pulse: .2};
// How strong the wave is from the start (0) to the end (1) of one packet.
const packetShapes = {
  steady: () => 1,
  fadeout: u => (1 - u) ** 2,
  fadein: u => u ** 2,
  swell: u => Math.sin(Math.PI * u) ** 2
};
const packetGain = ({packet, packets}, u) => packetShapes[packet](u >= 1 ? 1 : u * packets % 1);
// Limits as [lowest, highest, slider step, usual]. Tremolo depth is a share of the
// loudness; vibrato and FM depth are Hz up and down. FM is vibrato fast enough to hear as tone.
const mods = {
  none:    {rate: [.5, 20, .5, 5],    depth: [0, 1, .01, 0]},
  tremolo: {rate: [.5, 20, .5, 5],    depth: [0, 1, .01, .7]},
  vibrato: {rate: [.5, 20, .5, 5],    depth: [0, 50, .5, 4]},
  fm:      {rate: [10, 500, 1, 110],  depth: [0, 1000, 5, 180]}
};
const waveParts = ({shape, duty}) => waveShapes[shape](duty).filter(([a, b]) => b > a);
const maxDuty = shape => shape === 'saw' ? 1 : .95;

// ---- Sound ----

// Sharp shapes hold more overtones than high notes have room for, and the extras
// fold back as wrong notes. So keep tables with 1, 2, 4 ... 256 overtones.
const tableSize = 2048, tableCache = new Map();
const sines = Float32Array.from({length: tableSize}, (_, i) => Math.sin(2 * Math.PI * i / tableSize));
function toneTables(wave) {
  const key = wave.shape + wave.duty;
  if (tableCache.has(key)) return tableCache.get(key);
  const parts = waveParts(wave), cycle = new Float32Array(tableSize);
  for (let i = 0; i < tableSize; i++) {
    const p = i / tableSize, [a, b, value] = parts.find(part => p < part[1]) || parts.at(-1);
    cycle[i] = value((p - a) / (b - a));
  }
  const tables = [], sum = new Float32Array(tableSize), mask = tableSize - 1;
  let power = 0;
  for (let n = 1; n <= 256; n++) {
    let s = 0, c = 0;
    for (let i = 0; i < tableSize; i++) {
      s += cycle[i] * sines[n * i & mask];
      c += cycle[i] * sines[n * i + tableSize / 4 & mask];
    }
    s *= 2 / tableSize; c *= 2 / tableSize; power += (s * s + c * c) / 2;
    for (let i = 0; i < tableSize; i++) sum[i] += s * sines[n * i & mask] + c * sines[n * i + tableSize / 4 & mask];
    if (Number.isInteger(Math.log2(n))) tables.push(sum.slice());
  }
  // Make every shape about as loud as a sine.
  const gain = Math.min(2.5, Math.SQRT1_2 / Math.sqrt(power || 1));
  for (const table of tables) for (let i = 0; i < tableSize; i++) table[i] *= gain;
  if (tableCache.size > 40) tableCache.clear();
  tableCache.set(key, tables);
  return tables;
}
// Add one line to the samples in out, or take it out again when sign is -1. This runs
// millions of times for a long song, so it steps values along instead of working them out.
function addLine(out, points, sound, rate, sign) {
  if (points.length > 1 && points[0][0] > points.at(-1)[0]) points = points.slice().reverse();
  const size = out.length, first = Math.min(size - 1, Math.round(points[0][0] * size));
  const end = Math.min(size, Math.max(first + 960, Math.round(points.at(-1)[0] * size)));
  const tables = toneTables(sound), top = tables.length - 1, mask = tableSize - 1;
  const {mod, depth} = sound, turn = 2 * Math.PI * sound.rate / rate, turnSin = Math.sin(turn), turnCos = Math.cos(turn);
  const bend = mod === 'vibrato' || mod === 'fm' ? depth : 0, dip = mod === 'tremolo' ? depth / 2 : 0;
  const steady = sound.packet === 'steady', gain = .20 * sign * sound.amp;
  // A sine has no overtones to thin out, so unless it nears the limit it needs one table.
  const highest = freq(points.reduce((y, p) => Math.min(y, p[1]), 1)) * sound.freq + bend;
  const simple = sound.shape === 'sine' && sound.duty === .5 && highest < rate * .45;
  let at = 0, wobble = 0, wobbleCos = 1, loud = packetGain(sound, 0), low = tables[0], high = low, blend = 1, fade = 1;
  for (let j = 0, k = first; k < end; j++) {
    const [x, y] = points[j], next = points[j + 1];
    let stop = next ? Math.min(end, Math.ceil(next[0] * size)) : end, slope = 0;
    if (stop <= k) continue;
    // Rounding can put the first sample just before the line. Hold the pitch until it starts.
    if (k / size < x) { stop = k + 1; j--; }
    else if (next) slope = (next[1] - y) / (next[0] - x);
    const step = octaves * slope / size, glide = 2 ** step;
    let note = freq(y + slope * (k / size - x)) * sound.freq;
    let noteRoom = Math.log2(rate / 2 / note);
    for (; k < stop; k++) {
      const hz = note + bend * wobble;                  // deep FM may run the wave backwards
      at += hz / rate; at -= Math.floor(at);
      if (!steady) loud += (packetGain(sound, (k - first) / (end - first)) - loud) * .02;  // soften jumps between packets
      if (!simple) {
        const room = bend ? Math.log2(rate / 2 / Math.abs(hz)) : noteRoom;  // 2 ** room overtones fit
        const level = Math.max(0, Math.min(top, Math.floor(room)));
        high = tables[level]; low = tables[Math.max(0, level - 1)];
        blend = level === top ? 1 : room - level;
        fade = Math.max(0, Math.min(1, room * 8));
      }
      if (fade) {
        const spot = at * tableSize, i = spot & mask, i2 = i + 1 & mask, part = spot - Math.floor(spot);
        let tone = high[i] + (high[i2] - high[i]) * part;
        if (blend !== 1) tone = tone * blend + (low[i] + (low[i2] - low[i]) * part) * (1 - blend);
        const envelope = Math.min(1, (k - first) / 120, (end - k) / 180);
        out[k] += tone * gain * loud * envelope * fade * (1 - dip + dip * wobble);
      }
      if (bend || dip) {
        const was = wobble;
        wobble = was * turnCos + wobbleCos * turnSin; wobbleCos = wobbleCos * turnCos - was * turnSin;
      }
      note *= glide; noteRoom -= step;
    }
  }
}

// ---- Colors ----

const freshColors = ['#ff8a5c', '#ffd166', '#ff6f91', '#4dd6c1', '#e8e04a', '#ff5a5a', '#5c7cff', '#d98cff'];
// Scores find a sound by its color, so no two sounds may share one.
function ownColor(color, mine) {
  while (brushes.some(b => b !== mine && b.color === color))
    color = '#' + (parseInt(color.slice(1), 16) ^ 1 + Math.floor(Math.random() * 7)).toString(16).padStart(6, '0');
  return color;
}
function nameSounds() {
  const seen = {};
  for (const b of brushes) {
    if (b.preset) continue;
    const n = seen[b.sound.shape] = (seen[b.sound.shape] || 0) + 1;
    b.name = b.sound.shape[0].toUpperCase() + b.sound.shape.slice(1) + (n > 1 ? ' ' + n : '');
  }
  showBrushes();
}
function newSound() {
  const color = freshColors.find(c => !brushes.some(b => b.color === c)) || ownColor(freshColors[0]);
  brushes.push({color, sound: {shape: 'square', duty: .5, freq: 1, amp: 1, packet: 'steady', packets: 1, mod: 'none', rate: 5, depth: 0}});
  active = brushes.length - 1;
  nameSounds(); openWave();
}
const sameSound = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isEdited = ({preset, sound}) => !preset || !sameSound(sound, preset.sound);
// Undo and Paste may bring back a line whose color has since been removed, or a built-in
// color whose sound was replaced by opening a score. Undo replaces every line, so it can put
// the old sound back. Paste must leave the other lines alone, so it adds a color instead.
function inkOf(brush, undoing) {
  if (brush.preset && !brushes.includes(brush)) {
    const i = brushes.findIndex(b => b.preset === brush.preset);
    if (undoing) brushes[i] = brush;
    if (undoing || sameSound(brush.sound, brushes[i].sound)) return i;
    brush = {color: brush.color, sound: {...brush.sound}};
  }
  if (!brushes.includes(brush)) { brush.color = ownColor(brush.color); brushes.push(brush); nameSounds(); }
  return brushes.indexOf(brush);
}
function removeSound() {
  const {preset} = brushes[active];
  if (preset) { change(preset.sound); return; }       // built-in colors stay, so reset them
  if (strokes.some(s => s.ink === active)) return;
  for (const s of strokes) if (s.ink > active) s.ink--;
  brushes.splice(active, 1);
  active = 0; nameSounds(); closeWave();
}
// Sounds travel inside the SVG. Files can come from anywhere, so check every value.
function readSounds(text) {
  let list;
  try { list = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const within = (n, lo, hi, usual) => Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : usual;
  return list.slice(0, 32).filter(s => s && /^#[0-9a-f]{6}$/i.test(s.color) && Object.hasOwn(waveShapes, s.shape)).map(s => {
    const mod = Object.hasOwn(mods, s.mod) ? s.mod : 'none', {rate, depth} = mods[mod];
    return {color: s.color.toLowerCase(), sound: {
      shape: s.shape,
      duty: within(s.duty, .05, maxDuty(s.shape), usualDuty[s.shape]),
      freq: within(s.freq, .25, 4, 1),
      amp: within(s.amp, 0, 1, 1),
      packet: Object.hasOwn(packetShapes, s.packet) ? s.packet : 'steady',
      packets: Math.round(within(s.packets, 1, 16, 1)),
      mod,
      rate: within(s.rate, rate[0], rate[1], rate[3]),
      depth: within(s.depth, depth[0], depth[1], depth[3])
    }};
  });
}
function addSounds(list) {
  for (const {color, sound} of list) {
    const i = brushes.findIndex(b => b.color === color), known = brushes[i]?.sound;
    if (i < 0) brushes.push({color, sound});
    // The score being opened wins. Undo still holds the old brush.
    else if (!sameSound(known, sound)) brushes[i] = {...brushes[i], sound};
  }
  nameSounds(); syncWave();
}
// Scores leave out unedited built-in sounds. So a built-in color that a score uses but
// does not describe means the original, whatever it has been changed to here.
const writeSounds = () => JSON.stringify(brushes.flatMap((b, i) =>
  isEdited(b) && strokes.some(s => s.ink === i) ? [{color: b.color, ...b.sound}] : []));
function resetPresets(listed) {
  brushes.forEach((b, i) => {
    if (b.preset && isEdited(b) && strokes.some(s => s.ink === i) && !listed.some(s => s.color === b.color))
      brushes[i] = freshPreset(b.preset);
  });
  syncWave();
}

// ---- Sound settings: a popover on the color being edited ----

const panel = $('wave'), preview = $('wavePreview'), previewPen = preview.getContext('2d');
const anchor = () => $('brushes').children[active];

function openWave() {
  panel.hidden = false;
  anchor().scrollIntoView({block: 'nearest', inline: 'nearest'});
  syncWave(); $('waveBody').scrollTop = 0;
}
function closeWave() { panel.hidden = true; syncWave(); }
function placeWave() {
  const app = panel.parentElement.getBoundingClientRect(), a = anchor().getBoundingClientRect();
  const middle = a.left + a.width / 2 - app.left, width = panel.offsetWidth;
  const x = Math.max(8, Math.min(app.width - width - 8, middle - width / 2)), y = a.bottom - app.top + 9;
  panel.style.left = x + 'px'; panel.style.top = y + 'px';
  panel.style.setProperty('--tip', Math.max(16, Math.min(width - 16, middle - x)) + 'px');
  $('waveBody').style.maxHeight = Math.max(120, app.height - y - 10) + 'px';
}
function syncWave() {
  const {name, color, sound, preset} = brushes[active];
  [...$('brushes').children].forEach((b, i) => {
    b.setAttribute('aria-expanded', String(!panel.hidden && i === active));
  });
  if (panel.hidden) return;
  $('waveTitle').textContent = name + ' sound';
  for (const part of ['shape', 'packet', 'mod'])
    panel.querySelector(`[name=${part}][value=${sound[part]}]`).checked = true;
  const set = (id, value, text) => {
    $(id).value = value; $(id).setAttribute('aria-valuetext', text); $(id + 'Out').textContent = text;
  };
  $('waveDuty').max = maxDuty(sound.shape) * 100;
  set('waveDuty', sound.duty * 100, Math.round(sound.duty * 100) + '%');
  set('waveFreq', Math.log2(sound.freq) * 12, '× ' + sound.freq.toFixed(2));
  set('waveAmp', sound.amp * 100, Math.round(sound.amp * 100) + '%');
  set('wavePackets', sound.packets, String(sound.packets));
  for (const part of ['rate', 'depth']) {
    const id = part === 'rate' ? 'waveRate' : 'waveDepth', value = sound[part];
    [$(id).min, $(id).max, $(id).step] = mods[sound.mod][part];
    set(id, value, part === 'depth' && sound.mod === 'tremolo' ? Math.round(value * 100) + '%' : Number(value.toFixed(1)) + ' Hz');
    $(id + 'Row').hidden = sound.mod === 'none';
  }
  $('waveColor').value = color;
  $('waveColor').disabled = Boolean(preset);
  $('waveColor').title = preset ? 'Built-in colors stay the same, so songs can find them' : '';
  const used = !preset && strokes.some(s => s.ink === active);
  $('waveRemove').textContent = preset ? 'Reset' : 'Remove';
  $('waveRemove').disabled = used || !isEdited(brushes[active]);
  $('waveRemove').title = used ? 'Delete the lines in this color first' : preset ? 'Go back to the original sound' : '';
  placeWave(); drawPreview();
}
// The real wave is far too fast to show, so draw a few cycles across all its packets.
function drawPreview() {
  const {color, sound} = brushes[active], cycles = 8 * sound.freq, parts = waveParts(sound);
  const pw = preview.clientWidth, ph = preview.clientHeight, scale = devicePixelRatio || 1, mid = ph / 2;
  preview.width = pw * scale; preview.height = ph * scale;
  previewPen.setTransform(scale, 0, 0, scale, 0, 0);
  previewPen.strokeStyle = '#393c43'; previewPen.beginPath();
  previewPen.moveTo(0, mid); previewPen.lineTo(pw, mid); previewPen.stroke();
  previewPen.strokeStyle = color; previewPen.lineWidth = 2; previewPen.lineJoin = 'round';
  previewPen.beginPath();
  // Likewise show only a few wobbles. Pitch wobble squeezes and stretches the cycles.
  const {rate, depth} = mods[sound.mod], share = sound.depth / depth[1];
  const wobbles = 1 + Math.round(7 * (sound.rate - rate[0]) / (rate[1] - rate[0])), turn = 2 * Math.PI * wobbles;
  const dip = sound.mod === 'tremolo' ? share / 2 : 0, bend = sound.mod === 'vibrato' || sound.mod === 'fm' ? .9 * Math.sqrt(share) : 0;
  const steps = Math.ceil(12 * Math.max(1, 2 * Math.max(sound.packets, wobbles) / cycles));
  for (let c = 0; c < cycles; c++) for (const [a, b, value] of parts) for (let i = 0; i <= steps; i++) {
    let u = (c + a + (b - a) * i / steps) / cycles;
    if (u > 1) continue;
    u += bend * Math.sin(turn * u) / turn;
    const loud = sound.amp * packetGain(sound, u) * (1 - dip + dip * Math.sin(turn * u));
    previewPen.lineTo(3 + (pw - 6) * u, mid - (mid - 5) * loud * value(i / steps));
  }
  previewPen.stroke();
}

// Rebuilding the sound takes a moment, so while a slider moves do it now and then.
let soundTimer = 0;
function change(values) {
  Object.assign(brushes[active].sound, values);
  if (values.shape) nameSounds();
  soundTimer ||= setTimeout(() => { soundTimer = 0; updateSound(); }, 80);
  syncWave();
}
$('waveDuty').oninput = e => change({duty: e.target.value / 100});
$('waveFreq').oninput = e => change({freq: 2 ** (e.target.value / 12)});
$('waveAmp').oninput = e => change({amp: e.target.value / 100});
$('wavePackets').oninput = e => change({packets: Number(e.target.value)});
$('waveRate').oninput = e => change({rate: Number(e.target.value)});
$('waveDepth').oninput = e => change({depth: Number(e.target.value)});
panel.addEventListener('change', e => {
  if (e.target.name === 'mod') change({mod: e.target.value, rate: mods[e.target.value].rate[3], depth: mods[e.target.value].depth[3]});
  if (e.target.name === 'shape') change({shape: e.target.value, duty: usualDuty[e.target.value]});
  if (e.target.name === 'packet') change({packet: e.target.value});
});
$('waveColor').oninput = e => {
  brushes[active].color = ownColor(e.target.value, brushes[active]);
  showBrushes(); syncWave(); render();
};
$('newSound').onclick = newSound;
$('waveRemove').onclick = removeSound;
$('waveClose').onclick = closeWave;
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || panel.hidden) return;
  if (e.target === canvas && selectedStroke) return;   // the score lets go of its line first
  if (panel.contains(e.target)) anchor().focus();
  closeWave();
}, true);

// Press a color to use it, and press it again for its settings.
let activeBefore = active;
$('brushes').addEventListener('click', () => { activeBefore = active; }, true);
$('brushes').addEventListener('click', e => {
  if (!e.target.closest('button')) return;
  if (active === activeBefore && panel.hidden) openWave();
  else if (active === activeBefore) closeWave();
  else syncWave();
});

const smallScreen = matchMedia('(max-width: 620px), (max-height: 480px)');
canvas.addEventListener('pointerdown', () => {
  if (smallScreen.matches) closeWave(); else panel.classList.add('dim');
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
  canvas.addEventListener(type, () => { panel.classList.remove('dim'); syncWave(); });
for (const id of ['undo', 'clear', 'delete']) $(id).addEventListener('click', syncWave);
new ResizeObserver(syncWave).observe(canvas);
