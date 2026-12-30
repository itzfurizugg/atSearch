import { useEffect, useRef, useState } from "react";
import { findBookmark, searchBookmarks } from "../data/bookmark";
import { evalCurrency, evalMath, fetchFxRates } from "../utils/instant";
import { Favicon } from "./dock";

type SuggestionItem = {
  id: string;
  kind: "math" | "currency" | "bookmark" | "url" | "search";
  title: string;
  // subtitle: string;
  href?: string;
  copyValue?: string;
  fillText: string;
};

// ponytail: uses Google Chrome JSONP suggest endpoint; falls back silently to local bookmarks + direct search if blocked/offline
function fetchGoogleSuggestions(query: string): Promise<string[]> {
  return new Promise((resolve) => {
    const cbName = `__ac_gs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const script = document.createElement("script");
    const win = window as unknown as Record<string, unknown>;

    const cleanup = () => {
      delete win[cbName];
      script.remove();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve([]);
    }, 2500);

    win[cbName] = (data: unknown) => {
      window.clearTimeout(timer);
      cleanup();
      const raw = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : [];
      resolve(raw.filter((x): x is string => typeof x === "string").slice(0, 6));
    };

    script.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve([]);
    };

    script.src = `https://suggestqueries.google.com/complete/search?client=chrome&q=${encodeURIComponent(query)}&callback=${cbName}`;
    document.head.appendChild(script);
  });
}

