export type InstantResult = {
  kind: "math" | "currency";
  title: string;
  subtitle: string;
  copyValue: string;
};

const CURRENCY_ALIASES: Record<string, string> = {
  $: "USD",
  dollar: "USD",
  dolar: "USD",
  rp: "IDR",
  rupiah: "IDR",
  "€": "EUR",
  euro: "EUR",
  "£": "GBP",
  pound: "GBP",
  "¥": "JPY",
  yen: "JPY",
  "₩": "KRW",
  won: "KRW",
  "₹": "INR",
  ringgit: "MYR",
  baht: "THB",
};

const FX_CACHE_KEY = "ac-fx-rates";
const FX_TTL_MS = 6 * 60 * 60 * 1000;

export async function fetchFxRates(): Promise<Record<string, number> | null> {
  let stale: Record<string, number> | null = null;
  try {
    const raw = localStorage.getItem(FX_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { ts?: number; rates?: Record<string, number> };
      if (parsed.rates && typeof parsed.ts === "number") {
        if (Date.now() - parsed.ts < FX_TTL_MS) return parsed.rates;
        stale = parsed.rates;
      }
    }
  } catch {
    // ignore
  }

  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD");
    if (!res.ok) return stale;
    const data = (await res.json()) as { result?: string; rates?: Record<string, number> };
    if (data.result === "success" && data.rates) {
      try {
        localStorage.setItem(FX_CACHE_KEY, JSON.stringify({ ts: Date.now(), rates: data.rates }));
      } catch {
        // ignore
      }
      return data.rates;
    }
  } catch {
    // ignore
  }
  return stale;
}

function resolveCurrency(token: string | undefined, rates: Record<string, number>): string | null {
  if (!token) return null;
  const lower = token.trim().toLowerCase();
  const mapped = CURRENCY_ALIASES[lower] ?? token.trim().toUpperCase();
  return mapped in rates ? mapped : null;
}

function formatNumber(n: number, maxFrac = 8): string {
  const clean = Number(n.toPrecision(12));
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: maxFrac }).format(clean);
}

export function evalCurrency(raw: string, rates: Record<string, number> | null): InstantResult | null {
  if (!rates) return null;
  const q = raw.trim();
  if (!q) return null;

  // Match "usd to idr" or "usd idr"
  const pairOnly = q.match(/^([a-z$€£¥₩₹]{1,10})\s+(?:(?:to|in|ke|->|=)\s+)?([a-z$€£¥₩₹]{1,10})$/i);
  if (pairOnly) {
    const from = resolveCurrency(pairOnly[1], rates);
    const to = resolveCurrency(pairOnly[2], rates);
    if (from && to && from !== to) {
      const converted = (1 / rates[from]) * rates[to];
      const formatted = formatNumber(converted, converted >= 100 ? 2 : 4);
      return {
        kind: "currency",
        title: `${formatted} ${to}`,
        subtitle: `1 ${from} = ${formatted} ${to}`,
        copyValue: String(Number(converted.toFixed(converted >= 100 ? 2 : 4))),
      };
    }
  }

  // Match "<sym?> <amount> <from?> (to|in|ke|->|=)? <to?>"
  const m = q.match(
    /^(?:(\$|€|£|¥|₩|₹|rp)\s*)?(\d[\d,]*(?:\.\d+)?)\s*([kmb])?\s*([a-z]{2,10})?\s*(?:(?:to|in|ke|->|=)\s*([a-z$€£¥₩₹]{1,10}))?$/i,
  );
  if (!m) return null;

  const [, prefixSym, numStr, scaleChar, fromTok, toTok] = m;
  const hasExplicitSep = /(?:^|\s)(?:to|in|ke|->|=)(?:\s|$)/i.test(q);
  const from = resolveCurrency(fromTok ?? prefixSym, rates);
  if (!from) return null;

  let to = resolveCurrency(toTok, rates);
  if (!to) {
    if (hasExplicitSep) return null;
    to = from === "IDR" ? "USD" : "IDR";
  }
  if (from === to) return null;

  let amount = Number(numStr.replace(/,/g, ""));
  if (!Number.isFinite(amount)) return null;
  if (scaleChar) {
    const s = scaleChar.toLowerCase();
    if (s === "k") amount *= 1e3;
    else if (s === "m") amount *= 1e6;
    else if (s === "b") amount *= 1e9;
  }

  const converted = (amount / rates[from]) * rates[to];
  if (!Number.isFinite(converted)) return null;

  const outDigits = converted >= 100 ? 2 : 4;
  const formattedOut = formatNumber(converted, outDigits);
  const formattedIn = formatNumber(amount, 4);

  return {
    kind: "currency",
    title: `${formattedOut} ${to}`,
    subtitle: `${formattedIn} ${from} → ${to}`,
    copyValue: String(Number(converted.toFixed(outDigits))),
  };
}

