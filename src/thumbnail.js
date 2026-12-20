// G-code thumbnails: drawn on a <canvas> from the current settings, then
// embedded as base64 comment blocks.
//   PNG  -> "; thumbnail begin WxH LEN"      (Klipper/Mainsail/Fluidd, OctoPrint, Prusa MINI, most screens)
//   QOI  -> "; thumbnail_QOI begin WxH LEN"  (Prusa MK4/MK3.9/XL/Core One)

export const THUMBNAIL_SIZES = [
    {format: 'PNG', w: 16, h: 16},
    {format: 'PNG', w: 32, h: 32},
    {format: 'PNG', w: 220, h: 124},
    {format: 'PNG', w: 300, h: 300},
    {format: 'QOI', w: 16, h: 16},
    {format: 'QOI', w: 313, h: 173},
    {format: 'QOI', w: 440, h: 240},
    {format: 'QOI', w: 480, h: 240},
];

const BG = '#18181B';
const WAVE = '#FB923C';

const FONTS = ['800 58px Inter', '700 15px Inter', '500 24px Inter'];

export async function loadThumbnailFonts() {
    try {
        await Promise.all(FONTS.map((f) => document.fonts.load(f)));
    } catch {
        // fall back to the system sans-serif
    }
}

// --- drawing -------------------------------------------------------------

function circle(ctx, cx, cy, r, fill, stroke, width) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
    }
    if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.stroke();
    }
}

// Spool in a 160x160 box with its top-left at (x, y), drawn `size` px wide.
function spool(ctx, x, y, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 160, size / 160);
    circle(ctx, 80, 80, 76, '#27272A', '#71717A', 4);
    circle(ctx, 80, 80, 62, '#EA580C');
    circle(ctx, 80, 80, 54, null, '#C2410C', 3);
    circle(ctx, 80, 80, 45, null, '#C2410C', 3);
    circle(ctx, 80, 80, 30, '#27272A', '#71717A', 4);
    circle(ctx, 80, 80, 10, BG);
    for (const [hx, hy] of [[80, 57], [80, 103], [57, 80], [103, 80]]) {
        circle(ctx, hx, hy, 5, BG);
    }
    ctx.restore();
}

// Two heat waves in a 44x96 box. `tallFirst` puts the taller wave on the left.
function waves(ctx, x, y, scale, tallFirst = true) {
    const tall = (ox) => {
        ctx.moveTo(ox + 8, 94);
        ctx.bezierCurveTo(ox, 80, ox + 16, 66, ox + 8, 52);
        ctx.bezierCurveTo(ox, 38, ox, 24, ox + 8, 10);
    };
    const short = (ox) => {
        ctx.moveTo(ox + 8, 94);
        ctx.bezierCurveTo(ox, 80, ox + 16, 66, ox + 8, 52);
        ctx.bezierCurveTo(ox, 38, ox, 32, ox + 8, 22);
    };
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = WAVE;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    [[0, tallFirst], [22, !tallFirst]].forEach(([ox, isTall]) => {
        ctx.globalAlpha = isTall ? 1 : 0.6;
        ctx.beginPath();
        (isTall ? tall : short)(ox);
        ctx.stroke();
    });
    ctx.restore();
}

function bed(ctx, w, y) {
    ctx.fillStyle = '#3F3F46';
    ctx.fillRect(0, y, w, 18);
    ctx.fillStyle = '#EA580C';
    ctx.fillRect(0, y, w, 4);
}

function text(ctx, str, x, y, font, color, maxWidth, spacing = '0px') {
    ctx.font = font;
    ctx.fillStyle = color;
    if ('letterSpacing' in ctx) ctx.letterSpacing = spacing;
    ctx.fillText(str, x, y, maxWidth);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

const FONT = (weight, size) => `${weight} ${size}px Inter, system-ui, sans-serif`;

// 440x240 layout: spool left, text right.
function drawWide(ctx, {temp, detail}) {
    spool(ctx, 28, 54, 168);
    waves(ctx, 196, 118, 1);
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    text(ctx, 'DRYING', 236, 50, FONT(700, 15), '#A1A1AA', 190, '2.7px');
    text(ctx, `${temp}°C`, 236, 72, FONT(800, 58), '#FDBA74', 190, '-1.7px');
    text(ctx, detail, 236, 137, FONT(500, 24), '#F4F4F5', 190);
    bed(ctx, 440, 222);
}

// 300x300 layout: text on top, spool on the bed.
function drawSquare(ctx, {temp, detail}) {
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    text(ctx, `${temp}°C`, 150, 18, FONT(800, 56), '#FDBA74', 280, '-1.7px');
    text(ctx, detail, 150, 79, FONT(500, 22), '#F4F4F5', 280);
    waves(ctx, 30, 198, 36 / 44, true);
    waves(ctx, 234, 198, 36 / 44, false);
    spool(ctx, 73, 128, 154);
    bed(ctx, 300, 282);
}

export function drawThumbnail(canvas, info) {
    const {width: w, height: h} = canvas;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);

    if (Math.max(w, h) <= 48) {
        // Icon sizes: the spool alone.
        const size = Math.min(w, h) * 0.94;
        spool(ctx, (w - size) / 2, (h - size) / 2, size);
        return;
    }

    const wide = w / h > 1.25;
    const [bw, bh] = wide ? [440, 240] : [300, 300];
    const scale = Math.min(w / bw, h / bh);

    // Stretch the bed across the full width, then draw the layout centred.
    ctx.save();
    ctx.scale(scale, scale);
    bed(ctx, w / scale, h / scale - 18);
    ctx.restore();

    ctx.save();
    ctx.translate((w - bw * scale) / 2, h - bh * scale);
    ctx.scale(scale, scale);
    (wide ? drawWide : drawSquare)(ctx, info);
    ctx.restore();
}

