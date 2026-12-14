"use strict";

// For integer p > 0, (c − z)(z′ − c′) = 1/p². Subtract exactly in
// the field before converting to Cartesian coordinates for display.
const InversionGeometry = (() => {
  function measure(M, field, z, hit) {
    const vector = (a, b) => {
      const { x, y } = M.cartesian(field, M.subtract(a, b));
      return { length: Math.hypot(x, y), angle: Math.atan2(y, x) };
    };
    const incoming = vector(hit.value, z);
    const outgoing = vector(hit.destination, hit.endCenter);
    // On the negative real axis both ±π represent the same direction.
    if (incoming.angle === Math.PI) outgoing.angle = -Math.PI;
    return { incoming, outgoing, p: Number(hit.value.d) };
  }

  function display(info) {
    const number = x => Number.isFinite(x) ? String(Number(x.toPrecision(5))) : "—";
    const angle = a => {
      const deg = Math.round(a * 1800 / Math.PI) / 10;
      return (deg > 0 ? "+" : "") + String(deg).replace("-", "−") + "°";
    };
    const unit = d => d === 1 ? "1" : "1/" + d;
    const values = info ? [
      number(info.incoming.length), number(info.incoming.length * info.p), angle(info.incoming.angle),
      number(info.outgoing.length), number(info.outgoing.length * info.p), angle(info.outgoing.angle),
    ] : [];
    document.querySelectorAll("#geometry td").forEach((cell, i) => {
      cell.textContent = values[i] ?? "—";
    });
    document.getElementById("geometry-product").textContent = info
      ? "R = " + unit(info.p) + ",     Length product = R² = " + unit(info.p ** 2)
      : "Hover over a playable disk to compare both arrows.";
  }

  function draw(plot, box, hit) {
    const ctx = plot.ctx;
    const screen = z => plot.screen(z, box);
    const { incoming, outgoing } = hit.geometry;
    const start = screen(plot.state.game.point), end = screen(hit.endCenter);
    const red = "#b52e26", blue = "#1558ae";
    ctx.save();
    function guide(tail, vector, color, label) {
      if (!plot.within(tail, box)) return;
      const a = -vector.angle; // canvas y increases downward
      const radius = Math.min(26, vector.length * box.scale * .42);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(tail.x + 53, tail.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (radius < 7 || Math.abs(a) < .02) return;
      ctx.beginPath();
      ctx.arc(tail.x, tail.y, radius, 0, a, a < 0);
      ctx.stroke();
      if (Math.abs(a) * radius < 10) return;
      const x = tail.x + (radius + 11) * Math.cos(a / 2);
      const y = tail.y + (radius + 11) * Math.sin(a / 2);
      ctx.font = "italic 16px Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#fffef9";
      ctx.strokeText(label, x, y);
      ctx.fillStyle = color;
      ctx.fillText(label, x, y);
    }

    function arrow(tail, head, color, width, gap) {
      const dx = head.x - tail.x, dy = head.y - tail.y;
      const length = Math.hypot(dx, dy);
      if (!Number.isFinite(length) || length < 2) return;
      ctx.save();
      ctx.translate(tail.x, tail.y);
      ctx.rotate(Math.atan2(dy, dx));
      const tip = length - Math.min(gap, length * .23);
      const size = Math.min(10, length * .34);
      ctx.lineWidth = width;
      ctx.fillStyle = ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(Math.min(5, length * .15), 0);
      ctx.lineTo(tip - size * .8, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(tip, 0);
      ctx.lineTo(tip - size, size * .5);
      ctx.lineTo(tip - size, -size * .5);
      ctx.fill();
      ctx.restore();
    }

    guide(start, incoming, red, "θ");
    guide(end, outgoing, blue, "−θ");
    // A wider blue shaft keeps both vectors visible on collinear paths.
    arrow(end, screen(hit.destination), blue, 4.5, 7);
    arrow(start, screen(hit.value), red, 2.5, 5);
    ctx.restore();
  }

  return { measure, display, draw };
})();
