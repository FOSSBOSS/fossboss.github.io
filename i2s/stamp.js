'use strict';
const $ = id => document.getElementById(id), defaults = { size: 50, threshold: 128, pixel: .4, height: 6, base: 1, contrast: 100, brightness: 0, noise: 0 };
let source = null, name = 'bear', model = null, timer, version = 0, yaw = -.55, pitch = .65, zoom = 1;
const status = t => $('status').textContent = t;

function settings() {
    return Object.fromEntries(Object.keys(defaults).map(k => [k, +$(k).value]));
}

function labels() {
    $('base').disabled = !$('includeBase').checked;
    for (const [k, v] of Object.entries(settings()))
        $(k + 'Out').textContent = v + (['size', 'pixel', 'height', 'base'].includes(k) ? ' mm' : k === 'contrast' ? '%' : '');
}

function reset() {
    for (const [k, v] of Object.entries(defaults))
        $(k).value = v;
    $('invert').checked = $('mirror').checked = false;
    $('includeBase').checked = true;
    schedule();
}

function load(url, label) {
    const im = new Image();
    const token = ++version;
    im.onload = () => {
        if (token !== version)
            return;
        source = im;
        name = label;
        $('source').textContent = `${label} · ${im.naturalWidth} × ${im.naturalHeight} px`;
        const c = $('original'), s = Math.min(1, 800 / Math.max(im.naturalWidth, im.naturalHeight));
        c.width = Math.max(1, Math.round(im.naturalWidth * s));
        c.height = Math.max(1, Math.round(im.naturalHeight * s));
        const ctx = c.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(im, 0, 0, c.width, c.height);
        schedule();
    };
    im.onerror = () => {
        if (token === version)
            status('Could not decode this image.');
    };
    im.src = url;
}

function example() {
    load(EXAMPLE, 'bear');
}

function schedule() {
    labels();
    clearTimeout(timer);
    if (!source)
        return;
    $('export').disabled = true;
    status('Updating preview…');
    timer = setTimeout(update, 100);
}

function maskFromImage(s) {
    const iw = source.naturalWidth, ih = source.naturalHeight, scale = s.size / Math.max(iw, ih), w = iw * scale, h = ih * scale;
    let nx = Math.max(1, Math.round(w / s.pixel)), ny = Math.max(1, Math.round(h / s.pixel));
    const limit = 450000;
    if (nx * ny > limit) {
        const f = Math.sqrt(limit / (nx * ny));
        nx = Math.max(1, Math.floor(nx * f));
        ny = Math.max(1, Math.floor(ny * f));
    }
    const c = $('binary');
    c.width = nx;
    c.height = ny;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, nx, ny);
    ctx.save();
    if ($('mirror').checked) {
        ctx.translate(nx, 0);
        ctx.scale(-1, 1);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, nx, ny);
    ctx.restore();
    const im = ctx.getImageData(0, 0, nx, ny), d = im.data;
    let gray = new Float32Array(nx * ny);
    for (let i = 0; i < gray.length; i++)
        gray[i] = .299 * d[4 * i] + .587 * d[4 * i + 1] + .114 * d[4 * i + 2];
    if (s.noise) {
        const sum = new Float64Array((nx + 1) * (ny + 1)), stride = nx + 1;
        for (let y = 0; y < ny; y++) {
            let r = 0;
            for (let x = 0; x < nx; x++) {
                r += gray[y * nx + x];
                sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1] + r;
            }
        }
        for (let y = 0; y < ny; y++)
            for (let x = 0; x < nx; x++) {
                const a = Math.max(0, x - s.noise), b = Math.min(nx, x + s.noise + 1), c = Math.max(0, y - s.noise), e = Math.min(ny, y + s.noise + 1);
                gray[y * nx + x] = (sum[e * stride + b] - sum[e * stride + a] - sum[c * stride + b] + sum[c * stride + a]) / ((b - a) * (e - c));
            }
    }
    const mask = new Uint8Array(nx * ny);
    for (let i = 0; i < mask.length; i++) {
        const g = Math.max(0, Math.min(255, (gray[i] - 128) * s.contrast / 100 + 128 + s.brightness));
        mask[i] = Number((g < s.threshold) !== $('invert').checked);
    }
    // Eliminate diagonal-only contact: a zero-width vertical edge is non-manifold.
    let fixes = 0, changed = true;
    while (changed) {
        changed = false;
        for (let y = 0; y < ny - 1; y++)
            for (let x = 0; x < nx - 1; x++) {
                const a = y * nx + x, b = a + 1, c = a + nx, e = c + 1;
                if (mask[a] && mask[e] && !mask[b] && !mask[c]) {
                    mask[b] = 1;
                    fixes++;
                    changed = true;
                }
                else if (mask[b] && mask[c] && !mask[a] && !mask[e]) {
                    mask[a] = 1;
                    fixes++;
                    changed = true;
                }
            }
    }
    for (let i = 0; i < mask.length; i++) {
        const v = mask[i] ? 0 : 255;
        d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = v;
        d[4 * i + 3] = 255;
    }
    ctx.putImageData(im, 0, 0);
    return { mask, nx, ny, w, h, fixes, base: $('includeBase').checked ? s.base : 0, includeBase: $('includeBase').checked, height: s.height };
}

