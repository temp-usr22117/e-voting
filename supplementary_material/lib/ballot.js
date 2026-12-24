// Encrypted ballots: exponential ElGamal on secp256k1, one ciphertext per
// candidate, 0/1 disjunctive proofs, a sum-is-one proof, additive trustees.
// Research code. Not audited, not constant-time.
const { secp256k1 } = require("@noble/curves/secp256k1");
const { createHash, randomBytes } = require("crypto");
const P = secp256k1.ProjectivePoint, G = P.BASE, n = secp256k1.CURVE.n;
const mod = (x) => ((x % n) + n) % n;
const rnd = () => { for (;;) { const x = BigInt("0x" + randomBytes(32).toString("hex")); if (x > 0n && x < n) return x; } };
const mul = (pt, k) => { k = mod(k); return k === 0n || pt.equals(P.ZERO) ? P.ZERO : pt.multiply(k); };
const vmul = (pt, k) => { k = mod(k); return k === 0n || pt.equals(P.ZERO) ? P.ZERO : pt.multiplyUnsafe(k); };
const enc = (p) => (p.equals(P.ZERO) ? "00" : p.toHex(true));
const dec = (h) => { if (h === "00") return P.ZERO; const p = P.fromHex(h); p.assertValidity(); return p; };
const sh = (x) => x.toString(16).padStart(64, "0");
const us = (h) => { if (!/^[0-9a-f]{64}$/.test(h)) throw Error("scalar"); const x = BigInt("0x" + h); if (x >= n) throw Error("scalar"); return x; };
const H = (...a) => mod(BigInt("0x" + createHash("sha256").update(JSON.stringify(a)).digest("hex")));

