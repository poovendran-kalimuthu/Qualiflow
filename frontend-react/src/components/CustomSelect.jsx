import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

function isOptionalFocusable(el) {
  if (!el || typeof document === 'undefined') return false;
  if (el.dataset?.optional === 'true') return true;
  if (el.dataset?.required === 'true') return false;
  if (el.hasAttribute?.('required') || el.getAttribute?.('aria-required') === 'true') {
    return false;
  }
  const fieldWrap = el.closest?.('.auth-field, .iir-cell-field');
  const labelEl =
    (el.id && document.querySelector?.(`label[for="${el.id}"]`)) ||
    fieldWrap?.querySelector?.('label');
  const labelText = String(labelEl?.textContent || el.getAttribute?.('aria-label') || '').toLowerCase();
  if (labelText.includes('optional')) return true;
  if (labelText.includes('*')) return false;
  if (el.closest?.('[data-enter-skip-optional="true"]')) {
    return true;
  }
  return false;
}

export function focusAdjacentField(fromElement, step = 1, options = {}) {
  if (!fromElement || typeof document === 'undefined') return false;
  const selector =
    'input:not([disabled]):not([type="hidden"]):not(.custom-select-search-input):not(.iir-stepper-input), select:not([disabled]), textarea:not([disabled]), button.custom-select-trigger:not([disabled]), div.custom-select-trigger.is-multi:not(.is-disabled)';
  const scope = fromElement.closest('.iir-sheet, form, .panel, .ncr-capa-panel') || document.body;
  const focusables = Array.from(scope.querySelectorAll(selector)).filter(
    (el) => el.offsetParent !== null
  );
  const currentIdx = focusables.indexOf(fromElement);
  if (currentIdx === -1) return false;

  const skipOptional =
    options.skipOptional ?? Boolean(fromElement.closest?.('[data-enter-skip-optional="true"]'));

  let nextIdx = currentIdx + step;
  while (
    skipOptional &&
    nextIdx >= 0 &&
    nextIdx < focusables.length &&
    isOptionalFocusable(focusables[nextIdx])
  ) {
    nextIdx += step;
  }

  if (nextIdx >= 0 && nextIdx < focusables.length) {
    const nextEl = focusables[nextIdx];
    requestAnimationFrame(() => {
      nextEl.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      nextEl.focus({ preventScroll: true });
      if (typeof nextEl.select === 'function' && nextEl.tagName === 'INPUT') {
        nextEl.select();
      }
    });
    return true;
  }

  if (step > 0 && options.fallbackToSubmit) {
    const form = fromElement.closest?.('form');
    const submitBtn = form?.querySelector?.('button[type="submit"]:not([disabled])');
    if (submitBtn && submitBtn.offsetParent !== null) {
      if (options.submitOnLast && typeof form?.requestSubmit === 'function') {
        form.requestSubmit(submitBtn);
        return true;
      }
      requestAnimationFrame(() => submitBtn.focus());
      return true;
    }
  }
  return false;
}

export function focusNextField(fromElement, options = {}) {
  return focusAdjacentField(fromElement, 1, options);
}

export function focusPreviousField(fromElement, options = {}) {
  return focusAdjacentField(fromElement, -1, options);
}

