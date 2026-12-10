import React, { useCallback, useId, useMemo, useState } from 'react';
import { Loader2, MapPin, RotateCcw, Search, X } from 'lucide-react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { LatLngLiteral, RealPlace } from '../types/trip';
import { isValidLatLng, sanitizePlaceQuery } from '../utils/validation';

interface PlaceSearchInputProps {
  label: string;
  placeholder: string;
  biasCenter?: LatLngLiteral | null;
  actionLabel?: string;
  disabled?: boolean;
  onSelectPlace: (place: RealPlace) => void;
}

export const PlaceSearchInput: React.FC<PlaceSearchInputProps> = ({
  label,
  placeholder,
  biasCenter,
  disabled = false,
  onSelectPlace,
}) => {
  const inputId = useId();
  const placesLib = useMapsLibrary('places');

  const [inputValue, setInputValue] = useState('');
  const [fetchingDetails, setFetchingDetails] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const requestOptions = useMemo<Partial<google.maps.places.AutocompleteRequest>>(() => {
    const opts: Partial<google.maps.places.AutocompleteRequest> = {
      includedRegionCodes: ['in'],
      region: 'IN',
      language: 'en',
    };
    if (biasCenter) {
      opts.origin = biasCenter;
    }
    return opts;
  }, [biasCenter]);

  const sanitizedQuery = useMemo(() => sanitizePlaceQuery(inputValue, 120), [inputValue]);
  const { suggestions, isLoading, error, retry, resetSession } = useAutocompleteSuggestions(
    sanitizedQuery,
    requestOptions
  );

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;

      const place = suggestion.placePrediction.toPlace();
      setFetchingDetails(true);
      setDetailError(null);

      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
        });

        const loc = place.location;
        if (!loc) {
          setDetailError('Selected place did not include map coordinates.');
          setFetchingDetails(false);
          return;
        }

        const coords = { lat: loc.lat(), lng: loc.lng() };
        if (!isValidLatLng(coords)) {
          setDetailError('Selected place returned invalid coordinates.');
          setFetchingDetails(false);
          return;
        }

        const resolved: RealPlace = {
          placeId: place.id || suggestion.placePrediction.placeId || `${coords.lat},${coords.lng}`,
          name: sanitizePlaceQuery(
            place.displayName || suggestion.placePrediction.mainText?.text || 'Selected Location',
            140
          ),
          address: sanitizePlaceQuery(
            place.formattedAddress || suggestion.placePrediction.text.text,
            240
          ),
          location: coords,
        };

        setInputValue('');
        setFetchingDetails(false);
        resetSession();
        onSelectPlace(resolved);
      } catch (err: unknown) {
        const msg = String(err instanceof Error ? err.message : err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setFetchingDetails(false);
        setDetailError('Could not load details for this place. Please choose another result.');
      }
    },
    [placesLib, onSelectPlace, resetSession]
  );

  return (
    <div className="relative">
      <label htmlFor={inputId} className="block text-[11px] font-medium text-zinc-400 mb-1">
        {label}
      </label>

      <div className="relative flex items-center">
        <Search
          className="w-3.5 h-3.5 text-zinc-500 absolute left-3 pointer-events-none"
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="text"
          value={inputValue}
          disabled={disabled || fetchingDetails}
          onChange={(e) => {
            setDetailError(null);
            setInputValue(e.target.value);
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full pl-8 pr-8 py-2 text-xs bg-white/[0.04] border border-white/[0.1] focus:border-white/30 focus:bg-white/[0.06] focus:outline-none rounded-lg text-white placeholder:text-zinc-500 disabled:opacity-60 transition-colors"
        />

        {(isLoading || fetchingDetails) && (
          <Loader2
            className="w-3.5 h-3.5 text-zinc-300 animate-spin absolute right-3 pointer-events-none"
            aria-label="Searching places"
          />
        )}

        {!isLoading && !fetchingDetails && inputValue.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setInputValue('');
              setDetailError(null);
              resetSession();
            }}
            aria-label={`Clear ${label}`}
            className="absolute right-2 p-1 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {(error || detailError) && (
        <div
          role="alert"
          className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-amber-200 bg-amber-950/35 border border-amber-500/30 rounded-lg px-2.5 py-1.5"
        >
          <span className="truncate">
            {detailError ?? 'Place search could not complete. Check connection or quota.'}
          </span>
          {error && (
            <button
              type="button"
              onClick={retry}
              className="inline-flex items-center gap-1 text-amber-200 hover:text-white font-medium shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      {suggestions.length > 0 && (
        <ul
          role="listbox"
          aria-label={`${label} suggestions`}
          className="absolute z-40 left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-[#0D1119] border border-white/[0.12] rounded-xl shadow-2xl divide-y divide-white/[0.06] cockpit-scroll"
        >
          {suggestions.map((suggestion) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            const mainText = pred.mainText?.text || pred.text.text;
            const secondaryText = pred.secondaryText?.text || '';
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => {
                    void handleSelectSuggestion(suggestion);
                  }}
                  className="w-full text-left px-3 py-2.5 hover:bg-white/[0.06] transition-colors flex items-start gap-2.5 cursor-pointer"
                >
                  <MapPin
                    className="w-3.5 h-3.5 text-zinc-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-white truncate">{mainText}</div>
                    {secondaryText && (
                      <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                        {secondaryText}
                      </div>
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
