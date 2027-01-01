"use strict";

const RingGallery = (() => {
  const el = id => document.getElementById(id);
  const rings = [-1,-2,-3,-7,-11,-19,-43,-67,-163];
  const includes = m => rings.some(value => String(value) === String(m));
  const covers = !!el("ring-switch");
  function url(app) {
    return new URL("../"+app+"/"+(location.protocol === "file:" ? "index.html" : ""),location.href);
  }
  function links(m,original) {
    const related = url(covers ? "euclids-trap" : "ugly-sweater-theorem");
    const beyond = url("beyond-euclid");
    if (includes(m)) {
      related.searchParams.set("m",m);
      // Use the same starting seed as Euclid's trap for this ring.
      beyond.search = new URLSearchParams({m,au:1,av:1,bu:2,bv:0});
      beyond.hash = "compare";
    }
    el("related-link").href = related.href;
    el("beyond-link").href = original || beyond.href;
  }

  function preview(m,extended) {
    const f = covers ? DH.fieldFor(m) : TrapMath.fieldFor(BigInt(m));
    const ps = extended ? DH.denominators(f,DH.minkowskiLimit(f)).map(d=>d.p) : [1];
    const canvas = document.createElement("canvas");
    canvas.width=600; canvas.height=300;
    canvas.setAttribute("aria-hidden","true");
    const ctx = canvas.getContext("2d");
    ctx.translate(300,150);
    ctx.scale(40,-40);
    const markers = [];
    for (const p of ps) {
      const layer = covers && DH.layerFor(f,p,el("filter").checked);
      const disks = new Path2D(), dots = new Path2D();
      const r = 1/p, rows = Math.ceil(4.8*p/f.height)+p;
      for (let j=-rows;j<=rows;j++) {
        if (layer && !DH.hasRow(layer,j)) continue;
        const y = f.height*(j/p-.5);
        if (Math.abs(y)>3.75+r) continue;
        const shift = (f.shift*j)%1;
        for (let i=-Math.ceil(7.5*p)-2;i<=Math.ceil(7.5*p)+2;i++) {
          const x = (i+shift)/p;
          disks.moveTo(x+r,y);
          disks.arc(x,y,r,0,Math.PI*2);
          const dot = p === 1 ? .126 : .066;
          dots.moveTo(x+dot,y);
          dots.arc(x,y,dot,0,Math.PI*2);
        }
      }
      const hue = [0,164,15,225,42,300,190,340][p];
      ctx.fillStyle = 'hsl('+hue+' 42% 43% / .12)';
      ctx.fill(disks);
      ctx.lineWidth=.038;
      ctx.strokeStyle = 'hsl('+hue+' 43% 34% / .78)';
      ctx.stroke(disks);
      markers.push({dots,color:p === 1 ? '#103f34' : 'hsl('+hue+' 56% 32%)'});
    }
    for (const {dots,color} of markers.reverse()) {
      ctx.fillStyle = color;
      ctx.fill(dots);
    }
    return {canvas,ps};
  }

  function setup(current,apply) {
    const dialog = el("ring-gallery"), grid = el("ring-grid");
    const switches = [...dialog.querySelectorAll("#ring-switch button")];
    function render(extended) {
      switches.forEach((button,i)=>button.setAttribute("aria-pressed",String(!!i===extended)));
      grid.replaceChildren();
      for (const m of rings) {
        const button = document.createElement("button");
        const {canvas,ps} = preview(m,extended);
        const label = document.createElement("span");
        label.innerHTML = '<i>R</i><sub>−'+(-m)+'</sub>';
        const detail = document.createElement("small");
        detail.textContent = extended ? "p = "+ps.join(", ") : m < -11 ? "Gaps" : "Full coverage";
        if (m===Number(current())) button.setAttribute("aria-current","true");
        button.append(canvas,label,detail);
        button.onclick = () => {
          dialog.close();
          el("field").value = String(m);
          if (apply) apply(m,extended);
          else el("field").dispatchEvent(new Event("change"));
        };
        grid.append(button);
      }
    }
    switches.forEach((button,i)=>button.onclick=()=>render(!!i));
    el("open-rings").onclick = () => {
      render(false);
      dialog.showModal();
      dialog.scrollTop=0;
    };
  }
  return {setup,links,includes};
})();