function geometry(m) {
    const { nx, ny, w, h, mask, base, height } = m, dx = w / nx, dy = h / ny, vertices = [], faces = [], ids = new Map();
    const stride = (nx + 1) * (ny + 1);
    function v(x, y, z) {
        const k = z * stride + y * (nx + 1) + x;
        let i = ids.get(k);
        if (i === undefined) {
            i = vertices.length / 3;
            ids.set(k, i);
            vertices.push(x * dx, y * dy, [0, base, base + height][z]);
        }
        return i;
    }
    function quad(a, b, c, d) {
        faces.push(a, b, c, a, c, d);
    }
    function wall(ax, ay, bx, by, lo, hi) {
        quad(v(ax, ay, lo), v(bx, by, lo), v(bx, by, hi), v(ax, ay, hi));
    }
    const get = (x, y) => x >= 0 && x < nx && y >= 0 && y < ny ? mask[(ny - 1 - y) * nx + x] : -1;
    for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
            const high = get(x, y), z = 1 + high;
            if (!m.includeBase && !high)
                continue;
            quad(v(x, y, z), v(x + 1, y, z), v(x + 1, y + 1, z), v(x, y + 1, z));
            quad(v(x, y, 0), v(x, y + 1, 0), v(x + 1, y + 1, 0), v(x + 1, y, 0));
            for (const [xx, yy, ax, ay, bx, by] of [[x, y - 1, x, y, x + 1, y], [x + 1, y, x + 1, y, x + 1, y + 1], [x, y + 1, x + 1, y + 1, x, y + 1], [x - 1, y, x, y + 1, x, y]]) {
                const n = get(xx, yy);
                if (!m.includeBase) {
                    if (n !== 1)
                        wall(ax, ay, bx, by, 0, 2);
                }
                else if (n === -1) {
                    wall(ax, ay, bx, by, 0, 1);
                    if (high)
                        wall(ax, ay, bx, by, 1, 2);
                }
                else if (high && !n)
                    wall(ax, ay, bx, by, 1, 2);
            }
        }
    return { vertices, faces };
}

function update() {
    try {
        const m = maskFromImage(settings());
        model = { ...m, ...geometry(m) };
        $('metrics').textContent = `${m.w.toFixed(2)} × ${m.h.toFixed(2)} × ${(m.base + m.height).toFixed(2)} mm · ${m.nx} × ${m.ny} cells · ${Math.round(model.faces.length / 3).toLocaleString()} triangles · actual pixel ${(m.w / m.nx).toFixed(3)} × ${(m.h / m.ny).toFixed(3)} mm`;
        uploadMesh();
        $('export').disabled = model.faces.length === 0;
        if (!model.faces.length) {
            status('No foreground geometry to export.');
            return;
        }
        status('Ready.' + (m.fixes ? ` ${m.fixes} diagonal contacts reinforced by one pixel.` : '') + (m.nx * m.ny >= 440000 ? ' Resolution capped for browser performance.' : ''));
    }
    catch (e) {
        status(e.message);
        console.error(e);
    }
}

