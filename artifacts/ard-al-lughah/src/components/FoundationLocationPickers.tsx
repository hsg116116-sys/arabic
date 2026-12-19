import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X } from 'lucide-react';
import {
  WORLD_COUNTRIES,
  findCountryEntry,
  getCitiesForCountry,
  getCountryFlagUrl,
  type CountryEntry,
} from '@/data/countries-cities';

function CountryFlag({ iso, alt }: { iso: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [iso]);

  if (broken) {
    return (
      <span
        style={{
          display: 'inline-grid',
          placeItems: 'center',
          width: 24,
          height: 17,
          borderRadius: 4,
          background: '#0a1f5c',
          color: '#fde68a',
          fontSize: '.62rem',
          fontWeight: 900,
          flex: 'none',
        }}
      >
        {iso}
      </span>
    );
  }
  return (
    <img
      src={getCountryFlagUrl(iso)}
      alt={alt}
      className="fd-flag-img"
      loading="lazy"
      onError={() => setBroken(true)}
    />
  );
}

interface PopoverPos {
  isMobileSheet: boolean;
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxListHeight: number;
}

function isTouchOrMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= 768 || window.matchMedia('(pointer: coarse)').matches;
}

function usePopoverPos(open: boolean, triggerRef: RefObject<HTMLButtonElement | null>): PopoverPos | null {
  const [pos, setPos] = useState<PopoverPos | null>(null);

  const measure = useCallback(() => {
    if (isTouchOrMobile()) {
      setPos({
        isMobileSheet: true,
        left: 0,
        width: window.innerWidth,
        maxListHeight: Math.max(220, Math.round(window.innerHeight * 0.52)),
      });
      return;
    }
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
    const avail = openUp ? spaceAbove : spaceBelow;
    const maxListHeight = Math.max(160, Math.min(250, avail - 66));

    setPos({
      isMobileSheet: false,
      left: rect.left,
      width: Math.max(rect.width, 250),
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
      maxListHeight,
    });
  }, [triggerRef]);

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    measure();
    if (isTouchOrMobile()) return;
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, measure]);

  return pos;
}

const GROUP_LABELS: Record<CountryEntry['group'], string> = {
  pinned: 'الأكثر اختياراً',
  gulf: 'دول الخليج العربي',
  arab: 'الدول العربية',
  world: 'باقي دول العالم',
};