export function handleFormEnterAdvance(e, options = {}) {
  if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) return;
  const target = e.target;
  if (!target || target.tagName === 'TEXTAREA') return;
  if (
    target.closest?.('.custom-select-menu') ||
    target.classList?.contains('custom-select-search-input') ||
    target.classList?.contains('custom-select-combobox-input')
  ) {
    return;
  }
  if (target.tagName === 'BUTTON' || target.classList?.contains('custom-select-trigger')) {
    return;
  }
  const form = target.closest?.('form');
  const closestSkip = target.closest?.('[data-enter-skip-optional]');
  const skipOptional =
    options.skipOptional ??
    (closestSkip ? closestSkip.getAttribute('data-enter-skip-optional') === 'true' : false);
  const moved = focusAdjacentField(target, e.shiftKey ? -1 : 1, {
    skipOptional,
    fallbackToSubmit: Boolean(form),
    ...options,
  });
  if (moved || form) {
    e.preventDefault();
  }
}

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
  inlineSearch = allowCustom,
  multiple = false,
  advanceOnEnter = false,
  required = false,
  dataOptional = false,
  disabled = false,
  triggerClassName = '',
  menuClassName = '',
  triggerPrefix = '',
  defaultOpen = false,
  onChange,
  onClose,
}) {
  const isInline = !multiple && Boolean(inlineSearch);
  const [open, setOpen] = useState(Boolean(defaultOpen) && !disabled);
  const [searchTerm, setSearchTerm] = useState('');
  const [hasTyped, setHasTyped] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const wrapperRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);

  const normalized = useMemo(() => options.map(normalizeOption), [options]);
  const selectedValues = useMemo(
    () => (multiple && Array.isArray(value) ? value.map((v) => String(v ?? '')) : []),
    [multiple, value]
  );
  const selectedSet = useMemo(() => new Set(selectedValues), [selectedValues]);
  const selectedMultiOptions = useMemo(
    () =>
      selectedValues.map(
        (val) => normalized.find((opt) => opt.value === val) || { value: val, label: val, sublabel: '' }
      ),
    [normalized, selectedValues]
  );

  const stringValue = multiple ? '' : String(value ?? '');
  const selectedOption = useMemo(
    () => (multiple ? null : normalized.find((opt) => opt.value === stringValue) || null),
    [multiple, normalized, stringValue]
  );
  const displayLabel = selectedOption
    ? selectedOption.label
    : !multiple && allowCustom && stringValue.trim()
      ? stringValue
      : '';

  const effectiveSearch = isInline ? (hasTyped ? searchTerm : '') : searchTerm;

  const filteredOptions = useMemo(() => {
    const term = effectiveSearch.trim().toLowerCase();
    const matched = !searchable || !term
      ? normalized
      : normalized.filter(
          (opt) =>
            opt.label.toLowerCase().includes(term) ||
            opt.sublabel.toLowerCase().includes(term)
        );
    if (!allowCustom || !term) return matched;
    const rawTerm = effectiveSearch.trim();
    const hasExactMatch = normalized.some(
      (opt) =>
        opt.value.toLowerCase() === term || opt.label.toLowerCase() === term
    );
    if (hasExactMatch) return matched;
    return [
      ...matched,
      { value: rawTerm, label: `Use "${rawTerm}"`, sublabel: 'Custom' },
    ];
  }, [normalized, searchable, effectiveSearch, allowCustom]);

  const closeMenu = useCallback(
    (notify = true) => {
      setOpen(false);
      setSearchTerm('');
      setHasTyped(false);
      if (notify) {
        onClose?.();
      }
    },
    [onClose]
  );

  const updateMenuPosition = useCallback(() => {
    const anchorEl = (isInline && wrapperRef.current) || triggerRef.current;
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const gap = 6;
    const searchAllowance = !isInline && searchable ? 48 : 12;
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
  }, [isInline, normalized.length, searchable]);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
    const idx = hasTyped
      ? 0
      : filteredOptions.findIndex((o) => o.value === stringValue);
    setActiveIndex(idx >= 0 ? idx : filteredOptions.length > 0 ? 0 : -1);
  }, [open, updateMenuPosition, filteredOptions, stringValue, hasTyped]);

  useEffect(() => {
    if (!open || isInline || !searchable) return undefined;
    const frameId = requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frameId);
  }, [open, isInline, searchable]);

  useEffect(() => {
    if (!open || activeIndex < 0 || !menuRef.current) return;
    const activeEl = menuRef.current.querySelector(`[data-option-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const commitValue = useCallback(
    (nextValue, advanceStep = 0) => {
      if (multiple) {
        const nextList = selectedSet.has(nextValue)
          ? selectedValues.filter((v) => v !== nextValue)
          : [...selectedValues, nextValue];
        onChange?.(nextList);
        return;
      }
      onChange?.(nextValue);
      closeMenu(false);
      if (advanceStep !== 0) {
        focusAdjacentField(triggerRef.current, advanceStep);
      }
    },
    [multiple, selectedSet, selectedValues, onChange, closeMenu]
  );

  useEffect(() => {
    if (!open) return undefined;

    function handleMouseDown(e) {
      if (
        wrapperRef.current?.contains(e.target) ||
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
      } else if (e.key === 'Tab') {
        closeMenu(true);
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
      } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const step = advanceOnEnter ? (e.shiftKey ? -1 : 1) : 0;
        if (filteredOptions.length > 0) {
          const chosen =
            (activeIndex >= 0 && filteredOptions[activeIndex]) || filteredOptions[0];
          if (chosen) {
            e.preventDefault();
            commitValue(chosen.value, step);
          }
        } else if (allowCustom && hasTyped && searchTerm.trim()) {
          e.preventDefault();
          commitValue(searchTerm.trim(), step);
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
  }, [
    open,
    filteredOptions,
    activeIndex,
    allowCustom,
    hasTyped,
    searchTerm,
    advanceOnEnter,
    commitValue,
    closeMenu,
    updateMenuPosition,
  ]);

  return (
    <>
      {isInline ? (
        <div
          ref={wrapperRef}
          className={`custom-select-combobox ${open ? 'is-open' : ''} ${
            disabled ? 'is-disabled' : ''
          } ${triggerClassName}`.trim()}
        >
          <input
            ref={triggerRef}
            id={id}
            type="text"
            role="combobox"
            autoComplete="off"
            disabled={disabled}
            aria-label={ariaLabel}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-autocomplete="list"
            aria-required={required || undefined}
            data-required={required ? 'true' : undefined}
            data-optional={dataOptional ? 'true' : undefined}
            placeholder={placeholder}
            className="custom-select-combobox-input"
            value={hasTyped ? searchTerm : displayLabel}
            onFocus={(e) => {
              if (disabled) return;
              const inputEl = e.currentTarget;
              if (!open) {
                setSearchTerm('');
                setHasTyped(false);
                setOpen(true);
              }
              requestAnimationFrame(() => inputEl?.select?.());
            }}
            onClick={(e) => {
              if (disabled) return;
              if (!open) {
                setSearchTerm('');
                setHasTyped(false);
                setOpen(true);
                e.currentTarget.select();
              }
            }}
            onChange={(e) => {
              setHasTyped(true);
              setSearchTerm(e.target.value);
              if (!open) setOpen(true);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && !open) {
                e.preventDefault();
                setSearchTerm('');
                setHasTyped(false);
                setOpen(true);
              } else if (
                e.key === 'Enter' &&
                !open &&
                advanceOnEnter &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey
              ) {
                e.preventDefault();
                focusAdjacentField(triggerRef.current, e.shiftKey ? -1 : 1);
              }
            }}
            onBlur={(e) => {
              const nextTarget = e.relatedTarget;
              if (
                nextTarget &&
                (wrapperRef.current?.contains(nextTarget) ||
                  menuRef.current?.contains(nextTarget))
              ) {
                return;
              }
              if (open) {
                closeMenu(true);
              }
            }}
          />
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label={`Toggle ${ariaLabel || 'options'}`}
            className="custom-select-combobox-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (disabled) return;
              if (open) {
                closeMenu(true);
              } else {
                setSearchTerm('');
                setHasTyped(false);
                setOpen(true);
                triggerRef.current?.focus();
              }
            }}
          >
            <ChevronDown
              size={15}
              strokeWidth={1.75}
              className={`custom-select-chevron ${open ? 'is-rotated' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>
      ) : multiple ? (
        <div
          ref={triggerRef}
          id={id}
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-disabled={disabled}
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-required={required || undefined}
          data-required={required ? 'true' : undefined}
          data-optional={dataOptional ? 'true' : undefined}
          className={`custom-select-trigger is-multi ${open ? 'is-open' : ''} ${
            disabled ? 'is-disabled' : ''
          } ${triggerClassName}`.trim()}
          onClick={() => {
            if (disabled) return;
            if (open) {
              closeMenu(true);
            } else {
              setSearchTerm('');
              setHasTyped(false);
              setOpen(true);
            }
          }}
          onKeyDown={(e) => {
            if (disabled) return;
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
              e.preventDefault();
              if (!open) {
                setSearchTerm('');
                setHasTyped(false);
                setOpen(true);
              }
            }
          }}
        >
          <div className="custom-select-multi-tags">
            {selectedMultiOptions.length > 0 ? (
              selectedMultiOptions.map((opt) => (
                <span key={opt.value} className="custom-select-tag">
                  <span>{opt.label}</span>
                  {!disabled && (
                    <button
                      type="button"
                      className="custom-select-tag-remove"
                      aria-label={`Remove ${opt.label}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onChange?.(selectedValues.filter((v) => v !== opt.value));
                      }}
                    >
                      <X size={11} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  )}
                </span>
              ))
            ) : (
              <span className="custom-select-value is-placeholder">{placeholder}</span>
            )}
          </div>
          <ChevronDown
            size={15}
            strokeWidth={1.75}
            className={`custom-select-chevron ${open ? 'is-rotated' : ''}`}
            aria-hidden="true"
          />
        </div>
      ) : (
        <button
          ref={triggerRef}
          id={id}
          type="button"
          disabled={disabled}
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-required={required || undefined}
          data-required={required ? 'true' : undefined}
          data-optional={dataOptional ? 'true' : undefined}
          className={`custom-select-trigger ${open ? 'is-open' : ''} ${triggerClassName}`.trim()}
          onClick={() => {
            if (disabled) return;
            if (open) {
              closeMenu(true);
            } else {
              setSearchTerm('');
              setHasTyped(false);
              setOpen(true);
            }
          }}
        >
          <span className={`custom-select-value ${displayLabel ? '' : 'is-placeholder'}`}>
            {displayLabel
              ? triggerPrefix
                ? `${triggerPrefix} ${displayLabel}`
                : displayLabel
              : placeholder}
          </span>
          <ChevronDown
            size={15}
            strokeWidth={1.75}
            className={`custom-select-chevron ${open ? 'is-rotated' : ''}`}
            aria-hidden="true"
          />
        </button>
      )}

      {open &&
        menuStyle &&
        createPortal(
          <div
            ref={menuRef}
            className={`custom-select-menu ${menuClassName}`.trim()}
            style={menuStyle}
            onMouseDown={(e) => {
              if ((isInline || multiple) && !e.target.closest('.custom-select-search-input')) {
                e.preventDefault();
              }
            }}
          >
            {!isInline && searchable && (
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
                  autoComplete="off"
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
              aria-multiselectable={multiple || undefined}
              aria-label={ariaLabel || placeholder}
              className="custom-select-options-list"
            >
              {filteredOptions.length === 0 ? (
                <div className="custom-select-empty">No matching options</div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = multiple
                    ? selectedSet.has(opt.value)
                    : opt.value === stringValue;
                  const isHighlighted = idx === activeIndex;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      type="button"
                      role="option"
                      data-option-idx={idx}
                      aria-selected={isSelected}
                      className={`custom-select-option ${isSelected ? 'is-selected' : ''} ${
                        isHighlighted && !isSelected ? 'is-highlighted' : ''
                      }`.trim()}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => commitValue(opt.value, advanceOnEnter ? 1 : 0)}
                    >
                      <span className="custom-select-option-main">
                        {multiple && (
                          <span
                            className={`custom-select-check ${isSelected ? 'is-checked' : ''}`}
                            aria-hidden="true"
                          >
                            {isSelected && <Check size={11} strokeWidth={2.5} />}
                          </span>
                        )}
                        <span>{opt.label}</span>
                      </span>
                      {opt.sublabel && (
                        <span className="custom-select-sublabel">{opt.sublabel}</span>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {multiple && (
              <div className="custom-select-multi-footer">
                <span className="custom-select-multi-count">
                  {selectedValues.length} selected
                </span>
                <div className="custom-select-multi-actions">
                  {selectedValues.length > 0 && (
                    <button
                      type="button"
                      className="btn-link-inline"
                      onClick={() => onChange?.([])}
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    className="custom-select-done-btn"
                    onClick={() => {
                      closeMenu(true);
                      if (advanceOnEnter) {
                        focusAdjacentField(triggerRef.current, 1);
                      }
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
