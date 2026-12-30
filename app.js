"use strict";

(() => {
  const M = TrapMath;
  const el = id => document.getElementById(id);
  const motion = el("game-motion"), speed = el("game-speed");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) motion.value = "step";
  const incoming = SeedLink.read(M);
  const initialField = incoming?.field ?? M.fieldFor(-19n);
  let game = new M.Game(initialField, incoming?.seed ?? M.defaultSeed(initialField), incoming);
  let output = "lattice", review = null, placing = false, edit = null;
  let fieldRequest = 0;

  const positionNames = { gap: "In a gap", boundary: "On the cover boundary", inside: "Inside a unit disk", lattice: "Lattice point" };
  const diskDescriptions = { inside: "inside the central disk", outside: "outside the central disk", boundary: "on the unit circle" };
  const qName = index => "q" + M.sub(index);
  const zName = index => "z" + M.sub(index);
  const rName = index => index === -2 ? "a" : index === -1 ? "b" : "r" + M.sub(index);
  const fmt = value => M.format(value, game.field, output);

  const previewMode = () => document.querySelector('input[name="preview"]:checked').value;

  function boardState() {
    return { game, review, placing, draft: edit?.value ?? null,
      preview: previewMode() !== "none", geometry: previewMode() === "geometry", fadeMoves: el("fade-moves").checked, showArrows: el("show-arrows").checked,
      allowExceptional: el("allow-exceptional").checked,
      canPlay: !game.finished && !placing && !edit && review === null };
  }

  const plot = new TrapPlot(el("plane"), boardState(), {
    pick: onPlotPick, hover: showHover, enter: turnAction,
  });

  function showHover(hit) {
    if (!el("geometry").hidden) InversionGeometry.display(hit?.geometry);
    el("quotient-key").hidden = !game.moves.length && hit?.kind !== "quotient";
    el("plot-readout").hidden = !hit;
    if (!hit) return;
    setNotation(el("readout-value"), hit.label + " = " + fmt(hit.value));
    const next = el("readout-next");
    next.hidden = !hit.destination;
    if (hit.destination) {
      setNotation(next, zName(game.moves.length + 1) + " = " + fmt(hit.destination) +
        (hit.offscreen ? " (outside view)" : ""));
    }
    el("readout-decimal").textContent = hit.blocked ? "Enable “Allow 0, ±1” to play." :
      output === "cartesian" ? M.approximate(game.field, hit.value) : "";
  }

  function setInputs(z) {
    el("seed-u").value = M.fractionText(z.u, z.d);
    el("seed-v").value = M.fractionText(z.v, z.d);
  }

  function readSeed() {
    try {
      const value = M.parseCoordinates(el("seed-u").value, el("seed-v").value);
      edit = M.equal(value, game.seed) ? null : { value };
    } catch (error) {
      edit = { error: error.message };
    }
    review = null;
    placing = false;
    refreshBoard();
    renderHistory();
  }

  function refreshBoard() {
    el("geometry").hidden = previewMode() !== "geometry";
    const f = game.field;
    const root = f.m === -1n ? "<mi>i</mi>" : "<msqrt><mrow><mo>−</mo><mn>" + (-f.m) + "</mn></mrow></msqrt>";
    const omega = f.trace ? "<mfrac><mrow><mn>1</mn><mo>+</mo>" + root + "</mrow><mn>2</mn></mfrac>" : root;
    el("basis").innerHTML = `<math displaystyle="true"><msub><mi>R</mi><mn>−${-f.m}</mn></msub><mo>=</mo><mi>ℤ</mi><mo>+</mo><mi>ℤ</mi><mi>ω</mi><mo>,</mo><mspace width="1.1em"/><mi>ω</mi><mo>=</mo>${omega}</math>`;
    const escape = el("escape-link");
    const supported = SeedLink.supported(f.m);
    el("escape-note").hidden = supported;
    escape.hidden = !supported || !!edit || placing;
    escape.textContent = [-19n,-43n,-67n,-163n].includes(f.m)
      ? "Escape the trap with smaller disks ↗" : "Compare this seed in Beyond Euclid ↗";
    if (supported) escape.href = SeedLink.href("beyond-euclid",game);
    el("apply-seed").disabled = placing || !!edit?.error || (!edit && !game.moves.length);
    el("apply-seed").textContent = !edit && game.moves.length ? "Restart" : "Apply";
    el("seed-error").textContent = edit?.error ?? "";
    el("seed-position").textContent = edit?.error ? "" :
      positionNames[edit ? M.coverPosition(f, edit.value) : game.seedPosition];
    el("seed-position").hidden = !!edit?.error;
    el("place-seed").setAttribute("aria-pressed", String(placing));
    el("place-label").textContent = placing ? "Cancel pick" : "Pick on plot";
    el("undo").disabled = !game.moves.length || placing || !!edit || review !== null;
    el("quotient-key").hidden = !game.moves.length;
    el("plane").setAttribute("aria-label", "Complex plane for m = " + String(f.m).replace("-", "−") +
      ". " + game.moves.length + (game.moves.length === 1 ? " move." : " moves."));
    plot.setState(boardState());
    renderTurn();
  }

  function displayTurn(symbol, title, detail, action) {
    el("turn-symbol").textContent = symbol;
    el("turn-title").textContent = title;
    setNotation(el("turn-detail"), detail);
    el("turn-action").textContent = action;
  }

  function renderTurn() {
    const k = game.moves.length;
    const note = el("trap-note");
    note.hidden = k < 2 || game.seedPosition !== "gap" || review !== null || placing || !!edit ||
      game.moves.some(move => M.exceptional(move.q));
    if (note.hidden) note.open = false;
    if (placing) {
      displayTurn("z₀", "Place the seed", "Click the plot to fill the two lattice coordinates, then choose Apply.", "Cancel pick");
    } else if (edit) {
      displayTurn("z₀", "Edit the starting point", "Apply the seed coordinates to start a new run.", "Cancel edit");
    } else if (review !== null) {
      const move = game.moves[review];
      displayTurn(move ? qName(review) : "z₀", move ? "Viewing move " + (review + 1) : "Viewing the seed",
        move ? qName(review) + " = " + fmt(move.q) + " took " + zName(review) + " to " + zName(review + 1) + "." :
          "The initial point lies at " + fmt(game.seed) + ".", "Back to play");
    } else if (game.finished) {
      displayTurn(zName(k), "Quadratic integer reached", zName(k) + " = " + fmt(game.point) +
        (k ? ". Game complete in " + k + (k === 1 ? " move." : " moves.") : ". Your seed is already a lattice point."),
        k ? "Undo move" : "Pick a new seed");
    } else if (!k) {
      displayTurn("q₀", "Choose a quotient", "Click a lattice center to make your first move.", "Enter quotient");
    } else {
      const where = diskDescriptions[M.diskPosition(game.field, game.point)];
      displayTurn(qName(k), "Choose the next quotient", zName(k) + " lies " + where + ". Choose a center for " + qName(k) + ".", "Enter quotient");
    }
  }

  // Keep prose and operators wrappable. Typeset each fractional or radical
  // term from the exact formatter as a native MathML expression.
  function setNotation(target, text) {
    target.replaceChildren();
    const terms = /(\d*)(i√(\d+)|ω|i)(?:\/(\d+))?|(\d+)\/(\d+)/g;
    let offset = 0;
    for (const match of text.matchAll(terms)) {
      const [, scalar, unit, radicand, unitDenominator, integer, integerDenominator] = match;
      const coefficient = integer ?? scalar;
      const denominator = integerDenominator ?? unitDenominator;
      if (!radicand && !denominator) continue;
      target.append(text.slice(offset, match.index));
      const math = document.createElementNS("http://www.w3.org/1998/Math/MathML", "math");
      let numerator = coefficient ? "<mn>" + coefficient + "</mn>" : "";
      if (unit) numerator += "<mi>" + (radicand ? "i" : unit) + "</mi>";
      if (radicand) numerator += "<msqrt><mn>" + radicand + "</mn></msqrt>";
      math.innerHTML = denominator ? "<mfrac><mrow>" + numerator + "</mrow><mn>" + denominator + "</mn></mfrac>" : numerator;
      target.append(math);
      offset = match.index + match[0].length;
    }
    target.append(text.slice(offset));
  }

  function appendText(parent, className, text) {
    const span = document.createElement("span");
    span.className = className;
    if (className === "entry-math") setNotation(span, text);
    else span.textContent = text;
    parent.append(span);
  }

  function appendValue(row, name, value) {
    appendText(row, "entry-math", name + " = " + fmt(value));
    if (output === "cartesian") {
      const approx = M.approximate(game.field, value);
      if (approx) appendText(row, "entry-approx", approx);
    }
  }

  function renderHistory(scrollToLast = false) {
    const list = el("history-list");
    const scroll = list.scrollTop, focused = document.activeElement?.closest(".history-row")?.dataset.move;
    const atEnd = list.scrollHeight - list.clientHeight - scroll <= 2;
    const q = el("show-q").checked, z = el("show-z").checked, divisions = el("show-division").checked;
    const fragment = document.createDocumentFragment();
    const selected = review ?? game.moves.length - 1;
    function entry(index, title) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "history-row";
      row.dataset.move = String(index);
      row.setAttribute("aria-pressed", String(index === selected));
      appendText(row, "entry-label", title);
      fragment.append(row);
      return row;
    }
    if (z || divisions) {
      const seed = entry(-1, "Starting point");
      if (z) appendValue(seed, "z₀", game.seed);
      if (divisions) appendText(seed, "entry-math", "a = " + fmt(game.a) + ",  b = " + fmt(game.b));
    }
    if (q || z || divisions) {
      game.moves.forEach((move, k) => {
        const row = entry(k, "Move " + (k + 1));
        if (q) appendValue(row, qName(k), move.q);
        if (z) appendValue(row, zName(k + 1), move.after);
        if (divisions) {
          const equality = rName(k - 2) + " = " + rName(k - 1) + qName(k) + " − " + rName(k);
          appendText(row, "entry-division-label", equality);
          appendText(row, "entry-math", M.divisionText(game.field, move, output));
        }
      });
    }
    if (divisions && game.finished) {
      const k = game.moves.length;
      const last = game.moves.at(-1);
      const final = { dividend: last?.divisor ?? game.a, divisor: last?.remainder ?? game.b, q: game.point };
      appendText(fragment.lastElementChild, "entry-division-label", "Exact division · " + rName(k) + " = 0");
      appendText(fragment.lastElementChild, "entry-math", M.divisionText(game.field, final, output));
    }
    if (!fragment.childElementCount) {
      const message = document.createElement("p");
      message.className = "history-empty";
      message.textContent = q ? "Choose a quotient to start the sequence." : "Select a sequence to see its entries.";
      fragment.append(message);
    }
    list.replaceChildren(fragment);
    list.scrollTop = scrollToLast || (atEnd && review === null) ? list.scrollHeight : scroll;
    if (focused !== undefined) {
      list.querySelector('[data-move="' + focused + '"]')?.focus({ preventScroll: true });
    }
  }

  function resetRun(field, seed) {
    game = new M.Game(field, seed, seed === game.seed ? game : null);
    placing = false;
    edit = null;
    review = null;
    setInputs(seed);
    refreshBoard();
    renderHistory(true);
    plot.showPoint(seed);
  }

  function commit(q) {
    if (!boardState().canPlay) return false;
    const origin = { ...plot.view };
    try {
      game.play(q, el("allow-exceptional").checked);
    } catch (error) {
      el("turn-detail").textContent = error.message;
      el("quotient-error").textContent = error.message;
      return false;
    }
    refreshBoard();
    renderHistory(true);
    plot.showPoint(game.point);
    plot.animateMove(origin, motion.value, Number(speed.value));
    return true;
  }

  function undo() {
    game.undo();
    review = null;
    refreshBoard();
    renderHistory(true);
    plot.showPoint(game.point);
  }

  function onPlotPick(hit) {
    if (placing && hit?.kind === "seed") {
      setInputs(hit.value);
      readSeed();
      if (window.matchMedia("(max-width: 750px)").matches) el("seed-form").scrollIntoView({ block: "nearest" });
      return;
    }
    if (hit?.kind === "quotient") commit(hit.value);
    else if (hit?.kind !== "point" && boardState().canPlay) {
      el("turn-detail").textContent = "Click a marked center, or use Enter quotient to type its lattice coordinates.";
    }
  }

  function turnAction() {
    if (placing || edit) {
      placing = false;
      edit = null;
      setInputs(game.seed);
      refreshBoard();
    } else if (review !== null) {
      review = null;
      refreshBoard();
      renderHistory(true);
      plot.showPoint(game.point);
    } else if (game.finished) {
      if (game.moves.length) undo();
      else el("place-seed").click();
    }
    else {
      el("quotient-formula").textContent = qName(game.moves.length) + " = u + vω";
      el("quotient-u").value = "";
      el("quotient-v").value = "0";
      el("quotient-error").textContent = "";
      el("quotient-dialog").showModal();
      el("quotient-u").focus();
    }
  }

  el("turn-action").addEventListener("click", turnAction);
  el("undo").addEventListener("click", undo);
  for (const input of document.querySelectorAll('input[name="preview"]')) {
    input.addEventListener("change", refreshBoard);
  }
  for (const id of ["fade-moves", "show-arrows"]) el(id).addEventListener("change", () => plot.setState(boardState()));
  el("allow-exceptional").addEventListener("change", refreshBoard);
  el("quotient-form").addEventListener("submit", event => {
    event.preventDefault();
    try {
      const q = M.parseCoordinates(el("quotient-u").value, el("quotient-v").value);
      if (commit(q)) el("quotient-dialog").close();
    } catch (error) { el("quotient-error").textContent = error.message; }
  });
  el("place-seed").addEventListener("click", () => {
    placing = !placing;
    review = null;
    refreshBoard();
    renderHistory();
    if (placing) {
      if (window.matchMedia("(max-width: 750px)").matches) el("plane").scrollIntoView({ block: "center" });
      el("plane").focus({ preventScroll: true });
    }
  });
  for (const id of ["seed-u", "seed-v"]) el(id).addEventListener("input", readSeed);
  el("seed-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!el("apply-seed").disabled) resetRun(game.field, edit?.value ?? game.seed);
  });

  el("history-list").addEventListener("click", event => {
    const row = event.target.closest(".history-row");
    if (!row || placing || edit) return;
    const index = Number(row.dataset.move);
    review = index === game.moves.length - 1 ? null : index;
    refreshBoard();
    renderHistory();
    plot.showPoint(index === -1 ? game.seed : game.moves[index].after ?? game.moves[index].before);
  });
  for (const id of ["show-q", "show-z", "show-division"]) el(id).addEventListener("change", () => renderHistory());
  for (const input of document.querySelectorAll('[name="output"]')) input.addEventListener("change", () => {
    output = input.value;
    refreshBoard();
    renderHistory();
  });

  function chooseField(m) {
    el("field-message").textContent = "";
    el("custom-m").removeAttribute("aria-invalid");
    el("custom-field").hidden = true;
    const select = el("field");
    if (![...select.options].some(option => option.value === String(m))) {
      select.querySelector("[data-custom]")?.remove();
      const option = new Option("m = " + String(m).replace("-", "−"), String(m));
      option.dataset.custom = "";
      select.add(option, select.options[select.options.length - 1]);
    }
    select.value = String(m);
    if (game.field.m === m) return;
    const field = M.fieldFor(m);
    resetRun(field, M.defaultSeed(field));
  }

  el("field").addEventListener("change", () => {
    fieldRequest++;
    if (el("field").value !== "custom") return chooseField(BigInt(el("field").value));
    el("custom-field").hidden = false;
    el("field-message").textContent = "";
    el("custom-m").removeAttribute("aria-invalid");
    el("custom-m").focus();
  });
  el("custom-m").addEventListener("input", () => {
    fieldRequest++;
    el("field-message").textContent = "";
    el("custom-m").removeAttribute("aria-invalid");
  });
  el("custom-field").addEventListener("submit", async event => {
    event.preventDefault();
    const version = ++fieldRequest, input = el("custom-m");
    const value = input.value.trim().replace("−", "-");
    const m = /^-\d+$/.test(value) ? BigInt(value) : 0n;
    el("field-message").textContent = "Checking squarefreeness…";
    const valid = await M.isNegativeSquarefree(m, () => version === fieldRequest);
    if (version !== fieldRequest) return;
    if (valid) chooseField(m);
    else {
      input.setAttribute("aria-invalid", "true");
      el("field-message").textContent = "Enter a negative squarefree integer, such as −23.";
    }
  });

  el("zoom-in").addEventListener("click", () => plot.zoom(1.5));
  el("zoom-out").addEventListener("click", () => plot.zoom(1 / 1.5));
  el("reset-view").addEventListener("click", () => plot.resetView());
  el("open-guide").addEventListener("click", () => el("guide-dialog").showModal());
  for (const button of document.querySelectorAll(".close-dialog")) {
    button.addEventListener("click", () => button.closest("dialog").close());
  }
  el("open-bounds").addEventListener("click", () => {
    const box = plot.layout();
    const values = { xmin: box.xMin, xmax: box.xMax, ymin: box.yMin, ymax: box.yMax };
    for (const [id, value] of Object.entries(values)) el(id).value = String(Number(value.toPrecision(13)));
    el("bounds-error").textContent = "";
    el("bounds-dialog").showModal();
  });
  el("bounds-form").addEventListener("submit", event => {
    event.preventDefault();
    const bounds = ["xmin", "xmax", "ymin", "ymax"].map(id => el(id).valueAsNumber);
    const [xMin, xMax, yMin, yMax] = bounds;
    if (bounds.some(value => !Number.isFinite(value) || Math.abs(value) > 1e9)) {
      el("bounds-error").textContent = "Each coordinate must be between −1 billion and 1 billion.";
    } else if (xMax - xMin < 0.0001 || yMax - yMin < 0.0001) {
      el("bounds-error").textContent = "Each maximum must exceed its minimum by at least 0.0001.";
    } else {
      plot.setBounds(...bounds);
      el("bounds-dialog").close();
    }
  });
  el("field").value = game.field.m;
  setInputs(game.seed);
  refreshBoard();
  renderHistory();
})();
