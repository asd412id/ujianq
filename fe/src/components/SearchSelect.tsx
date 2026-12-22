import axios from 'axios';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { FaTimes } from 'react-icons/fa';
import { cn } from '../lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';

const DROPDOWN_GAP = 6;
const VIEWPORT_MARGIN = 8;
const DROPDOWN_MAX_HEIGHT = 360;
const DROPDOWN_MIN_HEIGHT = 140;
const DROPDOWN_MIN_WIDTH = 280;

const SearchSelect = ({
  id,
  options = [],
  url = null,
  value,
  multiple = false,
  labelValue = 'id',
  labelText = 'text',
  placeholder = 'Pilih data',
  onChange,
}: any) => {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [dataOptions, setDataOptions] = useState<any[]>(options);
  const [isFetching, setIsFetching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const optionLabel = useCallback((option: any) => String(option?.[labelText] ?? ''), [labelText]);

  const isSameSelection = useCallback((a: any[] = [], b: any[] = []) => {
    if (a === b) return true;
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;

    const keyOf = (list: any[]) =>
      list
        .map((v) => `${String(v?.[labelValue] ?? '')}\u0000${String(v?.[labelText] ?? '')}`)
        .sort();
    const aa = keyOf(a);
    const bb = keyOf(b);
    for (let i = 0; i < aa.length; i++) {
      if (aa[i] !== bb[i]) return false;
    }
    return true;
  }, [labelText, labelValue]);

  const isSameOptions = useCallback((a: any[] = [], b: any[] = []) => {
    if (a === b) return true;
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;

    const aa = a.map((v) => v?.[labelValue]).filter((v) => v !== undefined && v !== null).sort();
    const bb = b.map((v) => v?.[labelValue]).filter((v) => v !== undefined && v !== null).sort();
    if (aa.length !== bb.length) return false;
    for (let i = 0; i < aa.length; i++) {
      if (aa[i] !== bb[i]) return false;
    }
    return true;
  }, [labelValue]);

  const cancelPending = useCallback(() => {
    requestSeqRef.current += 1;
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const resetState = useCallback(() => {
    cancelPending();
    setSearchQuery('');
    setActiveIndex(-1);
    if (url) {
      setDataOptions([]);
    }
    setIsFetching(false);
    setHasSearched(false);
    setIsOpen(false);
  }, [cancelPending, url]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapperRef.current?.contains(target) || dropdownRef.current?.contains(target)) {
        return;
      }
      resetState();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        resetState();
      }
    };

    window.addEventListener('click', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      cancelPending();
      window.removeEventListener('click', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [cancelPending, resetState]);

  useEffect(() => {
    const nextSelected = (() => {
      if (multiple) {
        return Array.isArray(value) ? value : [];
      }
      return value ? [value] : [];
    })();

    setSelectedOptions((prev) => (isSameSelection(prev, nextSelected) ? prev : nextSelected));
  }, [isSameSelection, multiple, value]);

  useEffect(() => {
    if (!isOpen) return;
    cancelPending();
    setIsFetching(false);
    setHasSearched(false);
    const timer = setTimeout(() => {
      searchInput.current?.focus();
    }, 0);
    return () => clearTimeout(timer);
  }, [cancelPending, isOpen]);

  useEffect(() => {
    if (!url) {
      setDataOptions((prev) => (isSameOptions(prev, options) ? prev : options));
    }
  }, [isSameOptions, options, url]);

  // Render the dropdown inside the nearest dialog so Radix focus/dismiss handling
  // keeps working, then let it overflow the dialog box instead of being clipped.
  useEffect(() => {
    if (!isOpen) {
      setPortalTarget(null);
      setDropdownStyle(null);
      return;
    }
    const dialog = wrapperRef.current?.closest('[role="dialog"]') as HTMLElement | null;
    setPortalTarget(dialog ?? document.body);
    if (!dialog) return;
    const previousOverflow = dialog.style.overflow;
    dialog.style.overflow = 'visible';
    return () => {
      dialog.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  const updateDropdownPosition = useCallback(() => {
    const trigger = wrapperRef.current;
    if (!trigger || !portalTarget) return;

    const triggerRect = trigger.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const spaceBelow = viewportHeight - triggerRect.bottom - DROPDOWN_GAP - VIEWPORT_MARGIN;
    const spaceAbove = triggerRect.top - DROPDOWN_GAP - VIEWPORT_MARGIN;
    const placeAbove = spaceBelow < DROPDOWN_MIN_HEIGHT && spaceAbove > spaceBelow;
    const available = Math.max(placeAbove ? spaceAbove : spaceBelow, DROPDOWN_MIN_HEIGHT);
    const maxHeight = Math.min(DROPDOWN_MAX_HEIGHT, available);
    const width = Math.min(
      Math.max(triggerRect.width, DROPDOWN_MIN_WIDTH),
      viewportWidth - VIEWPORT_MARGIN * 2,
    );
    const left = Math.min(
      Math.max(triggerRect.left, VIEWPORT_MARGIN),
      viewportWidth - width - VIEWPORT_MARGIN,
    );

    const isBody = portalTarget === document.body;
    const containerRect = isBody ? { left: 0, top: 0 } : portalTarget.getBoundingClientRect();
    const style: React.CSSProperties = {
      position: isBody ? 'fixed' : 'absolute',
      left: left - containerRect.left,
      top: placeAbove
        ? triggerRect.top - DROPDOWN_GAP - containerRect.top
        : triggerRect.bottom + DROPDOWN_GAP - containerRect.top,
      width,
      maxHeight,
      zIndex: 100,
    };
    if (placeAbove) {
      style.transform = 'translateY(-100%)';
    }
    setDropdownStyle(style);
  }, [portalTarget]);

  useLayoutEffect(() => {
    if (!isOpen || !portalTarget) return;
    updateDropdownPosition();
    window.addEventListener('resize', updateDropdownPosition);
    window.addEventListener('scroll', updateDropdownPosition, true);
    return () => {
      window.removeEventListener('resize', updateDropdownPosition);
      window.removeEventListener('scroll', updateDropdownPosition, true);
    };
  }, [isOpen, portalTarget, updateDropdownPosition]);

  const toggleOptions = () => {
    if (isOpen) {
      resetState();
      return;
    }
    const selectedId = selectedOptions[0]?.[labelValue];
    const candidates = url ? dataOptions : (Array.isArray(options) ? options : []);
    const selectedIndex = selectedId === undefined || selectedId === null
      ? -1
      : (Array.isArray(candidates) ? candidates : []).findIndex((o: any) => o?.[labelValue] === selectedId);
    setActiveIndex(selectedIndex);
    setIsOpen(true);
  };

  const selectOption = (option: any, event?: any) => {
    if (multiple) {
      const isSelected = selectedOptions.find(
        (selectedOption) => selectedOption[labelValue] === option[labelValue]
      );

      if (isSelected) {
        const updatedOptions = selectedOptions.filter(
          (selectedOption) => selectedOption[labelValue] !== option[labelValue]
        );
        setSelectedOptions(updatedOptions);
        onChange(updatedOptions);
      } else {
        setSelectedOptions([...selectedOptions, option]);
        onChange([...selectedOptions, option]);
      }
    } else {
      setSelectedOptions([option]);
      onChange(option);
      resetState();
    }

    event?.stopPropagation();
  };

  const handleSearch = (event: React.ChangeEvent<HTMLInputElement>) => {
    const q = event.target.value;
    setActiveIndex(-1);
    if (url) {
      cancelPending();
      if (q !== '') {
        const requestSeq = requestSeqRef.current;
        setIsFetching(true);
        setHasSearched(false);
        debounceRef.current = setTimeout(async () => {
          const controller = new AbortController();
          abortRef.current = controller;
          try {
            const res = await axios.get(url + `?search=${encodeURIComponent(q)}`, { signal: controller.signal });
            if (requestSeqRef.current !== requestSeq) return;
            setDataOptions(Array.isArray(res.data) ? res.data : []);
          } catch (error: any) {
            if (requestSeqRef.current !== requestSeq) return;
            if (error?.name !== 'CanceledError' && error?.code !== 'ERR_CANCELED') {
              setDataOptions([]);
            }
          } finally {
            if (requestSeqRef.current === requestSeq) {
              setIsFetching(false);
              setHasSearched(true);
            }
          }
        }, 300);
      } else {
        setIsFetching(false);
        setHasSearched(false);
        setDataOptions([]);
      }
    } else {
      setHasSearched(q !== '');
    }
    setSearchQuery(q);
  };

  const filteredOptions = useMemo(() => {
    const base = Array.isArray(dataOptions) ? dataOptions : [];
    if (url) return base;
    const q = String(searchQuery ?? '').toLowerCase();
    return base.filter((option) =>
      optionLabel(option).toLowerCase().includes(q)
    );
  }, [dataOptions, optionLabel, searchQuery, url]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filteredOptions.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % filteredOptions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filteredOptions.length === 0) return;
      setActiveIndex((prev) => (prev <= 0 ? filteredOptions.length - 1 : prev - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (activeIndex >= 0 && filteredOptions[activeIndex]) {
        selectOption(filteredOptions[activeIndex], event);
      } else if (filteredOptions.length === 1) {
        selectOption(filteredOptions[0], event);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      resetState();
    }
  };

  useEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    const el = optionRefs.current[activeIndex];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, filteredOptions.length, isOpen, portalTarget]);

  const selectAllOptions = () => {
    setSelectedOptions(filteredOptions);
    onChange(filteredOptions);
  };

  const deselectAllOptions = () => {
    setSelectedOptions([]);
    onChange([]);
  };

  const selectedFirst = selectedOptions[0];

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-input bg-card px-3 py-2 text-left text-sm text-foreground shadow-soft transition-colors focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
        onClick={toggleOptions}
      >
        <div className="min-w-0 flex-1">
          {selectedOptions.length > 0 ? (
            multiple ? (
              <div className="flex flex-wrap gap-1">
                {selectedOptions.map((option, index) => (
                  <Badge key={`${String(option?.[labelValue] ?? '')}-${index}`}>
                    <div className="flex items-center gap-1">
                      <span className="max-w-[12rem] truncate">{optionLabel(option)}</span>
                      <FaTimes className="cursor-pointer" onClick={(event) => selectOption(option, event)} />
                    </div>
                  </Badge>
                ))}
              </div>
            ) : (
              <span className="block truncate">{optionLabel(selectedFirst)}</span>
            )
          ) : (
            <span className="block truncate text-muted-foreground">{placeholder}</span>
          )}
        </div>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
      {isOpen && portalTarget && createPortal(
        <div
          ref={dropdownRef}
          data-search-select-dropdown=""
          className="flex flex-col overflow-hidden rounded-lg border border-border bg-popover text-sm text-popover-foreground shadow-lg"
          style={dropdownStyle ?? { position: 'fixed', visibility: 'hidden' }}
        >
          {multiple && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
              <Button
                type="button"
                size='sm'
                variant='default'
                onClick={selectAllOptions}
                disabled={filteredOptions.length === 0}
              >
                Pilih Semua
              </Button>
              <Button
                type="button"
                size='sm'
                variant='secondary'
                onClick={deselectAllOptions}
                disabled={selectedOptions.length === 0}
              >
                Hapus Semua Pilihan
              </Button>
            </div>
          )}
          <div className="shrink-0 p-2 pb-1">
            <Input
              ref={searchInput}
              value={searchQuery}
              onChange={handleSearch}
              onKeyDown={handleKeyDown}
              placeholder="Cari..."
              aria-label="Cari data"
            />
          </div>
          <ul
            role="listbox"
            aria-multiselectable={multiple || undefined}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1"
          >
            {!isFetching ?
              filteredOptions.length > 0 ? (
                filteredOptions.map((option, index) => {
                  const selected = selectedOptions.some(
                    (selectedOption) => selectedOption?.[labelValue] === option?.[labelValue]
                  );
                  const active = index === activeIndex;
                  return (
                    <li
                      key={`${String(option?.[labelValue] ?? '')}-${index}`}
                      ref={(el) => { optionRefs.current[index] = el; }}
                      role="option"
                      aria-selected={selected}
                      title={optionLabel(option)}
                      className={cn(
                        'flex cursor-pointer items-center justify-between gap-2 px-4 py-2 transition-colors',
                        selected
                          ? 'bg-accent font-medium text-accent-foreground'
                          : active
                            ? 'bg-muted'
                            : 'hover:bg-muted'
                      )}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => selectOption(option)}
                    >
                      <span className="min-w-0 flex-1 truncate">{optionLabel(option)}</span>
                      {selected && <Check className="h-4 w-4 shrink-0" />}
                    </li>
                  );
                })
              ) : (
                <li className="px-4 py-2 text-muted-foreground">
                  {hasSearched ? 'Data tidak ditemukan' : 'Ketik untuk mencari data'}
                </li>
              ) : (
                <li className="px-4 py-2 text-muted-foreground">Mencari Data</li>
              )}
          </ul>
        </div>,
        portalTarget
      )}
    </div>
  );
};

export default SearchSelect;
