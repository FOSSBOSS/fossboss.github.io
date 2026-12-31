'use strict';
const SVG_NS='http://www.w3.org/2000/svg';
function exportSVG(){
  const svg=document.createElementNS(SVG_NS,'svg');
  for(const [k,v] of Object.entries({width:1000,height:600,viewBox:'0 0 1000 600','data-sketchyscore':1,'data-duration':seconds,'data-min-hz':freq(1),'data-max-hz':freq(0)})) svg.setAttribute(k,v);
  for(const s of strokes){
    const e=document.createElementNS(SVG_NS,'polyline');
    const pts=s.points.length===1?[s.points[0],s.points[0]]:s.points;
    for(const [k,v] of Object.entries({points:pts.map(([x,y])=>`${x*1000},${y*600}`).join(' '),stroke:brushes[s.ink].color,'stroke-width':3,'stroke-linecap':'round','stroke-linejoin':'round',fill:'none'})) e.setAttribute(k,v);
    svg.append(e);
  }
  const sounds=writeSounds();if(sounds!=='[]')svg.setAttribute('data-sounds',sounds);
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}));
  const a=document.createElement('a');a.href=url;a.download='score.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const brushPixel = document.createElement('canvas');
brushPixel.width = brushPixel.height = 1;
const brushContext = brushPixel.getContext('2d', {willReadFrequently:true});
function nearestBrush(color) {
  // Let the browser parse hex, named colors and RGB(A) from SVG editors.
  brushContext.fillStyle = brushes[0].color;
  brushContext.fillStyle = color;
  brushContext.clearRect(0, 0, 1, 1);
  brushContext.fillRect(0, 0, 1, 1);
  const rgb = brushContext.getImageData(0, 0, 1, 1).data;
  const distances = brushes.map(({color}) => {
    let sum = 0;
    for (let i = 0; i < 3; i++) {
      const channel = parseInt(color.slice(1 + 2*i, 3 + 2*i), 16);
      sum += (rgb[i] - channel) ** 2;
    }
    return sum;
  });
  return distances.indexOf(Math.min(...distances));
}
function importSVG(text){
  const doc=new DOMParser().parseFromString(text,'image/svg+xml'), root=doc.documentElement;
  if(doc.querySelector('parsererror')||root.localName!=='svg')throw Error('Invalid SVG');
  const box=root.getAttribute('viewBox');
  const [vx,vy,vw,vh]=box?box.trim().split(/[\s,]+/).map(Number):[0,0,parseFloat(root.getAttribute('width'))||1000,parseFloat(root.getAttribute('height'))||600];
  if(![vx,vy,vw,vh].every(Number.isFinite)||vw<=0||vh<=0)throw Error('Invalid SVG dimensions');
  const temp=document.createElementNS(SVG_NS,'svg');
  temp.setAttribute('width',vw);temp.setAttribute('height',vh);temp.setAttribute('viewBox',`${vx} ${vy} ${vw} ${vh}`);
  temp.style.cssText='position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none';
  const entries=[], tags=new Set(['line','polyline','polygon','path','rect','circle','ellipse']);
  const attrs='x y x1 y1 x2 y2 width height rx ry cx cy r points d transform'.split(' ');
  function copy(source,parent,inherit){
    const tag=source.localName, style=source.style;
    if(style?.display==='none'||source.getAttribute('display')==='none')return;
    const colors={stroke:style?.stroke||source.getAttribute('stroke')||inherit.stroke,fill:style?.fill||source.getAttribute('fill')||inherit.fill};
    if(tag!=='g'&&!tags.has(tag))return;
    const e=document.createElementNS(SVG_NS,tag);
    for(const k of tag==='g'?['transform']:attrs)if(source.hasAttribute(k))e.setAttribute(k,source.getAttribute(k));
    parent.append(e);
    if(tag==='g')for(const child of source.children)copy(child,e,colors);
    else entries.push({source,e,colors});
  }
  for(const child of root.children)copy(child,temp,{stroke:root.style?.stroke||root.getAttribute('stroke')||'none',fill:root.style?.fill||root.getAttribute('fill')||'black'});
  const imported=[];document.body.append(temp);
  try{
    const inverse=temp.getCTM().inverse();
    for(const {source,e,colors} of entries){
      const color=colors.stroke!=='none'?colors.stroke:colors.fill;if(color==='none')continue;
      const matrix=inverse.multiply(e.getCTM());
      const norm=(x,y)=>{const p=new DOMPoint(x,y).matrixTransform(matrix);return [clamp((p.x-vx)/vw),clamp((p.y-vy)/vh)];};
      const points=[];
      if(e.localName==='line')points.push(norm(e.x1.baseVal.value,e.y1.baseVal.value),norm(e.x2.baseVal.value,e.y2.baseVal.value));
      else if(e.localName==='polyline'||e.localName==='polygon'){
        for(let i=0;i<e.points.numberOfItems;i++){const p=e.points.getItem(i);points.push(norm(p.x,p.y));}
        if(e.localName==='polygon'&&points.length)points.push([...points[0]]);
      }else{
        const len=e.getTotalLength();if(!Number.isFinite(len))continue;
        const n=Math.min(2000,Math.max(16,Math.ceil(len/Math.max(vw,vh)*1000)));
        for(let i=0;i<=n;i++){const p=e.getPointAtLength(len*i/n);points.push(norm(p.x,p.y));}
      }
      if(points.length&&points.every(p=>p.every(Number.isFinite)))imported.push({color,points});
    }
  }finally{temp.remove();}
  if(!imported.length)throw Error('No supported SVG geometry found');
  finishArrow();if(pointer!==null)finish({pointerId:pointer});
  if(strokes.length||past.length)remember(seconds);
  const sounds=readSounds(root.getAttribute('data-sounds'));addSounds(sounds);
  const phaseBefore=phase();selectedStroke=null;drawing=null;
  // An editor may change the stroke while leaving legacy data-ink untouched.
  strokes=imported.map(({color,points})=>({ink:nearestBrush(color),points}));
  resetPresets(sounds);
  // Fixed-range scores always use the active frequency mapping.
  if (typeof validRange === 'function' && typeof setRange === 'function') {
    const lo = Number(root.getAttribute('data-min-hz')), hi = Number(root.getAttribute('data-max-hz'));
    if (validRange(lo, hi)) setRange(lo, hi);
    else if (!root.hasAttribute('data-min-hz') && !root.hasAttribute('data-max-hz') && root.hasAttribute('data-sketchyscore')) setRange(625, 10000);
  }
  const duration=Number(root.getAttribute('data-duration'));
  if(Number.isInteger(duration)&&duration>=1&&duration<=32){seconds=duration;$('duration').value=duration;$('length').value=duration+' s';}
  if(source)start(phaseBefore);render();
}
$('exportSVG').onclick=exportSVG;
$('importSVG').onclick=()=>$('svgFile').click();
$('svgFile').onchange=async e=>{const file=e.target.files[0];try{if(file){$('error').textContent='';importSVG(await file.text());}}catch(err){$('error').textContent='SVG import failed: '+err.message;}finally{e.target.value='';}};

