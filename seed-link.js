"use strict";

// Shared by the two independently hosted apps. Transfer the generating
// pair as integer strings, since simplifying a/b can change its ideal.
const SeedLink = (() => {
  const supported = m => [-1n,-2n,-3n,-7n,-11n,-19n,-43n,-67n,-163n].includes(m);
  function href(app, {field, a, b}) {
    const target = location.protocol === "file:" ? "../" + app + "/index.html" : "/" + app + "/";
    const url = new URL(target, location.href);
    url.search = new URLSearchParams({m:field.m, au:a.u, av:a.v, bu:b.u, bv:b.v});
    if (app === "beyond-euclid") url.hash = "compare";
    return url.href;
  }

  function read(M) {
    const params = new URLSearchParams(location.search);
    const values = ["m","au","av","bu","bv"].map(key => params.get(key));
    if (!values.every(value => /^-?\d+$/.test(value))) return null;
    const [m,au,av,bu,bv] = values.map(BigInt);
    if (!supported(m) || (!bu && !bv)) return null;
    const field = M.fieldFor(m), a = M.element(au,av), b = M.element(bu,bv);
    return { field, a, b, seed:M.divide(field,a,b) };
  }
  return { supported, href, read };
})();
