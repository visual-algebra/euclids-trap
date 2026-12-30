"use strict";

const POINT_RADIUS = 5.4;

function niceTickStep(scale) {
  const wanted = 58 / scale;
  const power = 10 ** Math.floor(Math.log10(wanted));
  const units = wanted / power;
  if (units < 1.5) return power;
  if (units < 3.5) return 2 * power;
  if (units < 7.5) return 5 * power;
  return 10 * power;
}

function tickLabel(value, step) {
  if (Math.abs(value) < step * 1e-6) return "0";
  const digits = Math.min(8, Math.max(0, -Math.floor(Math.log10(step))));
  const label = Math.abs(value) >= 1e6 ? value.toExponential(1) : value.toFixed(digits);
  return label.replaceAll("-", "−");
}

function periodInView(rect, periodX, periodY) {
  return {
    width: Math.min(periodX, rect.width), height: Math.min(periodY, rect.height),
    left: periodX <= rect.width ? 0 : rect.left,
    top: periodY <= rect.height ? 0 : rect.top,
  };
}

function fillWithTile(ctx, tile, tileBox, box, rect) {
  const anchorX = box.left + (tileBox.left - rect.left) % tileBox.width;
  const anchorY = box.top + (tileBox.top - rect.top) % tileBox.height;
  tile.pattern.setTransform(new DOMMatrix([
    tileBox.width / tile.image.width, 0, 0, tileBox.height / tile.image.height, anchorX, anchorY,
  ]));
  ctx.fillStyle = tile.pattern;
  ctx.fillRect(box.left, box.top, box.width, box.height);
}

// Coordinates in rect are pixel distances from the lattice origin. Include
// neighboring centers outside the clip so their circles reach the plot edges.
function paintCover(ctx, field, radius, rect) {
  const circles = new Path2D(), centers = new Path2D();
  const lineWidth = Math.min(1.05, radius * 0.13);
  const dot = Math.min(2.6, radius * 0.16);
  const padding = radius + lineWidth;
  const rowStep = radius * field.height;
  const first = Math.ceil((rect.top - padding) / rowStep);
  const last = Math.floor((rect.top + rect.height + padding) / rowStep);
  for (let row = first; row <= last; row++) {
    const offset = (-row * field.shift % 1) * radius;
    const y = (row === 0 ? 0 : row * rowStep) - rect.top;
    const left = Math.ceil((rect.left - padding - offset) / radius);
    const right = Math.floor((rect.left + rect.width + padding - offset) / radius);
    for (let col = left; col <= right; col++) {
      const x = col * radius + offset - rect.left;
      circles.moveTo(x + radius, y);
      circles.arc(x, y, radius, 0, 2 * Math.PI);
      centers.moveTo(x + dot, y);
      centers.arc(x, y, dot, 0, 2 * Math.PI);
    }
  }
  ctx.fillStyle = "rgba(125, 150, 132, .085)";
  ctx.fill(circles);
  ctx.strokeStyle = "#99a99d";
  ctx.lineWidth = lineWidth;
  ctx.stroke(circles);
  ctx.fillStyle = "#586b5e";
  ctx.fill(centers);
}