type Token = { type: "num"; value: number } | { type: "op"; value: string };

function tokenizeMath(input: string): Token[] | null {
  const s = input
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/(\d|\))\s*x\s*(?=\d|\()/gi, "$1*");

  if (!/^[0-9+\-*/%^().\s]+$/.test(s)) return null;

  const tokens: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let end = i;
      let dots = 0;
      while (end < s.length && /[0-9.]/.test(s[end])) {
        if (s[end] === ".") dots++;
        end++;
      }
      if (dots > 1) return null;
      const num = Number(s.slice(i, end));
      if (!Number.isFinite(num)) return null;
      tokens.push({ type: "num", value: num });
      i = end;
      continue;
    }
    if (ch === "*" && s[i + 1] === "*") {
      tokens.push({ type: "op", value: "^" });
      i += 2;
      continue;
    }
    if ("+-*/%^()".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    return null;
  }
  return tokens;
}

export function evalMath(raw: string): InstantResult | null {
  const q = raw.trim();
  if (!q) return null;
  const tokens = tokenizeMath(q);
  if (!tokens || tokens.length < 2) return null;
  if (!tokens.some((t) => t.type === "op" && "+-*/%^".includes(t.value))) return null;

  // Reject single signed number like "-5"
  if (tokens.length === 2 && tokens[0].type === "op" && "+-".includes(tokens[0].value) && tokens[1].type === "num") {
    return null;
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number => {
    let left = parseTerm();
    while (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (peek()?.type === "op" && (peek().value === "*" || peek().value === "/" || peek().value === "%")) {
      const op = consume().value;
      const right = parsePower();
      if (op === "*") left *= right;
      else if (op === "/") left /= right;
      else left %= right;
    }
    return left;
  };

  const parsePower = (): number => {
    const base = parseUnary();
    if (peek()?.type === "op" && peek().value === "^") {
      consume();
      return Math.pow(base, parsePower());
    }
    return base;
  };

  const parseUnary = (): number => {
    if (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const val = parseUnary();
      return op === "-" ? -val : val;
    }
    return parsePostfix();
  };

  const parsePostfix = (): number => {
    let val = parsePrimary();
    while (
      peek()?.type === "op" &&
      peek().value === "%" &&
      (tokens[pos + 1] === undefined ||
        (tokens[pos + 1].type === "op" && "+-*/%^)".includes(String(tokens[pos + 1].value))))
    ) {
      consume();
      val /= 100;
    }
    return val;
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) return Number.NaN;
    if (tok.type === "num") {
      consume();
      return tok.value;
    }
    if (tok.type === "op" && tok.value === "(") {
      consume();
      const val = parseExpr();
      if (peek()?.type !== "op" || peek().value !== ")") return Number.NaN;
      consume();
      return val;
    }
    return Number.NaN;
  };

  const result = parseExpr();
  if (pos !== tokens.length || !Number.isFinite(result)) return null;

  const clean = Number(result.toPrecision(12));
  const formatted = formatNumber(clean, 8);
  return {
    kind: "math",
    title: `= ${formatted}`,
    subtitle: q,
    copyValue: String(clean),
  };
}
