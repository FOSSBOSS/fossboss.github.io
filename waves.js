'use strict';

// Sounds you make yourself: each new color plays a wave as its tone.
// A sound is {shape, duty, freq, amp, packet, packets}. freq multiplies the drawn
// pitch, amp is volume from 0 to 1, and packets shape the loudness along a line.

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
// Returns a function giving the next sample at a pitch, u of the way along the line.
function waveVoice(sound, rate) {
  const tables = toneTables(sound), top = tables.length - 1;
  let at = 0, loud = packetGain(sound, 0);
  const read = (table, i, part) => table[i] + (table[i + 1 & tableSize - 1] - table[i]) * part;
  return (hz, u) => {
    hz *= sound.freq;
    at = (at + hz / rate) % 1;
    loud += (packetGain(sound, u) - loud) * .02;      // soften jumps between packets
    const room = Math.log2(rate / 2 / hz);            // 2 ** room overtones fit
    if (room <= 0) return 0;
    const level = Math.min(top, Math.floor(room)), blend = level === top ? 1 : room - level;
    const x = at * tableSize, i = Math.floor(x), part = x - i;
    const tone = read(tables[level], i, part) * blend + read(tables[Math.max(0, level - 1)], i, part) * (1 - blend);
    return tone * loud * sound.amp * Math.min(1, room * 8);
  };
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
    if (!b.sound) continue;
    const n = seen[b.sound.shape] = (seen[b.sound.shape] || 0) + 1;
    b.name = b.sound.shape[0].toUpperCase() + b.sound.shape.slice(1) + (n > 1 ? ' ' + n : '');
  }
  showBrushes();
}
function newSound() {
  const color = freshColors.find(c => !brushes.some(b => b.color === c)) || ownColor(freshColors[0]);
  brushes.push({color, sound: {shape: 'square', duty: .5, freq: 1, amp: 1, packet: 'steady', packets: 1}});
  active = brushes.length - 1;
  nameSounds(); openWave();
}
// Undo and Paste may bring back a line whose color has since been removed.
function inkOf(brush) {
  if (!brushes.includes(brush)) { brush.color = ownColor(brush.color); brushes.push(brush); nameSounds(); }
  return brushes.indexOf(brush);
}
function removeSound() {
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
  return list.slice(0, 32).filter(s => s && /^#[0-9a-f]{6}$/i.test(s.color) && Object.hasOwn(waveShapes, s.shape)).map(s => ({
    color: s.color.toLowerCase(),
    sound: {
      shape: s.shape,
      duty: within(s.duty, .05, maxDuty(s.shape), usualDuty[s.shape]),
      freq: within(s.freq, .25, 4, 1),
      amp: within(s.amp, 0, 1, 1),
      packet: Object.hasOwn(packetShapes, s.packet) ? s.packet : 'steady',
      packets: Math.round(within(s.packets, 1, 16, 1))
    }
  }));
}
function addSounds(list) {
  for (const {color, sound} of list) {
    const i = brushes.findIndex(b => b.color === color), known = brushes[i]?.sound;
    if (i < 0) brushes.push({color, sound});
    // The score being opened wins. Undo still holds the old brush.
    else if (known && JSON.stringify(known) !== JSON.stringify(sound)) brushes[i] = {color, sound};
  }
  nameSounds(); syncWave();
}
const writeSounds = () => JSON.stringify(brushes.flatMap(({color, sound}, i) =>
  sound && strokes.some(s => s.ink === i) ? [{color, ...sound}] : []));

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
  const {name, color, sound} = brushes[active];
  if (!sound) panel.hidden = true;
  [...$('brushes').children].forEach((b, i) => {
    if (brushes[i].sound) b.setAttribute('aria-expanded', String(!panel.hidden && i === active));
  });
  if (panel.hidden) return;
  $('waveTitle').textContent = name + ' sound';
  for (const part of ['shape', 'packet'])
    panel.querySelector(`[name=${part}][value=${sound[part]}]`).checked = true;
  const set = (id, value, text) => {
    $(id).value = value; $(id).setAttribute('aria-valuetext', text); $(id + 'Out').textContent = text;
  };
  $('waveDuty').max = maxDuty(sound.shape) * 100;
  set('waveDuty', sound.duty * 100, Math.round(sound.duty * 100) + '%');
  set('waveFreq', Math.log2(sound.freq) * 12, '× ' + sound.freq.toFixed(2));
  set('waveAmp', sound.amp * 100, Math.round(sound.amp * 100) + '%');
  set('wavePackets', sound.packets, String(sound.packets));
  $('waveColor').value = color;
  $('waveRemove').disabled = strokes.some(s => s.ink === active);
  $('waveRemove').title = $('waveRemove').disabled ? 'Delete the lines in this color first' : '';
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
  const steps = Math.ceil(12 * Math.max(1, 2 * sound.packets / cycles));
  for (let c = 0; c < cycles; c++) for (const [a, b, value] of parts) for (let i = 0; i <= steps; i++) {
    const u = (c + a + (b - a) * i / steps) / cycles;
    if (u <= 1) previewPen.lineTo(3 + (pw - 6) * u, mid - (mid - 5) * sound.amp * value(i / steps) * packetGain(sound, u));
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
panel.addEventListener('change', e => {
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

// Press a color made here to use it, and press it again for its settings.
let activeBefore = active;
$('brushes').addEventListener('click', () => { activeBefore = active; }, true);
$('brushes').addEventListener('click', e => {
  if (!e.target.closest('button')) return;
  if (active === activeBefore && panel.hidden && brushes[active].sound) openWave();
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