// Shared scores: ?happy_birthday.svg or ?song=songs/example.svg&play&loop=32
async function playLinkedScore() {
  if (source) return;
  try {
    audio ??= new AudioContext();
    // A blocked resume() may stay pending indefinitely. Let a real click
    // resume suspended contexts through the normal Play handler.
    if (audio.state !== 'running') await new Promise(resolve => setTimeout(resolve, 200));
    if (source) return;
    if (audio.state === 'running') {
      $('play').click();
      return;
    }
  } catch { /* The regular Play handler reports audio errors on retry. */ }
  const prompt = document.createElement('button');
  prompt.type = 'button';
  prompt.className = 'play';
  prompt.textContent = '▶ Click to play';
  prompt.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);white-space:nowrap';
  const dismiss = () => {
    prompt.remove();
    $('play').removeEventListener('click', dismiss);
    document.removeEventListener('pointerdown', outside, true);
  };
  function outside(event) { if (!prompt.contains(event.target)) dismiss(); }
  prompt.onclick = () => { dismiss(); $('play').click(); };
  $('play').addEventListener('click', dismiss);
  document.addEventListener('pointerdown', outside, true);
  $('score').parentElement.append(prompt);
}

async function loadLinkedScore() {
  const params = new URLSearchParams(location.search);
  const bare = [...params].find(([key, value]) => !value && /\.svg$/i.test(key));
  const path = params.get('song') ?? bare?.[0];
  if (path === undefined) return;
  const pending = new AbortController();
  // Never replace an edit or manual file selection while waiting for the network.
  const cancel = () => pending.abort();
  const events = ['pointerdown', 'keydown', 'change'];
  try {
    if (!/^https?:$/.test(location.protocol)) throw Error('Open this link over HTTP or HTTPS.');
    if (!/\.svg$/i.test(path) || /[\\:?#\x00-\x1f]/.test(path) ||
        path.split('/').some(part => !part || part === '.' || part === '..'))
      throw Error('Use a relative SVG path, for example songs/example.svg.');
    const url = new URL(path.split('/').map(encodeURIComponent).join('/'), location.href);
    const loop = params.get('loop');
    if (loop !== null && !/^(?:[1-9]|[12]\d|3[0-2])$/.test(loop))
      throw Error('Loop length must be 1–32 seconds.');
    for (const event of events) document.addEventListener(event, cancel, true);
    const response = await fetch(url, {mode:'same-origin', redirect:'error', signal:pending.signal});
    if (!response.ok) throw Error(path + ' (HTTP ' + response.status + ')');
    const svg = await response.text();
    if (pending.signal.aborted) return;
    importSVG(svg);
    if (loop !== null) {
      $('duration').value = loop;
      $('duration').dispatchEvent(new Event('input'));
    }
    if (params.has('play') && !/^(0|false|off)$/i.test(params.get('play'))) {
      void playLinkedScore();
    }
  } catch (error) {
    if (!pending.signal.aborted) $('error').textContent = 'Could not load linked score. ' + error.message;
  } finally {
    for (const event of events) document.removeEventListener(event, cancel, true);
  }
}
loadLinkedScore();
