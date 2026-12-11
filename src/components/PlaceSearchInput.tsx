import React, { useEffect, useId, useRef, useState } from 'react';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { LatLngLiteral, RealPlace } from '../types/trip';

interface PlaceSearchInputProps {
  label: string;
  placeholder: string;
  biasCenter: LatLngLiteral | null;
  onSelectPlace: (place: RealPlace) => void;
  disabled?: boolean;
  initialValue?: string;
}

export const PlaceSearchInput: React.FC<PlaceSearchInputProps> = ({
  label,
  placeholder,
  biasCenter,
  onSelectPlace,
  disabled = false,
  initialValue = '',
}) => {
  const inputId = useId();
  const listId = useId();
  const [query, setQuery] = useState(initialValue);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const { suggestions, isLoading, error, resetSession } = useAutocompleteSuggestions(
    query,
    biasCenter
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectPlace = (place: RealPlace) => {
    setQuery(place.name);
    setIsOpen(false);
    setActiveIndex(-1);
    resetSession();
    onSelectPlace(place);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0) {
      e.preventDefault();
      handleSelectPlace(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <label
        htmlFor={inputId}
        className="block text-[11px] font-medium text-slate-400 mb-1"
      >
        {label}
      </label>
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" aria-hidden="true" />
        <input
          id={inputId}
          type="text"
          value={query}
          disabled={disabled}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            setActiveIndex(-1);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          role="combobox"
          aria-expanded={isOpen && suggestions.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          className="w-full pl-8 pr-7 py-2 text-xs bg-[#11141B] border border-[#232834] focus:border-[#3B82F6] focus:outline-none rounded-lg text-white placeholder:text-slate-500 disabled:opacity-50"
        />
        {isLoading ? (
          <Loader2 className="w-3.5 h-3.5 text-slate-400 animate-spin absolute right-2.5" aria-hidden="true" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setIsOpen(false);
              resetSession();
            }}
            aria-label={`Clear ${label}`}
            className="absolute right-2 text-slate-400 hover:text-white p-0.5"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {error && (
        <p className="text-[11px] text-amber-400 mt-1" role="alert">
          {error}
        </p>
      )}

      {isOpen && suggestions.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-40 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-[#151922] border border-[#2A303E] rounded-lg shadow-2xl divide-y divide-[#1E232E]"
        >
          {suggestions.map((place, idx) => (
            <li key={place.placeId} role="option" aria-selected={idx === activeIndex}>
              <button
                type="button"
                onClick={() => handleSelectPlace(place)}
                className={`w-full text-left px-3 py-2 flex items-start gap-2 text-xs transition-colors cursor-pointer ${
                  idx === activeIndex
                    ? 'bg-[#2563EB]/25 text-white'
                    : 'text-slate-200 hover:bg-[#1E2432]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 text-[#38BDF8] shrink-0 mt-0.5" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block font-medium text-white truncate">{place.name}</span>
                  <span className="block text-[11px] text-slate-400 truncate">{place.address}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