class TrapPlot {
  constructor(canvas, state, handlers) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.state = state;
    this.handlers = handlers;
    this.pointers = new Map();
    this.positions = new WeakMap();
    this.hover = null;
    this.resetView();
    this.resizeObserver = new ResizeObserver(() => this.invalidate());
    this.resizeObserver.observe(canvas);
    this.bindNavigation();
  }

  animateMove(origin, style, speed) {
    if (style === "step") return;
    const move = this.state.game.moves.at(-1);
    this.flight = { move, origin, curved:style === "curve", start:performance.now(), duration:950/speed };
    this.setHover(null);
    this.invalidate();
  }

  setState(state) {
    if (this.flight && (state.review !== null || state.draft || state.placing ||
        state.game.moves.at(-1) !== this.flight.move)) this.flight = null;
    const newField = state.game.field !== this.state.game.field;
    this.state = state;
    this.setHover(null);
    if (newField) {
      this.tile = null;
      this.positions = new WeakMap();
      this.resetView();
    }
    this.invalidate();
  }

  resetView() {
    const field = this.state.game.field;
    const height = Math.min(field.height, 1e9);
    // Frame rows −1 through +2, with three quarters of a unit beyond each outer center.
    this.view = { x: (1 + field.shift) / 2, y: height / 2, spanY: 3 * height + 1.5, spanX: null };
    this.setHover(null);
    this.invalidate();
  }

  showPoint(value) {
    const box = this.layout();
    const { x, y } = TrapMath.cartesian(this.state.game.field, value);
    if (x >= box.xMin && x <= box.xMax && y >= box.yMin && y <= box.yMax) return;
    if (Math.abs(x) > 1e9 || Math.abs(y) > 1e9) return;
    this.view.x = x;
    this.view.y = y;
    this.invalidate();
  }

  layout() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const leftMargin = w < 520 ? 39 : 45;
    const availableW = Math.max(1, w - leftMargin - 17);
    const availableH = Math.max(1, h - 52);
    const { x, y, spanX, spanY } = this.view;
    const scale = Math.min(availableH / spanY, spanX ? availableW / spanX : Infinity);
    const width = spanX ? spanX * scale : availableW;
    const height = spanY * scale;
    const left = leftMargin + (availableW - width) / 2;
    const top = 20 + (availableH - height) / 2;
    const xMin = x - width / scale / 2;
    const yMax = y + spanY / 2;
    return {
      left, top, width, height, scale,
      right: left + width, bottom: top + height,
      xMin, xMax: x + width / scale / 2, yMin: y - spanY / 2, yMax,
      originX: left - xMin * scale, originY: top + yMax * scale,
    };
  }

  setBounds(xMin, xMax, yMin, yMax) {
    this.setHover(null);
    this.view = { x: (xMin + xMax) / 2, y: (yMin + yMax) / 2, spanX: xMax - xMin, spanY: yMax - yMin };
    this.invalidate();
  }

  invalidate() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  draw() {
    const { canvas, ctx } = this;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr);
    if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr);
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    ctx.fillStyle = "#fcfcf6";
    ctx.fillRect(0, 0, w, h);
    // Follow the moving point with the camera on off-screen jumps.
    // Keep the actual viewport at the target for navigation and undo.
    const target = this.view;
    if (this.flight) {
      const {origin,start,duration} = this.flight;
      const elapsed = Math.max(0, (performance.now()-start)/duration);
      if (elapsed >= 1) this.flight = null;
      else {
        const t = elapsed*elapsed*(3-2*elapsed);
        this.flight.t = t;
        this.view = {...target, x:origin.x+(target.x-origin.x)*t, y:origin.y+(target.y-origin.y)*t};
        this.invalidate();
      }
    }
    const box = this.layout(), step = niceTickStep(box.scale);
    this.view = target;
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.left, box.top, box.width, box.height);
    ctx.clip();
    this.grid(box, step / 4, "#eeefe7", 0.65);
    this.grid(box, step, "#dce2d7", 0.9);
    this.drawCover(box, dpr);
    ctx.beginPath();
    ctx.moveTo(box.originX, box.top);
    ctx.lineTo(box.originX, box.bottom);
    ctx.moveTo(box.left, box.originY);
    ctx.lineTo(box.right, box.originY);
    ctx.strokeStyle = "#919f91";
    ctx.lineWidth = 1;
    ctx.stroke();
    for (const u of [-1n, 1n]) {
      this.disk(TrapMath.element(u), box, "#b08a50", "rgba(224, 181, 94, .15)", 1.35);
    }
    this.disk(TrapMath.element(0n), box, "#b83e39", "rgba(196, 78, 66, .105)", 2.4);
    this.drawMoves(box);
    ctx.restore();
    this.drawLabels(box, step);
  }

  drawCover(box, dpr) {
    const f = this.state.game.field, radius = box.scale;
    const rect = { left: box.left - box.originX, top: box.top - box.originY, width: box.width, height: box.height };
    const count = (box.width / radius + 4) * (box.height / (f.height * radius) + 4);
    const ctx = this.ctx;
    if (count < 1100 && radius >= 1) {
      ctx.save();
      ctx.translate(box.left, box.top);
      paintCover(ctx, f, radius, rect);
      ctx.restore();
      return;
    }
    // At distant zoom levels rasterize a single period, as in the arrangements
    // explorer. A staggered lattice repeats vertically after two rows.
    const period = periodInView(rect, radius, (f.shift ? 2 : 1) * f.height * radius);
    const key = [radius, period.left, period.top, period.width, period.height, dpr].join("/");
    if (this.tile?.key !== key) {
      const image = document.createElement("canvas");
      image.width = Math.max(6, Math.ceil(period.width * dpr));
      image.height = Math.max(6, Math.ceil(period.height * dpr));
      const local = image.getContext("2d");
      local.scale(image.width / period.width, image.height / period.height);
      paintCover(local, f, radius, period);
      this.tile = { key, image, pattern: ctx.createPattern(image, "repeat") };
    }
    fillWithTile(ctx, this.tile, period, box, rect);
  }

  screen(z, box) {
    let p = this.positions.get(z);
    if (!p) {
      p = TrapMath.cartesian(this.state.game.field, z);
      this.positions.set(z, p);
    }
    return { x: box.left + (p.x - box.xMin) * box.scale, y: box.top + (box.yMax - p.y) * box.scale };
  }

  within(p, box, margin = 0) {
    return p.x >= box.left - margin && p.x <= box.right + margin &&
      p.y >= box.top - margin && p.y <= box.bottom + margin;
  }

  disk(z, box, stroke, fill, width, dashed = false) {
    const ctx = this.ctx, p = this.screen(z, box), r = box.scale;
    if (!this.within(p, box, r + 4)) return;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.min(width, r * 0.2);
    ctx.setLineDash(dashed ? [5, 4] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.min(3.4, r * 0.15), 0, 2 * Math.PI);
    ctx.fillStyle = stroke;
    ctx.fill();
  }

  arrow(move, box) {
    const from = this.screen(move.before, box), to = this.screen(move.after, box);
    const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy);
    // At this scale the endpoint dots already overlap.
    if (!Number.isFinite(length) || length <= 13) return;
    const ux = dx / length, uy = dy / length;
    const tipX = to.x - 7 * ux, tipY = to.y - 7 * uy;
    const head = Math.min(7, (length - 12) * 0.6);
    const ctx = this.ctx;
    ctx.strokeStyle = "#80514a";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(from.x + 5 * ux, from.y + 5 * uy);
    ctx.lineTo(tipX, tipY);
    ctx.moveTo(tipX - head * ux - head * 0.48 * uy, tipY - head * uy + head * 0.48 * ux);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tipX - head * ux + head * 0.48 * uy, tipY - head * uy - head * 0.48 * ux);
    ctx.stroke();
  }

  drawDestination(z, box) {
    const ctx = this.ctx, { game } = this.state;
    const from = this.screen(game.point, box), dest = this.screen(z, box);
    const dx = dest.x - from.x, dy = dest.y - from.y;
    const length = Math.hypot(dx, dy);
    if (!Number.isFinite(length)) return;
    const color = "#7431bb";
    const visible = this.within(dest, box);
    ctx.save();
    // Curve over nearby center markers. Clip a distant destination to an
    // arrow at the edge, keeping the actual coordinates in the readout.
    if (!this.state.geometry && length > 1 && this.within(from, box)) {
      const ux = dx / length, uy = dy / length;
      const edgeX = ux ? ((ux > 0 ? box.right : box.left) - from.x) / ux : Infinity;
      const edgeY = uy ? ((uy > 0 ? box.bottom : box.top) - from.y) / uy : Infinity;
      const distance = visible ? length : Math.min(edgeX, edgeY);
      const toX = from.x + distance * ux, toY = from.y + distance * uy;
      const bend = (ux < 0 ? -1 : 1) * Math.min(48, Math.max(30, distance * .42));
      const cx = (from.x + toX) / 2 + uy * bend;
      const cy = (from.y + toY) / 2 - ux * bend;
      const angle = Math.atan2(toY - cy, toX - cx);
      const tipX = toX - (visible ? POINT_RADIUS + 1 : 3) * Math.cos(angle);
      const tipY = toY - (visible ? POINT_RADIUS + 1 : 3) * Math.sin(angle);
      ctx.beginPath();
      const startAngle = Math.atan2(cy - from.y, cx - from.x);
      ctx.moveTo(from.x + 7 * Math.cos(startAngle), from.y + 7 * Math.sin(startAngle));
      ctx.quadraticCurveTo(cx, cy, tipX, tipY);
      ctx.lineJoin = "round";
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#fffef9";
      ctx.stroke();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      for (const offset of [-.46, .46]) {
        ctx.lineTo(tipX - 10 * Math.cos(angle + offset), tipY - 10 * Math.sin(angle + offset));
      }
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    if (visible) {
      ctx.shadowColor = "#9239ed";
      ctx.shadowBlur = 6;
      this.drawDot({ p: dest, radius: POINT_RADIUS, color, opacity: 1, hollow: length < 10 });
      ctx.shadowBlur = 0;
      this.drawLabel({ p: dest, name: "z" + TrapMath.sub(game.moves.length + 1),
        color, below: true, opacity: 1 }, box);
    }
    ctx.restore();
  }

  drawDot({ p, radius, color, hollow, opacity }) {
    const ctx = this.ctx;
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, 2 * Math.PI);
    ctx.fillStyle = hollow ? "#fffef9" : color;
    ctx.fill();
    ctx.strokeStyle = hollow ? color : "#fffef9";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  drawLabel({ p, name, color, below, opacity }, box) {
    const ctx = this.ctx;
    ctx.globalAlpha = 1;
    ctx.font = "italic 18px Baskerville, Georgia, serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    const label = Notation.indexed(ctx,name,18);
    const width = label.width;
    // Keep the current label clear of the incoming angle and its arc.
    const current = this.hover?.geometry && name === "z" + TrapMath.sub(this.state.game.moves.length);
    const left = current && p.x - width - 8 > box.left;
    if (current) below = this.hover.geometry.incoming.angle > 0;
    const x = !left && p.x + 8 + width < box.right ? p.x + 8 : p.x - width - 8;
    const y = Math.max(box.top + 16, Math.min(box.bottom - 2, p.y + (below ? 18 : -8)));
    ctx.lineWidth = 3.3;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#fcfcf6";
    label.draw(x,y,true);
    ctx.fillStyle = color;
    ctx.globalAlpha = opacity;
    label.draw(x,y);
  }

  drawMoves(box) {
    const { game, review, draft } = this.state, { moves } = game;
    const ctx = this.ctx, focus = review ?? moves.length - 1, active = moves[focus];
    const point = index => index === 0 ? game.seed : moves[index - 1].after;
    const marks = [];
    const mark = (z, box, name, color, radius, below = false, hollow = false) => {
      const p = this.screen(z, box);
      if (this.within(p, box, 12)) marks.push({ p, name, color, radius, below, hollow, opacity: ctx.globalAlpha });
    };
    const opacity = i => this.state.fadeMoves ? Math.max(.10, .45 * .71 ** Math.abs(focus - i)) : 1;
    const end = moves.length;
    const result = focus + 1;
    const seen = new Set(active ? [active.q.u + "/" + active.q.v] : []);
    // Repeated choices share a circle. Paint its most recent past occurrence
    // once, so repeated moves do not turn a faded circle opaque.
    for (let i = moves.length - 1; i >= 0; i--) {
      const q = moves[i].q, key = q.u + "/" + q.v;
      if (i === focus || seen.has(key)) continue;
      seen.add(key);
      ctx.globalAlpha = opacity(i);
      this.disk(q, box, "#2a5642", null, 1.6);
      mark(q, box, "q" + TrapMath.sub(i), "#315b48", 3.2, true);
    }
    ctx.globalAlpha = 1;
    if (active) {
      this.disk(active.q, box, "#234e3d", "rgba(71, 116, 81, .07)", 2.2, TrapMath.exceptional(active.q));
      mark(active.q, box, "q" + TrapMath.sub(focus), "#214b39", 3.5, true);
    }
    const hover = this.flight ? null : this.hover;
    if (hover?.kind === "quotient") {
      if (hover.geometry) {
        this.disk(hover.value, box, "#b6332a", "rgba(211,67,58,.12)", 3.2);
        this.disk(hover.endCenter, box, "#326ab6", "rgba(44,102,180,.09)", 2, true);
      }
      const color = hover.blocked ? "#986d35" : "#204a39";
      if (!hover.geometry) this.disk(hover.value, box, color, "rgba(62, 99, 67, .055)", 2.2, true);
      mark(hover.value, box, "q" + TrapMath.sub(moves.length), color, 3.4, true);
    }
    for (let i = 0; i <= end; i++) {
      if (i === result || (active && i === focus)) continue;
      ctx.globalAlpha = this.state.fadeMoves ? Math.max(.16, .48 * .75 ** Math.abs(result - i)) : 1;
      mark(point(i), box, "z" + TrapMath.sub(i), "#9c5148", 3.3);
    }
    ctx.globalAlpha = 1;
    if (active?.after) mark(active.before, box, "z" + TrapMath.sub(focus), "#a6463d", 4, false, true);
    if (!this.flight) mark(point(result), box, "z" + TrapMath.sub(result), "#b53630", POINT_RADIUS);
    const preview = hover?.kind === "seed" ? hover.value : draft;
    if (preview) mark(preview, box, "z₀′", "#9c5f2d", 4.5, true, true);
    if (this.state.showArrows) {
      moves.forEach((move, i) => {
        if (i === focus) return;
        ctx.globalAlpha = opacity(i);
        this.arrow(move, box);
      });
      ctx.globalAlpha = 1;
      if (active && !this.flight) this.arrow(active, box);
    }
    if (hover?.geometry) InversionGeometry.draw(this, box, hover);
    for (const item of marks) this.drawDot(item);
    for (const item of marks) this.drawLabel(item, box);
    if (this.flight) this.drawTransit(this.flight, box);
    if (hover?.destination) this.drawDestination(hover.destination, box);
    ctx.globalAlpha = 1;
  }

  drawTransit({move, curved, t}, box) {
    const ctx = this.ctx;
    const a = this.screen(move.before, box), b = this.screen(move.after, box);
    const dx = b.x-a.x, dy = b.y-a.y, length = Math.hypot(dx,dy);
    if (!Number.isFinite(length) || !length) return;
    // Bend toward the interior. Clamp the control point so the entire
    // quadratic Bézier stays within the common viewport of the replay.
    const mx = (a.x+b.x)/2, my = (a.y+b.y)/2;
    const side = dx*(box.top+box.height/2-my) - dy*(box.left+box.width/2-mx);
    const bend = curved ? Math.min(.36,75/length) * (side < 0 ? -1 : 1) : 0;
    const cx = Math.max(box.left,Math.min(box.right,mx-dy*bend));
    const cy = Math.max(box.top,Math.min(box.bottom,my+dx*bend));
    // Split the path exactly at t to join the solid trail and dotted guide.
    const u = 1-t;
    const lx = u*a.x+t*cx, ly = u*a.y+t*cy;
    const rx = u*cx+t*b.x, ry = u*cy+t*b.y;
    const p = {x:u*lx+t*rx,y:u*ly+t*ry};
    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = "#6243a6";
    ctx.lineWidth = 1.8;
    ctx.setLineDash([3,5]);
    ctx.beginPath();
    ctx.moveTo(p.x,p.y);
    ctx.quadraticCurveTo(rx,ry,b.x,b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(a.x,a.y);
    ctx.quadraticCurveTo(lx,ly,p.x,p.y);
    ctx.stroke();
    this.drawDot({p,radius:13,color:"#6545af",opacity:.18});
    this.drawDot({p,radius:6.5,color:"#5225a2",opacity:1});
    ctx.restore();
  }

  grid(box, step, color, width) {
    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = Math.ceil(box.xMin / step); i <= Math.floor(box.xMax / step); i++) {
      const x = box.left + (i * step - box.xMin) * box.scale;
      ctx.moveTo(x, box.top);
      ctx.lineTo(x, box.bottom);
    }
    for (let i = Math.ceil(box.yMin / step); i <= Math.floor(box.yMax / step); i++) {
      const y = box.top + (box.yMax - i * step) * box.scale;
      ctx.moveTo(box.left, y);
      ctx.lineTo(box.right, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  drawLabels(box, step) {
    const ctx = this.ctx;
    ctx.fillStyle = "#56655b";
    ctx.font = '11px "IBM Plex Mono", Menlo, Consolas, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = Math.ceil(box.xMin / step); i <= Math.floor(box.xMax / step); i++) {
      const x = box.left + (i * step - box.xMin) * box.scale;
      if (x <= box.right - 12) ctx.fillText(tickLabel(i * step, step), x, box.bottom + 15);
    }
    ctx.textAlign = "right";
    for (let i = Math.ceil(box.yMin / step); i <= Math.floor(box.yMax / step); i++) {
      const y = box.top + (box.yMax - i * step) * box.scale;
      ctx.fillText(tickLabel(i * step, step), box.left - 7, y);
    }
    ctx.font = "italic 14px Georgia, serif";
    ctx.fillText("Re", box.right + 3, box.bottom + 15);
    ctx.fillText("Im", box.left - 5, box.top - 10);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  zoom(factor, anchor) {
    this.setHover(null);
    const box = this.layout();
    const view = this.view;
    const width = box.xMax - box.xMin;
    const smallerSpan = Math.min(width, view.spanY);
    const largerSpan = Math.max(width, view.spanY);
    const maxSpan = Math.max(1e4, this.state.game.field.height * 8, largerSpan);
    const ratio = Math.max(0.0001 / smallerSpan, Math.min(maxSpan / largerSpan, 1 / factor));
    const x = anchor ? box.xMin + (anchor.x - box.left) / box.scale : view.x;
    const y = anchor ? box.yMax - (anchor.y - box.top) / box.scale : view.y;
    view.x = this.clampCoordinate(x + (view.x - x) * ratio);
    view.y = this.clampCoordinate(y + (view.y - y) * ratio);
    view.spanY *= ratio;
    if (view.spanX) view.spanX *= ratio;
    this.invalidate();
  }

  pan(dx, dy) {
    this.setHover(null);
    const scale = this.layout().scale;
    this.view.x = this.clampCoordinate(this.view.x - dx / scale);
    this.view.y = this.clampCoordinate(this.view.y + dy / scale);
    this.invalidate();
  }

  clampCoordinate(value) {
    return Math.max(-1e9, Math.min(1e9, value));
  }

  hit(p, hovering = false) {
    const box = this.layout();
    if (!this.within(p, box)) return null;
    const { game, placing, canPlay, allowExceptional } = this.state;
    const f = game.field;
    const x = box.xMin + (p.x - box.left) / box.scale;
    const y = box.yMax - (p.y - box.top) / box.scale;
    if (placing) return { kind: "seed", label: "z₀′", value: TrapMath.seedAt(f, x, y, box.scale) };
    let disk = null;
    if (canPlay) {
      const row = Math.floor(y / f.height);
      const target = Math.min(19, Math.max(6, box.scale * 0.32));
      // Extend hover to the disk interior without changing click targets.
      let nearest = hovering && this.state.preview ? Math.max(target, box.scale) : target;
      for (let b = row; b <= row + 1; b++) {
        const a = Math.round(x - f.shift * b);
        const dy = y - (b === 0 ? 0 : b * f.height);
        const distance = Math.hypot(x - a - f.shift * b, dy) * box.scale;
        if (distance > nearest) continue;
        nearest = distance;
        const value = TrapMath.element(BigInt(a), BigInt(b));
        disk = { kind: "quotient", interior: distance > target, label: "q" + TrapMath.sub(game.moves.length), value,
          blocked: TrapMath.exceptional(value) && !allowExceptional };
      }
      if (disk && !disk.interior) return disk;
    }
    for (let i = game.moves.length; i >= 0; i--) {
      const value = i === 0 ? game.seed : game.moves[i - 1].after;
      if (!value) continue;
      const spot = this.screen(value, box);
      if (Math.hypot(p.x - spot.x, p.y - spot.y) <= 10) {
        return { kind: "point", label: "z" + TrapMath.sub(i), value };
      }
    }
    return disk;
  }

  setHover(hit) {
    if (this.flight) hit = null;
    this.canvas.dataset.cursor = this.state.placing ? "pick" : hit && !hit.interior ? "choose" : "";
    if (hit === this.hover || (hit && this.hover && hit.kind === this.hover.kind &&
        hit.label === this.hover.label && TrapMath.equal(hit.value, this.hover.value))) return;
    const { game, preview, canPlay, allowExceptional } = this.state;
    if (preview && canPlay && hit?.kind === "quotient" && !hit.blocked) {
      hit.endCenter = TrapMath.element(0n);
      hit.destination = game.preview(hit.value, allowExceptional).after;
      const box = this.layout();
      hit.offscreen = !this.within(this.screen(hit.destination, box), box);
    }
    if (this.state.geometry && hit?.destination) {
      hit.geometry = InversionGeometry.measure(TrapMath, game.field, game.point, hit);
    }
    this.hover = hit;
    this.handlers.hover(hit);
    this.invalidate();
  }

  bindNavigation() {
    const canvas = this.canvas;
    for (const type of ["pointerdown","wheel","keydown"]) {
      canvas.addEventListener(type, () => {
        if (this.flight) { this.flight = null; this.invalidate(); }
      }, {passive:true});
    }
    const position = event => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    canvas.addEventListener("wheel", event => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
      const delta = Math.max(-200, Math.min(200, event.deltaY * unit));
      this.zoom(Math.exp(-delta * (event.ctrlKey ? 0.012 : 0.0025)), position(event));
    }, { passive: false });
    canvas.addEventListener("pointerdown", event => {
      if (event.button !== 0 || this.pointers.size >= 2) return;
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(event.pointerId);
      const pos = position(event);
      const pointer = { pos, start: pos, dragged: this.pointers.size > 0 };
      for (const other of this.pointers.values()) other.dragged = true;
      this.pointers.set(event.pointerId, pointer);
    });
    canvas.addEventListener("pointermove", event => {
      const next = position(event), pointer = this.pointers.get(event.pointerId);
      if (!pointer) {
        if (!this.pointers.size && event.pointerType !== "touch") this.setHover(this.hit(next, true));
        return;
      }
      const other = [...this.pointers.values()].find(item => item !== pointer);
      const previous = pointer.pos;
      if (!pointer.dragged && Math.hypot(next.x - pointer.start.x, next.y - pointer.start.y) < 5) return;
      pointer.dragged = true;
      pointer.pos = next;
      if (!other) {
        this.pan(next.x - previous.x, next.y - previous.y);
      } else {
        const peer = other.pos;
        const before = Math.hypot(previous.x - peer.x, previous.y - peer.y);
        const after = Math.hypot(next.x - peer.x, next.y - peer.y);
        if (before < 1 || after < 1) return;
        this.zoom(after / before, { x: (previous.x + peer.x) / 2, y: (previous.y + peer.y) / 2 });
        this.pan((next.x - previous.x) / 2, (next.y - previous.y) / 2);
      }
      canvas.dataset.cursor = "drag";
    });
    canvas.addEventListener("pointerup", event => {
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      this.pointers.delete(event.pointerId);
      const p = position(event);
      if (!pointer.dragged && Math.hypot(p.x - pointer.start.x, p.y - pointer.start.y) < 5) {
        const hit = this.hit(p);
        this.setHover(hit);
        this.handlers.pick(hit);
      } else this.setHover(null);
    });
    const cancel = event => { this.pointers.delete(event.pointerId); this.setHover(null); };
    canvas.addEventListener("pointercancel", cancel);
    canvas.addEventListener("lostpointercapture", event => {
      if (this.pointers.has(event.pointerId)) cancel(event);
    });
    canvas.addEventListener("pointerleave", () => this.setHover(null));
    canvas.addEventListener("keydown", event => {
      const moves = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] };
      if (moves[event.key]) this.pan(...moves[event.key]);
      else if (["+", "="].includes(event.key)) this.zoom(1.4);
      else if (event.key === "-") this.zoom(1 / 1.4);
      else if (event.key === "Home") this.resetView();
      else if (event.key === "Enter" && this.state.canPlay) this.handlers.enter();
      else return;
      event.preventDefault();
    });
  }

}
