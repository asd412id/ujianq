import axios from 'axios';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FaTimes } from 'react-icons/fa';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';

const SearchSelect = ({ id, options = [], url = null, value, multiple = false, labelValue = 'id', labelText = 'text', placeholder = 'Pilih data', onChange }: any) => {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [dataOptions, setDataOptions] = useState(options);
  const [isFetching, setIsFetching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const wrapperRef = useRef(null);
  const searchInput = useRef(null);
  const debounceRef = useRef(null);
  const abortRef = useRef(null);
  const requestSeqRef = useRef(0);

  const isSameSelection = useCallback((a = [], b = []) => {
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

  const isSameOptions = useCallback((a = [], b = []) => {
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
    if (url) {
      setDataOptions([]);
    }
    setIsFetching(false);
    setHasSearched(false);
    setIsOpen(false);
  }, [cancelPending, url]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        resetState();
      }
    };

    const handleKeyDown = (event) => {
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

    if (isOpen) {
      cancelPending();
      setIsFetching(false);
      setHasSearched(false);
      setTimeout(() => {
        searchInput?.current?.focus();
      }, 0);
    }
  }, [cancelPending, isOpen, isSameSelection, labelValue, multiple, value]);

  useEffect(() => {
    if (!url) {
      setDataOptions((prev) => (isSameOptions(prev, options) ? prev : options));
    }
  }, [isSameOptions, options, url]);

  const toggleOptions = () => {
    if (isOpen) {
      resetState();
      return;
    }
    setIsOpen(true);
  };


  const selectOption = (option, event?: any) => {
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

  const handleSearch = (event) => {
    const q = event.target.value;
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
          } catch (error) {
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

  const filteredOptions = (url ? dataOptions : dataOptions.filter((option) =>
    String(option?.[labelText] ?? '').toLowerCase().includes(String(searchQuery ?? '').toLowerCase())
  ));

  const selectAllOptions = () => {
    setSelectedOptions(filteredOptions);
    onChange(filteredOptions);
  };

  const deselectAllOptions = () => {
    setSelectedOptions([]);
    onChange([]);
  };

  return (
    <div className="relative" ref={wrapperRef}>
      <button
        id={id}
        type="button"
        className="flex min-h-10 w-full items-center rounded-lg border border-input bg-card px-3 py-2 text-left text-sm text-foreground shadow-soft transition-colors focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
        onClick={toggleOptions}
      >
        {selectedOptions.length > 0
          ? <div className="flex gap-1 flex-wrap">{multiple ? selectedOptions.map((option, i) => {
            return <Badge key={i}>
              <div className='flex items-center gap-1'>
                <span>{option[labelText]}</span><FaTimes className='cursor-pointer' onClick={(event) => selectOption(option, event)} />
              </div>
            </Badge>
          }) : <div className="text-sm">{selectedOptions[0][labelText]}</div>}</div>
          : <span className="text-sm text-muted-foreground">{placeholder}</span>}
      </button>
      {isOpen && (
        <div className={`absolute z-50 my-1 w-full rounded-lg border border-border bg-popover text-sm text-popover-foreground shadow-lg top-full`}>
          <div className="options-list">
            {multiple &&
              <div className="flex justify-between px-4 pt-3 pb-2">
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
            }
            <div className="pb-2 pt-3 px-4">
              <Input
                ref={searchInput}
                value={searchQuery}
                onChange={handleSearch}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (filteredOptions.length === 1) {
                      selectOption(filteredOptions[0], e);
                    }
                  }
                }}
              />
            </div>
            <ul className='max-h-48 overflow-y-auto'>
              {!isFetching ?
                filteredOptions.length > 0 ? (
                  filteredOptions.map((option) => (
                    <li
                      key={option[labelValue]}
                      className={`cursor-pointer px-4 py-2 ${selectedOptions.find(
                        (selectedOption) =>
                          selectedOption[labelValue] === option[labelValue]
                      )
                        ? 'bg-muted'
                        : 'hover:bg-muted'
                        }`}
                      onClick={() => selectOption(option)}
                    >
                      {option[labelText]}
                    </li>
                  ))
                ) : (hasSearched ? <li className="px-4 py-2 text-muted-foreground">Data tidak ditemukan</li> : <li className="px-4 py-2 text-muted-foreground">Ketik untuk mencari data</li>) : <li className="px-4 py-2 text-muted-foreground">Mencari Data</li>
              }
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};

export default SearchSelect;