export function CountryPicker({
  id,
  value,
  onChange,
  onBlur,
}: {
  id?: string;
  value: string;
  onChange: (countryName: string) => void;
  onBlur?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const pos = usePopoverPos(open, triggerRef);

  const selected = useMemo(() => findCountryEntry(value), [value]);

  useEffect(() => {
    if (!open) return;
    // لا نفتح الكيبورد تلقائياً على الهاتف لتفادي الارتجاج؛ يختار المستخدم الدولة بسلاسة أو يضغط البحث
    let t: number | undefined;
    if (!isTouchOrMobile()) {
      t = window.setTimeout(() => searchRef.current?.focus(), 25);
    }
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
      onBlur?.();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      if (t) window.clearTimeout(t);
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onBlur]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return WORLD_COUNTRIES;
    return WORLD_COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.iso.toLowerCase().includes(q) ||
        `+${c.dial}`.includes(q) ||
        c.dial.includes(q),
    );
  }, [query]);

  const showGroups = !query.trim();

  const renderPopoverBody = (mobileSheet: boolean, maxListHeight: number) => (
    <>
      {mobileSheet && (
        <div className="fd-sheet-head">
          <span>اختر الدولة</span>
          <button
            type="button"
            className="fd-sheet-close"
            onClick={() => { setOpen(false); onBlur?.(); }}
            aria-label="إغلاق"
          >
            <X size={18} />
          </button>
        </div>
      )}
      <div className="fd-picker-srch">
        <Search size={16} style={{ color: '#9a7209', flex: 'none' }} />
        <input
          ref={searchRef}
          type="text"
          placeholder="ابحث باسم الدولة أو المفتاح (+20)..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="fd-picker-list" style={{ maxHeight: maxListHeight }}>
        {filtered.length === 0 ? (
          <div className="fd-picker-empty">لا توجد دولة مطابقة لبحثك</div>
        ) : (
          filtered.map((c, idx) => {
            const prev = filtered[idx - 1];
            const needHeader = showGroups && (!prev || prev.group !== c.group);
            const isAct = selected?.iso === c.iso;
            return (
              <div key={c.iso}>
                {needHeader && <div className="fd-picker-grp">{GROUP_LABELS[c.group]}</div>}
                <button
                  type="button"
                  className={`fd-picker-opt ${isAct ? 'act' : ''}`}
                  onClick={() => {
                    onChange(c.name);
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  <span className="fd-picker-opt__l">
                    <CountryFlag iso={c.iso} alt={c.name} />
                    <span>{c.name}</span>
                  </span>
                  <span className="fd-dial-pill">+{c.dial}</span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </>
  );

  return (
    <div className="fd-picker">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={`fd-picker-btn ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="fd-picker-val">
          {selected ? (
            <>
              <CountryFlag iso={selected.iso} alt={selected.name} />
              <span>{selected.name}</span>
              <span className="fd-dial-pill">+{selected.dial}</span>
            </>
          ) : value.trim() ? (
            <span>{value}</span>
          ) : (
            <span className="fd-picker-ph">اختر دولتك أو ابحث عنها</span>
          )}
        </span>
        <ChevronDown
          size={18}
          style={{
            color: '#7a6938',
            flex: 'none',
            transition: 'transform .2s',
            transform: open ? 'rotate(180deg)' : undefined,
          }}
        />
      </button>

      {open && pos && typeof document !== 'undefined' &&
        createPortal(
          pos.isMobileSheet ? (
            <div
              className="fd-sheet-backdrop"
              dir="rtl"
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setOpen(false);
                  onBlur?.();
                }
              }}
            >
              <div ref={popRef} className="fd-picker-pop fd-picker-pop--sheet" role="listbox" aria-label="قائمة دول العالم">
                {renderPopoverBody(true, pos.maxListHeight)}
              </div>
            </div>
          ) : (
            <div
              ref={popRef}
              className="fd-picker-pop fd-picker-pop--portal"
              role="listbox"
              aria-label="قائمة دول العالم"
              dir="rtl"
              style={{
                position: 'fixed',
                left: pos.left,
                right: 'auto',
                width: pos.width,
                top: pos.top,
                bottom: pos.bottom,
                zIndex: 9999,
              }}
            >
              {renderPopoverBody(false, pos.maxListHeight)}
            </div>
          ),
          document.body,
        )}
    </div>
  );
}

export function CityPicker({
  id,
  country,
  value,
  onChange,
  onBlur,
}: {
  id?: string;
  country: string;
  value: string;
  onChange: (cityName: string) => void;
  onBlur?: () => void;
}) {
  const cities = useMemo(() => getCitiesForCountry(country), [country]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [customMode, setCustomMode] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const pos = usePopoverPos(open, triggerRef);

  useEffect(() => {
    setCustomMode(false);
    setQuery('');
    setOpen(false);
  }, [country]);

  useEffect(() => {
    if (!open) return;
    let t: number | undefined;
    if (!isTouchOrMobile()) {
      t = window.setTimeout(() => searchRef.current?.focus(), 25);
    }
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
      onBlur?.();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      if (t) window.clearTimeout(t);
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onBlur]);

  if (cities.length === 0 || customMode) {
    return (
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          id={id}
          type="text"
          maxLength={40}
          autoComplete="address-level2"
          placeholder={country ? `اكتب مدينتك في ${country}` : 'اختر الدولة أولاً أو اكتب مدينتك'}
          value={value}
          onChange={(e) => onChange(e.target.value.slice(0, 40))}
          onBlur={onBlur}
        />
        {cities.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setCustomMode(false);
              setOpen(true);
            }}
            style={{
              minHeight: 52,
              padding: '0 12px',
              borderRadius: 12,
              border: '1.5px solid #dfd4b6',
              background: '#fffdf6',
              font: '800 .8rem Cairo,sans-serif',
              color: '#0a1f5c',
              cursor: 'pointer',
              flex: 'none',
            }}
          >
            القائمة
          </button>
        )}
      </div>
    );
  }

  const filtered = query.trim()
    ? cities.filter((c) => c.includes(query.trim()))
    : cities;

  const renderCityBody = (mobileSheet: boolean, maxListHeight: number) => (
    <>
      {mobileSheet && (
        <div className="fd-sheet-head">
          <span>اختر المدينة ({country})</span>
          <button
            type="button"
            className="fd-sheet-close"
            onClick={() => { setOpen(false); onBlur?.(); }}
            aria-label="إغلاق"
          >
            <X size={18} />
          </button>
        </div>
      )}
      <div className="fd-picker-srch">
        <Search size={16} style={{ color: '#9a7209', flex: 'none' }} />
        <input
          ref={searchRef}
          type="text"
          placeholder={`ابحث عن مدينة في ${country}...`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="fd-picker-list" style={{ maxHeight: maxListHeight }}>
        {filtered.map((city) => (
          <button
            key={city}
            type="button"
            className={`fd-picker-opt ${value === city ? 'act' : ''}`}
            onClick={() => {
              onChange(city);
              setOpen(false);
              setQuery('');
            }}
          >
            <span>{city}</span>
          </button>
        ))}
        <button
          type="button"
          className="fd-picker-opt"
          style={{ color: '#9a7209', borderTop: '1px solid #efe7cf', marginTop: 4, borderRadius: 0 }}
          onClick={() => {
            setOpen(false);
            setCustomMode(true);
            if (query.trim()) onChange(query.trim());
          }}
        >
          <span>+ مدينة أخرى (اكتب اسم مدينتك)</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="fd-picker">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={`fd-picker-btn ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="fd-picker-val">
          {value.trim() ? (
            <span>{value}</span>
          ) : (
            <span className="fd-picker-ph">اختر المدينة ({country})</span>
          )}
        </span>
        <ChevronDown
          size={18}
          style={{
            color: '#7a6938',
            flex: 'none',
            transition: 'transform .2s',
            transform: open ? 'rotate(180deg)' : undefined,
          }}
        />
      </button>

      {open && pos && typeof document !== 'undefined' &&
        createPortal(
          pos.isMobileSheet ? (
            <div
              className="fd-sheet-backdrop"
              dir="rtl"
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setOpen(false);
                  onBlur?.();
                }
              }}
            >
              <div ref={popRef} className="fd-picker-pop fd-picker-pop--sheet" role="listbox" aria-label="قائمة المدن">
                {renderCityBody(true, pos.maxListHeight)}
              </div>
            </div>
          ) : (
            <div
              ref={popRef}
              className="fd-picker-pop fd-picker-pop--portal"
              role="listbox"
              aria-label="قائمة المدن"
              dir="rtl"
              style={{
                position: 'fixed',
                left: pos.left,
                right: 'auto',
                width: pos.width,
                top: pos.top,
                bottom: pos.bottom,
                zIndex: 9999,
              }}
            >
              {renderCityBody(false, pos.maxListHeight)}
            </div>
          ),
          document.body,
        )}
    </div>
  );
}

export function PhonePrefixBadge({ country }: { country: string }) {
  const entry = useMemo(() => findCountryEntry(country), [country]);
  if (!entry) {
    return <span className="fd-phone-code">+</span>;
  }
  return (
    <span className="fd-phone-code" title={entry.name}>
      <CountryFlag iso={entry.iso} alt={entry.name} />
      <span>+{entry.dial}</span>
    </span>
  );
}
