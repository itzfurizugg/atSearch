import { useEffect, useState } from "react";

type PinnedSite = {
  id: string;
  title: string;
  url: string;
};

const STORAGE_KEY = "ac-dock-pins";

const DEFAULT_PINS: PinnedSite[] = [
  { id: "youtube", title: "YouTube", url: "https://www.youtube.com" },
  { id: "github", title: "GitHub", url: "https://github.com" },
  { id: "gmail", title: "Gmail", url: "https://mail.google.com" },
  { id: "whatsapp", title: "WhatsApp", url: "https://web.whatsapp.com" },
  { id: "chatgpt", title: "ChatGPT", url: "https://chatgpt.com" },
];

function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /^(javascript|data|vbscript):/i.test(trimmed)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  const withProto = hasScheme ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function loadPins(): PinnedSite[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PINS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PINS;
    return parsed.filter(
      (p): p is PinnedSite =>
        p &&
        typeof p.id === "string" &&
        typeof p.title === "string" &&
        typeof p.url === "string",
    );
  } catch {
    return DEFAULT_PINS;
  }
}

// ponytail: tries ${origin}/favicon.ico first (exact tab icon), falls back to Google s2 favicon service
function getFaviconCandidates(url: string): string[] {
  try {
    const { hostname, origin } = new URL(url);
    const list = [
      ...(hostname === "github.com" || hostname.endsWith(".github.com")
        ? ["https://github.githubassets.com/favicons/favicon-dark.svg"]
        : []),
      `${origin}/favicon.ico`,
      `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`,
    ];
    const parts = hostname.split(".");
    if (parts.length > 2) {
      const root = parts.slice(-2).join(".");
      list.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(root)}&sz=64`);
    }
    return list;
  } catch {
    return [];
  }
}

export function Favicon({ title, url }: { title: string; url: string }) {
  const candidates = getFaviconCandidates(url);
  const [idx, setIdx] = useState(0);
  const src = candidates[idx];

  if (src) {
    return (
      <img
        key={src}
        src={src}
        alt={title}
        width={24}
        height={24}
        loading="lazy"
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          if (src.includes("google.com/s2/favicons") && e.currentTarget.naturalWidth <= 16) {
            setIdx((i) => i + 1);
          }
        }}
        onError={() => setIdx((i) => i + 1)}
        className="h-6 w-6 rounded-md object-contain"
      />
    );
  }

  return (
    <span className="text-sm font-bold text-[#e0e0e0] uppercase">
      {(title || "?").charAt(0)}
    </span>
  );
}

function DockEditor({
  pins,
  onSave,
  onClose,
}: {
  pins: PinnedSite[];
  onSave: (next: PinnedSite[]) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<PinnedSite[]>(() => pins.map((p) => ({ ...p })));
  const [handleIdx, setHandleIdx] = useState<number | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const updateRow = (idx: number, patch: Partial<PinnedSite>) => {
    setDraft((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const addRow = () => {
    setDraft((prev) => [
      ...prev,
      { id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title: "", url: "" },
    ]);
  };

  const removeRow = (idx: number) => {
    setDraft((prev) => prev.filter((_, i) => i !== idx));
  };

  const moveRow = (from: number, to: number) => {
    if (from === to) return;
    setDraft((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
    setDragIdx(to);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: PinnedSite[] = [];
    for (const row of draft) {
      const url = normalizeUrl(row.url);
      if (!url) continue;
      const title = row.title.trim() || new URL(url).hostname;
      cleaned.push({ id: row.id, title, url });
    }
    onSave(cleaned);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[250] flex items-center justify-center bg-black/70 p-4 animate-fade-in"
      onClick={onClose}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSave}
        className="flex max-h-[80vh] w-full max-w-lg flex-col gap-3 rounded-2xl border border-[#333] bg-[#141414]/95 p-4 text-left backdrop-blur animate-pop"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold uppercase tracking-widest text-[#e0e0e0]">
            Pinned Websites
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="btn btn-xs btn-ghost text-[#888]"
          >
            ✕
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-1 no-scrollbar">
          {draft.length === 0 && (
            <p className="py-6 text-center text-sm text-[#666]">
              Kosong. Klik + Tambah atau Reset.
            </p>
          )}
          {draft.map((row, i) => {
            const previewUrl = normalizeUrl(row.url) ?? "";
            return (
              <div
                key={row.id}
                draggable={handleIdx === i}
                onDragStart={(e) => {
                  setDragIdx(i);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => e.preventDefault()}
                onDragEnter={() => {
                  if (dragIdx !== null && dragIdx !== i) moveRow(dragIdx, i);
                }}
                onDragEnd={() => {
                  setDragIdx(null);
                  setHandleIdx(null);
                }}
                className={`flex items-center gap-2 rounded-xl border bg-[#1a1a1a]/80 p-2 transition-colors ${dragIdx === i ? "border-white/40 opacity-60" : "border-[#2a2a2a]"
                  }`}
              >
                <span
                  onMouseDown={() => setHandleIdx(i)}
                  onMouseUp={() => setHandleIdx(null)}
                  title="Seret untuk urutkan"
                  className="flex h-6 w-4 shrink-0 cursor-grab items-center justify-center text-[#555] hover:text-[#aaa] active:cursor-grabbing"
                >
                  <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
                    <circle cx="5" cy="3" r="1.2" />
                    <circle cx="11" cy="3" r="1.2" />
                    <circle cx="5" cy="8" r="1.2" />
                    <circle cx="11" cy="8" r="1.2" />
                    <circle cx="5" cy="13" r="1.2" />
                    <circle cx="11" cy="13" r="1.2" />
                  </svg>
                </span>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5">
                  <Favicon key={previewUrl} title={row.title} url={previewUrl} />
                </div>
                <input
                  type="text"
                  value={row.title}
                  onChange={(e) => updateRow(i, { title: e.target.value })}
                  placeholder="Nama"
                  className="w-32 shrink-0 rounded-lg border border-[#2a2a2a] bg-[#111] px-2.5 py-1.5 text-sm text-[#e0e0e0] outline-none focus:border-[#555]"
                />
                <input
                  type="text"
                  value={row.url}
                  onChange={(e) => updateRow(i, { url: e.target.value })}
                  placeholder="https://..."
                  className="min-w-0 flex-1 rounded-lg border border-[#2a2a2a] bg-[#111] px-2.5 py-1.5 font-mono text-sm text-[#e0e0e0] outline-none focus:border-[#555]"
                />
                <button
                  type="button"
                  onClick={() => removeRow(i)}
                  title="Hapus"
                  aria-label="Hapus website"
                  className="btn btn-xs btn-ghost text-[#888] hover:text-red-400"
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2 border-t border-[#262626] pt-3">
          <div className="mr-auto flex items-center gap-2">
            <button
              type="button"
              onClick={addRow}
              className="btn btn-sm btn-outline rounded-lg border-[#333] text-[#e0e0e0]"
            >
              + Tambah
            </button>
            <button
              type="button"
              onClick={() => setDraft(DEFAULT_PINS.map((p) => ({ ...p })))}
              className="btn btn-sm btn-ghost rounded-lg text-[#888] hover:bg-red-500/15 hover:text-red-400"
            >
              Reset
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-sm btn-ghost rounded-lg text-[#888] hover:text-[#e0e0e0]"
          >
            Batal
          </button>
          <button
            type="submit"
            className="btn btn-sm rounded-lg border border-[#444] bg-white/10 text-[#e0e0e0] hover:bg-white/20"
          >
            Simpan
          </button>
        </div>
      </form>
    </div>
  );
}

function Dock() {
  const [pins, setPins] = useState<PinnedSite[]>(loadPins);
  const [editing, setEditing] = useState(false);
  const [tip, setTip] = useState<{ label: string; x: number; y: number } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pins));
    } catch {
      // ignore
    }
  }, [pins]);

  const showTip = (label: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setTip({ label, x: r.left + r.width / 2, y: r.top - 10 });
  };

  return (
    <>
      {tip && (
        <div
          role="tooltip"
          style={{ left: tip.x, top: tip.y }}
          className="pointer-events-none fixed z-[160] -translate-x-1/2 -translate-y-full rounded-lg border border-[#333] bg-[#141414]/90 px-3 py-1 text-sm whitespace-nowrap text-[#e0e0e0] backdrop-blur"
        >
          {tip.label}
        </div>
      )}
      <nav
        aria-label="Pinned websites dock"
        onScroll={() => setTip(null)}
        className="fixed bottom-4 left-1/2 z-[150] flex max-w-[calc(100vw-8rem)] -translate-x-1/2 items-center gap-1.5 overflow-x-auto rounded-2xl border border-[#333] bg-[#141414]/80 px-3 py-2 backdrop-blur no-scrollbar"
      >
        {pins.map((p, i) => (
          <a
            key={`${p.id}-${i}`}
            href={p.url}
            aria-label={p.title}
            onMouseEnter={(e) => showTip(p.title, e.currentTarget)}
            onMouseLeave={() => setTip(null)}
            onFocus={(e) => showTip(p.title, e.currentTarget)}
            onBlur={() => setTip(null)}
            className="group flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-transparent bg-white/5 transition-all duration-200 hover:-translate-y-1 hover:scale-110 hover:border-[#444] hover:bg-white/10"
          >
            <Favicon key={p.url} title={p.title} url={p.url} />
          </a>
        ))}
        {pins.length > 0 && <div className="mx-1 h-6 w-px shrink-0 bg-[#333]" aria-hidden />}
        <button
          type="button"
          onClick={() => {
            setTip(null);
            setEditing(true);
          }}
          aria-label="Edit pinned websites"
          onMouseEnter={(e) => showTip("Edit", e.currentTarget)}
          onMouseLeave={() => setTip(null)}
          onFocus={(e) => showTip("Edit", e.currentTarget)}
          onBlur={() => setTip(null)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-transparent bg-white/5 text-[#888] transition-all duration-200 hover:-translate-y-1 hover:scale-110 hover:border-[#444] hover:bg-white/10 hover:text-[#e0e0e0]"
        >
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="currentColor"
          >
            <rect x="3" y="3" width="4" height="4" rx="1" />
            <rect x="10" y="3" width="4" height="4" rx="1" />
            <rect x="17" y="3" width="4" height="4" rx="1" />
            <rect x="3" y="10" width="4" height="4" rx="1" />
            <rect x="10" y="10" width="4" height="4" rx="1" />
            <rect x="17" y="10" width="4" height="4" rx="1" />
            <rect x="3" y="17" width="4" height="4" rx="1" />
            <rect x="10" y="17" width="4" height="4" rx="1" />
            <rect x="17" y="17" width="4" height="4" rx="1" />
          </svg>
        </button>
      </nav>
      {editing && (
        <DockEditor
          pins={pins}
          onSave={setPins}
          onClose={() => setEditing(false)}
        />
      )}
    </>
  );
}

export default Dock;
