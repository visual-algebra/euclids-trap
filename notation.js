"use strict";

// Use the same italic serif letters and baseline-relative indices as the
// table headings, while leaving prose and large integer coefficients wrappable.
const Notation = (() => {
  const digits = s => s.replace(/[₋₀-₉]/g,c => c === "₋" ? "−" : "₀₁₂₃₄₅₆₇₈₉".indexOf(c));
  const token = /([a-zA-Z])([₋₀-₉]+)|(\d*)(i√(\d+)|ω|(?<![a-zA-Z])i(?![a-zA-Z]))(?:\/(\d+))?|(\d+)\/(\d+)|\bb(?=q[₀-₉])|\b(?:I|N|s|t|a|b)(?=\s*=|\()/g;
  function write(target,value) {
    const text = String(value);
    target.replaceChildren();
    let offset = 0;
    for (const match of text.matchAll(token)) {
      const [raw,letter,index,scalar,unit,radicand,den,integer,divisor] = match;
      target.append(text.slice(offset,match.index));
      if (radicand || den || divisor) {
        const math = document.createElementNS("http://www.w3.org/1998/Math/MathML","math");
        const coefficient = integer ?? scalar;
        let top = coefficient ? "<mn>" + coefficient + "</mn>" : "";
        if (unit) top += "<mi>" + (radicand ? "i" : unit) + "</mi>";
        if (radicand) top += "<msqrt><mn>" + radicand + "</mn></msqrt>";
        math.innerHTML = den || divisor ? "<mfrac><mrow>" + top + "</mrow><mn>" + (den || divisor) + "</mn></mfrac>" : top;
        target.append(math);
      } else {
        if (scalar) target.append(scalar);
        const variable = document.createElement("i");
        variable.className = "variable";
        variable.textContent = letter || unit || raw;
        if (index) {
          const sub = document.createElement("sub");
          sub.textContent = digits(index);
          variable.append(sub);
        }
        target.append(variable);
      }
      offset = match.index + raw.length;
    }
    target.append(text.slice(offset));
  }
  // Canvas does not support <sub>. Measure and draw the two runs separately.
  function indexed(ctx,name,size) {
    const letter = name[0] + (name.endsWith("′") ? "′" : "");
    const sub = digits(name.slice(1).replace("′",""));
    const font = "italic " + size + "px Baskerville, Georgia, serif";
    const small = Math.round(size*.72) + "px Baskerville, Georgia, serif";
    ctx.font = font;
    const advance = ctx.measureText(letter).width + 1;
    ctx.font = small;
    const width = advance + ctx.measureText(sub).width;
    return {width, draw(x,y,outline=false) {
      const paint = outline ? "strokeText" : "fillText";
      ctx.font = font;
      ctx[paint](letter,x,y);
      ctx.font = small;
      ctx[paint](sub,x+advance,y+size*.24);
    }};
  }
  return {write,indexed};
})();