function normal(a, b, c) {
    const u = b.map((v, i) => v - a[i]), v = c.map((v, i) => v - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
    return n.map(x => x / l);
}

function stl(m) {
    const { vertices: v, faces: f } = m, buf = new ArrayBuffer(84 + 50 * f.length / 3), d = new DataView(buf);
    new Uint8Array(buf).set(new TextEncoder().encode('img2stamps binary STL'));
    d.setUint32(80, f.length / 3, true);
    let off = 84;
    for (let i = 0; i < f.length; i += 3) {
        const a = v.slice(3 * f[i], 3 * f[i] + 3), b = v.slice(3 * f[i + 1], 3 * f[i + 1] + 3), c = v.slice(3 * f[i + 2], 3 * f[i + 2] + 3);
        for (const x of [...normal(a, b, c), ...a, ...b, ...c]) {
            d.setFloat32(off, x, true);
            off += 4;
        }
        off += 2;
    }
    return buf;
}

function scad(m) {
    const { vertices: v, faces: f } = m, parts = ['// img2stamps: millimeters\n// Same geometry as STL; may contain multiple solids.\npolyhedron(points=[\n'];
    for (let i = 0; i < v.length; i += 3)
        parts.push(`[${v[i].toFixed(6)},${v[i + 1].toFixed(6)},${v[i + 2].toFixed(6)}]${i + 3 < v.length ? ',' : ''}\n`);
    parts.push('], faces=[\n');
    for (let i = 0; i < f.length; i += 3)
        parts.push(`[${f[i]},${f[i + 2]},${f[i + 1]}]${i + 3 < f.length ? ',' : ''}\n`);
    parts.push('], convexity=10);\n');
    return new Blob(parts, { type: 'text/plain' });
}

function download() {
    if (!model)
        return;
    const fmt = $('format').value, blob = fmt === 'scad' ? scad(model) : new Blob([stl(model)], { type: 'application/octet-stream' }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url;
    a.download = name.replace(/[^a-zA-Z0-9_-]/g, '_') + '_stamp.' + fmt;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const canvas = $('view'), gl = canvas.getContext('webgl', { antialias: true });
let program, buffer, count = 0;

function initGL() {
    if (!gl)
        return;
const shaders = [
    [
        `
        attribute vec3 p;
        attribute vec3 n;
        attribute float baseFace;

        uniform vec2 rot;
        uniform vec3 center;
        uniform vec2 scale;

        varying float isBase;
        varying float light;

        vec3 r(vec3 q) {
            float c = cos(rot.x);
            float s = sin(rot.x);

            q = vec3(
                c * q.x - s * q.y,
                s * q.x + c * q.y,
                q.z
            );

            c = cos(rot.y);
            s = sin(rot.y);

            return vec3(
                q.x,
                c * q.y + s * q.z,
                -s * q.y + c * q.z
            );
        }

        void main() {
            vec3 q = r(p - center);

            gl_Position = vec4(
                q.x * scale.x,
                q.y * scale.y,
                -q.z * scale.y * 0.4,
                1.0
            );

            isBase = baseFace;

            light = 0.35 + 0.65 * max(
                0.0,
                dot(r(n), normalize(vec3(-0.4, 0.6, 1.0)))
            );
        }
        `,
        gl.VERTEX_SHADER
    ],
    [
        `
        precision mediump float;

        varying float light;
        varying float isBase;

        void main() {
            gl_FragColor = vec4(
                mix(
                    vec3(0.62, 0.79, 0.83),
                    vec3(1.0, 1.0, 1.0),
                    isBase
                ) * light,
                1.0
            );
        }
        `,
        gl.FRAGMENT_SHADER
    ]
];
    program = gl.createProgram();
    for (const [src, type] of shaders) {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
            throw Error(gl.getShaderInfoLog(sh));
        gl.attachShader(program, sh);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    buffer = gl.createBuffer();
    gl.enable(gl.DEPTH_TEST);
}

function uploadMesh() {
    if (!gl) {
        draw();
        return;
    }
    const { vertices: v, faces: f } = model, arr = new Float32Array(f.length * 7);
    for (let i = 0; i < f.length; i += 3) {
        const a = v.slice(f[i] * 3, f[i] * 3 + 3), b = v.slice(f[i + 1] * 3, f[i + 1] * 3 + 3), c = v.slice(f[i + 2] * 3, f[i + 2] * 3 + 3), n = normal(a, b, c);
        for (let j = 0; j < 3; j++) {
            arr.set(v.slice(f[i + j] * 3, f[i + j] * 3 + 3), (i + j) * 7);
            arr.set(n, (i + j) * 7 + 3);
            arr[(i + j) * 7 + 6] = model.includeBase && Math.max(a[2], b[2], c[2]) <= model.base ? 1 : 0;
        }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    for (const [key, off] of [['p', 0], ['n', 12], ['baseFace', 24]]) {
        const loc = gl.getAttribLocation(program, key);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, key === 'baseFace' ? 1 : 3, gl.FLOAT, false, 28, off);
    }
    count = f.length;
    draw();
}

function draw() {
    if (!model)
        return;
    if (!gl) {
        drawSoftware();
        return;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(.094, .125, .153, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const m = model, scale = 1.65 * zoom / Math.hypot(m.w, m.h, m.base + m.height);
    gl.uniform2f(gl.getUniformLocation(program, 'rot'), yaw, pitch);
    gl.uniform3f(gl.getUniformLocation(program, 'center'), m.w / 2, m.h / 2, (m.base + m.height) / 2);
    gl.uniform2f(gl.getUniformLocation(program, 'scale'), scale * canvas.height / canvas.width, scale);
    gl.drawArrays(gl.TRIANGLES, 0, count);
}

function drawSoftware() {
    const ctx = canvas.getContext('2d');
    if (!ctx)
        return;
    const m = model, ratio = Math.min(1, 160 / Math.max(m.nx, m.ny)), nx = Math.max(1, Math.round(m.nx * ratio)), ny = Math.max(1, Math.round(m.ny * ratio));
    let g = m;
    if (ratio < 1) {
        const mask = new Uint8Array(nx * ny);
        for (let y = 0; y < ny; y++)
            for (let x = 0; x < nx; x++)
                mask[y * nx + x] = m.mask[Math.floor((y + .5) * m.ny / ny) * m.nx + Math.floor((x + .5) * m.nx / nx)];
        g = geometry({ ...m, nx, ny, mask });
    }
    const { vertices: v, faces: f } = g, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), scale = .82 * canvas.height * zoom / Math.hypot(m.w, m.h, m.base + m.height), pts = [];
    for (let i = 0; i < v.length; i += 3) {
        const x = v[i] - m.w / 2, y = v[i + 1] - m.h / 2, z = v[i + 2] - (m.base + m.height) / 2, a = cy * x - sy * y, b = sy * x + cy * y;
        pts.push([a * scale + canvas.width / 2, canvas.height / 2 - (cp * b + sp * z) * scale, -sp * b + cp * z]);
    }
    const polys = [];
    for (let i = 0; i < f.length; i += 3) {
        const a = pts[f[i]], b = pts[f[i + 1]], c = pts[f[i + 2]], cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (cross >= 0)
            continue;
        const n = normal(v.slice(f[i] * 3, f[i] * 3 + 3), v.slice(f[i + 1] * 3, f[i + 1] * 3 + 3), v.slice(f[i + 2] * 3, f[i + 2] * 3 + 3)), r = sy * n[0] + cy * n[1], light = .35 + .65 * Math.max(0, (-.4 * (cy * n[0] - sy * n[1]) + .6 * (cp * r + sp * n[2]) + (-sp * r + cp * n[2])) / 1.233);
        polys.push([a, b, c, (a[2] + b[2] + c[2]) / 3, light, m.includeBase && Math.max(v[f[i] * 3 + 2], v[f[i + 1] * 3 + 2], v[f[i + 2] * 3 + 2]) <= m.base]);
    }
    polys.sort((a, b) => a[3] - b[3]);
    ctx.fillStyle = '#182027';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const [a, b, c, d, l, white] of polys) {
        ctx.fillStyle = ctx.strokeStyle = `rgb(${Math.round((white ? 255 : 158) * l)},${Math.round((white ? 255 : 201) * l)},${Math.round((white ? 255 : 212) * l)})`;
        ctx.lineWidth = .65;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.lineTo(c[0], c[1]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
    }
}

let drag = null;
canvas.onpointerdown = e => {
    drag = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = e => {
    if (!drag)
        return;
    yaw += (e.clientX - drag[0]) * .01;
    pitch = Math.max(-1.55, Math.min(1.55, pitch + (e.clientY - drag[1]) * .01));
    drag = [e.clientX, e.clientY];
    draw();
};
canvas.onpointerup = canvas.onpointercancel = () => drag = null;
canvas.addEventListener('wheel', e => {
    e.preventDefault();
    zoom = Math.max(.3, Math.min(5, zoom * Math.exp(-e.deltaY * .001)));
    draw();
}, { passive: false });
$('viewReset').onclick = () => {
    yaw = -.55;
    pitch = .65;
    zoom = 1;
    draw();
};
for (const k of [...Object.keys(defaults), 'invert', 'mirror', 'includeBase'])
    $(k).addEventListener('input', schedule);
$('reset').onclick = reset;
$('example').onclick = example;
$('export').onclick = download;
$('file').onchange = e => {
    const f = e.target.files[0];
    if (!f)
        return;
    const reader = new FileReader();
    reader.onload = () => load(reader.result, f.name.replace(/\.[^.]+$/, ''));
    reader.readAsDataURL(f);
};

const EXAMPLE = "data:image/webp;base64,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";

initGL();
labels();
example();
