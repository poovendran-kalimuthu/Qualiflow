import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X } from 'lucide-react';

function normalizeOption(opt) {
  if (opt && typeof opt === 'object') {
    return {
      value: String(opt.value ?? ''),
      label: String(opt.label ?? opt.value ?? ''),
      sublabel: opt.sublabel ? String(opt.sublabel) : '',
    };
  }
  const str = String(opt ?? '');
  return { value: str, label: str, sublabel: '' };
}

export default function CustomSelect({
  id,
  ariaLabel,
  value = '',
  options = [],
  placeholder = 'Select an option',
  searchPlaceholder = 'Search...',
  searchable = true,
  allowCustom = false,
  disabled = false,
  triggerClassName = '',
  defaultOpen = false,
  onChange,
  onClose,
}) {
  const [open, setOpen] = useState(Boolean(defaultOpen) && !disabled);
  const [searchTerm, setSearchTerm] = useState('');
  const [menuStyle, setMenuStyle] = useState(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);

  const normalized = useMemo(() => options.map(normalizeOption), [options]);
  const stringValue = String(value ?? '');
  const selectedOption = useMemo(
    () => normalized.find((opt) => opt.value === stringValue) || null,
    [normalized, stringValue]
  );
  const displayLabel = selectedOption
    ? selectedOption.label
    : allowCustom && stringValue.trim()
      ? stringValue
      : '';

  const filteredOptions = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const matched = !searchable || !term
      ? normalized
      : normalized.filter(
          (opt) =>
            opt.label.toLowerCase().includes(term) ||
            opt.sublabel.toLowerCase().includes(term)
        );
    if (!allowCustom || !term) return matched;
    const rawTerm = searchTerm.trim();
    const hasExactMatch = normalized.some(
      (opt) =>
        opt.value.toLowerCase() === term || opt.label.toLowerCase() === term
    );
    if (hasExactMatch) return matched;
    return [
      ...matched,
      { value: rawTerm, label: `Use "${rawTerm}"`, sublabel: 'Custom' },
    ];
  }, [normalized, searchable, searchTerm, allowCustom]);

  const closeMenu = useCallback(
    (notify = true) => {
      setOpen(false);
      setSearchTerm('');
      if (notify) {
        onClose?.();
      }
    },
    [onClose]
  );

  const updateMenuPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const gap = 6;
    const searchAllowance = searchable ? 48 : 12;
    const estimatedHeight = Math.min(312, normalized.length * 42 + searchAllowance + 12);
    const spaceBelow = window.innerHeight - rect.bottom - gap - 12;
    const spaceAbove = rect.top - gap - 12;
    const openUpward = spaceBelow < Math.min(estimatedHeight, 210) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      170,
      Math.min(320, openUpward ? spaceAbove : spaceBelow)
    );

    const minWidth = Math.max(rect.width, 210);
    const left = Math.min(
      Math.max(12, rect.left),
      Math.max(12, window.innerWidth - minWidth - 12)
    );

    setMenuStyle({
      position: 'fixed',
      left: `${left}px`,
      width: `${minWidth}px`,
      maxHeight: `${maxHeight}px`,
      ...(openUpward
        ? { bottom: `${window.innerHeight - rect.top + gap}px` }
        : { top: `${rect.bottom + gap}px` }),
    });
  }, [normalized.length, searchable]);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
    const idx = filteredOptions.findIndex((o) => o.value === String(value ?? ''));
    setActiveIndex(idx >= 0 ? idx : 0);
  }, [open, updateMenuPosition, filteredOptions, value]);

  useEffect(() => {
    if (!open || !searchable) return undefined;
    const frameId = requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frameId);
  }, [open, searchable]);

  useEffect(() => {
    if (!open) return undefined;

    function handleMouseDown(e) {
      if (
        triggerRef.current?.contains(e.target) ||
        menuRef.current?.contains(e.target)
      ) {
        return;
      }
      closeMenu(true);
    }

    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeMenu(true);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredOptions.length === 0 ? -1 : (prev + 1) % filteredOptions.length
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filteredOptions.length === 0
            ? -1
            : (prev - 1 + filteredOptions.length) % filteredOptions.length
        );
      } else if (e.key === 'Enter' && filteredOptions.length > 0) {
        const chosen =
          (activeIndex >= 0 && filteredOptions[activeIndex]) || filteredOptions[0];
        if (chosen) {
          e.preventDefault();
          onChange?.(chosen.value);
          closeMenu(false);
        }
      }
    }

    function handleViewportChange(e) {
      if (menuRef.current && e?.target && menuRef.current.contains(e.target)) {
        return;
      }
      updateMenuPosition();
    }

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open, filteredOptions, activeIndex, onChange, closeMenu, updateMenuPosition]);

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`custom-select-trigger ${open ? 'is-open' : ''} ${triggerClassName}`.trim()}
        onClick={() => {
          if (disabled) return;
          if (open) {
            closeMenu(true);
          } else {
            setSearchTerm('');
            setOpen(true);
          }
        }}
      >
        <span className={`custom-select-value ${displayLabel ? '' : 'is-placeholder'}`}>
          {displayLabel || placeholder}
        </span>
        <ChevronDown
          size={15}
          strokeWidth={1.75}
          className={`custom-select-chevron ${open ? 'is-rotated' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open &&
        menuStyle &&
        createPortal(
          <div
            ref={menuRef}
            className="custom-select-menu"
            style={menuStyle}
          >
            {searchable && (
              <div className="custom-select-search-wrap">
                <Search
                  size={14}
                  strokeWidth={1.75}
                  className="custom-select-search-icon"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  className="custom-select-search-input"
                  placeholder={searchPlaceholder}
                  aria-label={`Search ${ariaLabel || 'options'}`}
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setActiveIndex(0);
                  }}
                />
                {searchTerm && (
                  <button
                    type="button"
                    className="custom-select-search-clear"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchTerm('');
                      setActiveIndex(0);
                      searchInputRef.current?.focus();
                    }}
                  >
                    <X size={13} strokeWidth={1.85} />
                  </button>
                )}
              </div>
            )}

            <div
              role="listbox"
              aria-label={ariaLabel || placeholder}
              className="custom-select-options-list"
            >
              {filteredOptions.length === 0 ? (
                <div className="custom-select-empty">No matching options</div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === String(value ?? '');
                  const isHighlighted = idx === activeIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`custom-select-option ${isSelected ? 'is-selected' : ''} ${
                        isHighlighted && !isSelected ? 'is-highlighted' : ''
                      }`.trim()}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        onChange?.(opt.value);
                        closeMenu(false);
                      }}
                    >
                      <span>{opt.label}</span>
                      {opt.sublabel && (
                        <span className="custom-select-sublabel">{opt.sublabel}</span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