// --- encoding ------------------------------------------------------------

function encodeQOI(rgba, width, height) {
    const out = new Uint8Array(14 + width * height * 5 + 8);
    let p = 0;
    const u32 = (v) => {
        out[p++] = (v >>> 24) & 0xff;
        out[p++] = (v >>> 16) & 0xff;
        out[p++] = (v >>> 8) & 0xff;
        out[p++] = v & 0xff;
    };
    out.set([0x71, 0x6f, 0x69, 0x66], 0); // "qoif"
    p = 4;
    u32(width);
    u32(height);
    out[p++] = 4; // channels: RGBA
    out[p++] = 0; // colorspace: sRGB with linear alpha

    const index = new Uint32Array(64);
    const signed = (v) => (v << 24) >> 24;
    let [pr, pg, pb, pa] = [0, 0, 0, 255];
    let run = 0;
    const last = rgba.length - 4;

    for (let i = 0; i <= last; i += 4) {
        const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], a = rgba[i + 3];

        if (r === pr && g === pg && b === pb && a === pa) {
            run++;
            if (run === 62 || i === last) {
                out[p++] = 0xc0 | (run - 1);
                run = 0;
            }
            continue;
        }
        if (run > 0) {
            out[p++] = 0xc0 | (run - 1);
            run = 0;
        }

        const hash = (r * 3 + g * 5 + b * 7 + a * 11) % 64;
        const packed = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
        if (index[hash] === packed) {
            out[p++] = hash;
        } else {
            index[hash] = packed;
            if (a === pa) {
                const vr = signed(r - pr), vg = signed(g - pg), vb = signed(b - pb);
                const vgr = vr - vg, vgb = vb - vg;
                if (vr > -3 && vr < 2 && vg > -3 && vg < 2 && vb > -3 && vb < 2) {
                    out[p++] = 0x40 | ((vr + 2) << 4) | ((vg + 2) << 2) | (vb + 2);
                } else if (vgr > -9 && vgr < 8 && vg > -33 && vg < 32 && vgb > -9 && vgb < 8) {
                    out[p++] = 0x80 | (vg + 32);
                    out[p++] = ((vgr + 8) << 4) | (vgb + 8);
                } else {
                    out[p++] = 0xfe;
                    out[p++] = r;
                    out[p++] = g;
                    out[p++] = b;
                }
            } else {
                out[p++] = 0xff;
                out[p++] = r;
                out[p++] = g;
                out[p++] = b;
                out[p++] = a;
            }
        }
        [pr, pg, pb, pa] = [r, g, b, a];
    }

    out.set([0, 0, 0, 0, 0, 0, 0, 1], p);
    return out.subarray(0, p + 8);
}

function toBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
}

// Every thumbnail starts with an opaque background in its top-left corner.
// Anything else means drawing or reading the canvas failed.
const [BG_R, BG_G, BG_B] = [0x18, 0x18, 0x1b];
function hasBackground(rgba) {
    return rgba[0] === BG_R && rgba[1] === BG_G && rgba[2] === BG_B && rgba[3] === 255;
}

function commentBlock(format, w, h, base64) {
    const tag = format === 'QOI' ? 'thumbnail_QOI' : 'thumbnail';
    const lines = [`; ${tag} begin ${w}x${h} ${base64.length}`];
    for (let i = 0; i < base64.length; i += 78) {
        lines.push(`; ${base64.slice(i, i + 78)}`);
    }
    lines.push(`; ${tag} end`, ';');
    return lines;
}

// Returns [{format, w, h, lines}], one comment block per thumbnail size.
export function renderThumbnails(info) {
    const blocks = [];

    for (const {format, w, h} of THUMBNAIL_SIZES) {
        // A fresh canvas per size, kept in software memory: Firefox moves
        // larger canvases to the GPU, and on some GPUs/drivers reading them
        // back returns an empty (fully transparent) image.
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        drawThumbnail(canvas, info);

        const {data} = ctx.getImageData(0, 0, w, h);
        if (!hasBackground(data)) {
            console.warn(`Skipping ${w}x${h} ${format} thumbnail: the browser returned an empty canvas`);
            continue;
        }

        const base64 = format === 'PNG'
            ? canvas.toDataURL('image/png').split(',')[1]
            : toBase64(encodeQOI(data, w, h));
        blocks.push({format, w, h, lines: commentBlock(format, w, h, base64)});
    }
    return blocks;
}