function isUrlLike(s: string): boolean {
  if (/^(javascript|data|vbscript):/i.test(s)) return false;
  return (
    /^https?:\/\//i.test(s) ||
    (!s.includes(" ") &&
      (/^(?:[\w-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#].*)?$/i.test(s) ||
        /^localhost(?::\d+)?(?:[/?#].*)?$/i.test(s)))
  );
}

function toHttpHref(s: string): string {
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

function normUrlKey(u: string): string {
  try {
    const parsed = new URL(u);
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.protocol}//${host}${parsed.port ? `:${parsed.port}` : ""}${path}${parsed.search}`.toLowerCase();
  } catch {
    return u.trim().replace(/\/+$/, "").toLowerCase();
  }
}

function SearchModal({
  query,
  closing,
  onQueryChange,
  onClose,
}: {
  query: string;
  closing: boolean;
  onQueryChange: (next: string) => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [googleResult, setGoogleResult] = useState<{ query: string; list: string[] }>({
    query: "",
    list: [],
  });
  const [fxRates, setFxRates] = useState<Record<string, number> | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [listHeight, setListHeight] = useState(0);

  useEffect(() => {
    const el = inputRef.current;
    if (el) {
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
    fetchFxRates().then((rates) => {
      if (rates) setFxRates(rates);
    });
  }, []);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setListHeight(el.offsetHeight);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const q = query.trim();

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [query]);

  useEffect(() => {
    if (!q || /^https?:\/\//i.test(q)) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetchGoogleSuggestions(q).then((list) => {
        if (!cancelled) setGoogleResult({ query: q, list });
      });
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q]);

  const googleSuggestions = q && !/^https?:\/\//i.test(q) && googleResult.query === q ? googleResult.list : [];

  const items: SuggestionItem[] = [];
  if (q) {
    const instant = evalCurrency(q, fxRates) ?? evalMath(q);
    if (instant) {
      items.push({
        id: `instant-${instant.kind}`,
        kind: instant.kind,
        title: instant.title,
        // subtitle: instant.subtitle,
        copyValue: instant.copyValue,
        fillText: instant.copyValue,
      });
    }

    const exactBookmark = findBookmark(q);
    const matchedBookmarks = searchBookmarks(q, 5);
    const seenUrls = new Set<string>();
    const seenQueries = new Set<string>();

    if (exactBookmark) {
      seenUrls.add(normUrlKey(exactBookmark.url));
      items.push({
        id: `bm-${exactBookmark.id}`,
        kind: "bookmark",
        title: exactBookmark.title,
        //subtitle: exactBookmark.url,
        href: exactBookmark.url,
        fillText: exactBookmark.keywords[0] ?? exactBookmark.title,
      });
    }

    if (isUrlLike(q)) {
      const href = toHttpHref(q);
      if (!seenUrls.has(normUrlKey(href))) {
        seenUrls.add(normUrlKey(href));
        items.push({
          id: `url-${href}`,
          kind: "url",
          title: href,
          // subtitle: "Buka URL langsung",
          href,
          fillText: q,
        });
      }
    }

    for (const b of matchedBookmarks) {
      if (seenUrls.has(normUrlKey(b.url))) continue;
      seenUrls.add(normUrlKey(b.url));
      items.push({
        id: `bm-${b.id}`,
        kind: "bookmark",
        title: b.title,
        // subtitle: b.url,
        href: b.url,
        fillText: b.keywords[0] ?? b.title,
      });
    }

    if (!isUrlLike(q)) {
      seenQueries.add(q.toLowerCase());
      items.push({
        id: `gs-self`,
        kind: "search",
        title: q,
        // subtitle: "Cari di Google",
        href: `https://www.google.com/search?q=${encodeURIComponent(q)}`,
        fillText: q,
      });
    }

    for (const s of googleSuggestions) {
      if (items.length >= 8) break;
      if (/^https?:\/\//i.test(s)) {
        if (seenUrls.has(normUrlKey(s))) continue;
        seenUrls.add(normUrlKey(s));
        items.push({
          id: `gurl-${s}`,
          kind: "url",
          title: s,
          // subtitle: "Saran URL Google",
          href: s,
          fillText: s,
        });
      } else {
        const lower = s.toLowerCase();
        if (seenQueries.has(lower)) continue;
        seenQueries.add(lower);
        items.push({
          id: `gs-${s}`,
          kind: "search",
          title: s,
          // subtitle: "Google Search",
          href: `https://www.google.com/search?q=${encodeURIComponent(s)}`,
          fillText: s,
        });
      }
    }
  }

  const safeIdx = items.length > 0 ? Math.min(activeIdx, items.length - 1) : 0;
  const topItem = items[safeIdx];

  const activateItem = (item: SuggestionItem) => {
    if (item.copyValue !== undefined) {
      navigator.clipboard?.writeText(item.copyValue).catch(() => {});
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1500);
      return;
    }
    if (item.href) {
      window.location.assign(item.href);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (topItem) {
      activateItem(topItem);
      return;
    }
    onClose();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (topItem) {
        activateItem(topItem);
      } else {
        onClose();
      }
    } else if (e.key === "ArrowDown" && items.length > 0) {
      e.preventDefault();
      const next = (safeIdx + 1) % items.length;
      setActiveIdx(next);
      listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "ArrowUp" && items.length > 0) {
      e.preventDefault();
      const next = (safeIdx - 1 + items.length) % items.length;
      setActiveIdx(next);
      listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Tab" && topItem) {
      e.preventDefault();
      onQueryChange(topItem.fillText);
      setActiveIdx(0);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    if (value === "") {
      onClose();
      return;
    }
    setActiveIdx(0);
    onQueryChange(value);
  };

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-black/70 ${
        closing ? "animate-fade-out" : "animate-fade-in"
      }`}
      onClick={onClose}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-[620px] max-w-[88vw] overflow-hidden rounded-2xl border border-[#333] bg-[#141414]/90 shadow-2xl backdrop-blur-xl animate-launchpad transition-colors duration-200 focus-within:border-[#555]"
      >
        <div className="flex items-start gap-3 px-5 py-4">
          <svg
            className="mt-1.5 shrink-0 text-[#888]"
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <textarea
            ref={inputRef}
            rows={1}
            className={`max-h-32 w-full flex-1 resize-none overflow-y-auto border-none bg-transparent text-2xl leading-snug tracking-wide text-[#e0e0e0] outline-none placeholder:text-[#555] no-scrollbar ${
              isUrlLike(q) ? "font-mono" : ""
            }`}
            value={query}
            onChange={handleChange}
            onKeyDown={handleInputKeyDown}
            placeholder="Search it."
          />
        </div>

        <div
          className="overflow-hidden transition-[height] delay-150 duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{ height: items.length > 0 ? listHeight : 0 }}
        >
          <div ref={innerRef}>
            {items.length > 0 && (
              <div
                ref={listRef}
                role="listbox"
                aria-label="Search suggestions"
                className="flex max-h-[46vh] flex-col gap-0.5 overflow-y-auto border-t border-[#262626] p-2 no-scrollbar"
              >
                {items.map((item, i) => {
              const active = i === safeIdx;
              const isAnswer = item.kind === "math" || item.kind === "currency";
              const copied = copiedId === item.id;
              const rowClass = `flex items-center gap-3 rounded-xl border px-3 py-2 text-left no-underline transition-colors cursor-pointer ${
                active
                  ? "border-[#3a3a3a] bg-white/10"
                  : "border-transparent hover:bg-white/5"
              }`;

              const inner = (
                <>
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                      isAnswer ? "bg-emerald-500/15 text-sm font-bold text-emerald-400" : "bg-white/5"
                    }`}
                  >
                    {isAnswer ? (
                      item.kind === "math" ? "=" : "⇄"
                    ) : item.kind === "search" ? (
                      <svg
                        className="text-[#888]"
                        viewBox="0 0 24 24"
                        width="15"
                        height="15"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <circle cx="11" cy="11" r="8" />
                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                      </svg>
                    ) : (
                      <Favicon key={item.href} title={item.title} url={item.href ?? ""} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`break-words ${item.kind === "url" ? "font-mono" : ""} ${
                        isAnswer ? "text-lg font-bold text-white" : "text-base text-[#e0e0e0]"
                      }`}
                    >
                      {item.title}
                    </div>
                    {/* <div className="truncate font-mono text-xs text-[#777]">{item.subtitle}</div> */}
                  </div>
                  {active && (
                    <span className="shrink-0 text-xs text-[#888]">
                      {copied ? (
                        <span className="text-emerald-400">Disalin ✓</span>
                      ) : (
                        <kbd className="inline-flex items-center justify-center rounded-full border border-[#3a3a3a] bg-[#1a1a1a] px-2.5 py-1 text-center text-[11px] leading-none text-[#bbb]">
                          ↵ {isAnswer ? "Copy" : item.kind === "search" ? "Search" : "Open"}
                        </kbd>
                      )}
                    </span>
                  )}
                </>
              );

              return isAnswer ? (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setActiveIdx(i)}
                  onClick={() => activateItem(item)}
                  className={rowClass}
                >
                  {inner}
                </button>
              ) : (
                <a
                  key={item.id}
                  href={item.href}
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setActiveIdx(i)}
                  className={rowClass}
                >
                  {inner}
                </a>
              );
            })}
              </div>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

export default SearchModal;