function trustee(id, ctx) { // secret share, public share, proof of possession
  const x = rnd(), X = mul(G, x), k = rnd(), R = mul(G, k), c = H("pop", ctx, id, enc(X), enc(R));
  return { id, x, pub: { id, X: enc(X), R: enc(R), s: sh(mod(k + c * x)) } };
}
function jointKey(pubs, ctx) {
  let K = P.ZERO;
  for (const p of pubs) {
    const X = dec(p.X), R = dec(p.R), c = H("pop", ctx, p.id, p.X, p.R);
    if (X.equals(P.ZERO) || !vmul(G, us(p.s)).equals(R.add(vmul(X, c)))) throw Error("bad trustee key");
    K = K.add(X);
  }
  return K;
}
// ctx binds chain, contract and voter address: a copied ballot fails for anyone else
function encrypt(K, choice, m, ctx) {
  const cts = [], rs = [];
  for (let j = 0; j < m; j++) { const r = rnd(); rs.push(r); cts.push([mul(G, r), mul(K, r).add(j === choice ? G : P.ZERO)]); }
  return prove(K, cts, rs, cts.map((_, j) => (j === choice ? 1 : 0)), ctx);
}
function prove(K, cts, rs, vs, ctx) {
  const st = [enc(K), ctx, cts.map((c) => c.map(enc))], out = [];
  cts.forEach(([A, B], j) => {
    const v = vs[j] === 1 ? 1 : 0, o = 1 - v, r = rs[j], w = rnd(), co = rnd(), so = rnd(), a = [], b = [];
    a[v] = mul(G, w); b[v] = mul(K, w);
    const Bo = o ? B.subtract(G) : B;
    a[o] = mul(G, so).subtract(mul(A, co)); b[o] = mul(K, so).subtract(mul(Bo, co));
    const c = H("or", st, j, a.map(enc), b.map(enc)), cv = mod(c - co), sv = mod(w + cv * r);
    const cc = [], ss = []; cc[v] = cv; cc[o] = co; ss[v] = sv; ss[o] = so;
    out.push({ a: enc(A), b: enc(B), c0: sh(cc[0]), c1: sh(cc[1]), s0: sh(ss[0]), s1: sh(ss[1]) });
  });
  const R = mod(rs.reduce((x, y) => x + y, 0n)), w = rnd();
  const c = H("sum", st, enc(mul(G, w)), enc(mul(K, w)));
  return { v: 1, ctx, votes: out, sum: { c: sh(c), s: sh(mod(w + c * R)) } };
}
function verify(K, ballot, m, ctx) {
  try {
    if (ballot.ctx !== ctx || ballot.votes.length !== m) return false;
    const cts = ballot.votes.map((v) => [dec(v.a), dec(v.b)]), st = [enc(K), ctx, ballot.votes.map((v) => [v.a, v.b])];
    for (let j = 0; j < m; j++) {
      const v = ballot.votes[j], [A, B] = cts[j], c = [us(v.c0), us(v.c1)], s = [us(v.s0), us(v.s1)], a = [], b = [];
      for (const i of [0, 1]) { const Bi = i ? B.subtract(G) : B; a[i] = vmul(G, s[i]).subtract(vmul(A, c[i])); b[i] = vmul(K, s[i]).subtract(vmul(Bi, c[i])); }
      if (mod(c[0] + c[1]) !== H("or", st, j, a.map(enc), b.map(enc))) return false;
    }
    const A = cts.reduce((x, c) => x.add(c[0]), P.ZERO), B = cts.reduce((x, c) => x.add(c[1]), P.ZERO).subtract(G);
    const c = us(ballot.sum.c), s = us(ballot.sum.s);
    return c === H("sum", st, enc(vmul(G, s).subtract(vmul(A, c))), enc(vmul(K, s).subtract(vmul(B, c))));
  } catch { return false; }
}
const aggregate = (ballots, m) => { const t = Array.from({ length: m }, () => [P.ZERO, P.ZERO]); for (const b of ballots) b.votes.forEach((v, j) => { t[j][0] = t[j][0].add(dec(v.a)); t[j][1] = t[j][1].add(dec(v.b)); }); return t; };
function partial(t, agg, ctx) { // decryption share with Chaum-Pedersen proof
  return agg.map(([A], j) => { const D = mul(A, t.x), w = rnd(), c = H("dec", ctx, t.id, j, enc(A), t.pub.X, enc(D), enc(mul(G, w)), enc(mul(A, w))); return { D: enc(D), c: sh(c), s: sh(mod(w + c * t.x)) }; });
}
function openTally(agg, pubs, shares, ctx, max) {
  return agg.map(([A, B], j) => {
    let M = B;
    pubs.forEach((p, i) => { const { D, c, s } = shares[i][j], d = dec(D), X = dec(p.X), C = us(c), S = us(s);
      if (C !== H("dec", ctx, p.id, j, enc(A), p.X, D, enc(vmul(G, S).subtract(vmul(X, C))), enc(vmul(A, S).subtract(vmul(d, C))))) throw Error("bad decryption share " + p.id);
      M = M.subtract(d); });
    let q = P.ZERO; for (let k = 0; k <= max; k++) { if (q.equals(M)) return k; q = q.add(G); } throw Error("no discrete log");
  });
}
const bytes = (b) => Buffer.from(JSON.stringify(b));
const digest = (buf) => "0x" + createHash("sha256").update(buf).digest("hex");
function cid(d) { // CIDv1, raw codec, sha2-256
  const b = Buffer.concat([Buffer.from([1, 0x55, 0x12, 0x20]), Buffer.from(d.slice(2), "hex")]), al = "abcdefghijklmnopqrstuvwxyz234567";
  let o = "b", acc = 0, k = 0; for (const x of b) { acc = (acc << 8) | x; k += 8; while (k >= 5) { o += al[(acc >> (k - 5)) & 31]; k -= 5; } acc &= (1 << k) - 1; } if (k) o += al[(acc << (5 - k)) & 31]; return o;
}
module.exports = { trustee, jointKey, encrypt, prove, verify, aggregate, partial, openTally, bytes, digest, cid, _: { G, P, mul, rnd } };
