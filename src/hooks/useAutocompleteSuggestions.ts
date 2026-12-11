import { useCallback, useEffect, useRef, useState } from 'react';
import { LatLngLiteral, RealPlace } from '../types/trip';
import { sanitizePlaceQuery } from '../utils/validation';

interface UseAutocompleteResult {
  suggestions: RealPlace[];
  isLoading: boolean;
  error: string | null;
  resetSession: () => void;
}

/**
 * Queries OpenStreetMap Nominatim forward place search with strict debouncing (>= 500ms),
 * minimum 3-character query length, and abort handling to comply with Nominatim usage policy.
 */
export function useAutocompleteSuggestions(
  input: string,
  biasCenter?: LatLngLiteral | null
): UseAutocompleteResult {
  const [suggestions, setSuggestions] = useState<RealPlace[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const resetSession = useCallback(() => {
    abortRef.current?.abort();
    setSuggestions([]);
    setIsLoading(false);
    setError(null);
  }, []);

  useEffect(() => {
    const cleaned = sanitizePlaceQuery(input);
    if (cleaned.length < 3) {
      abortRef.current?.abort();
      setSuggestions([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    const timer = window.setTimeout(async () => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setIsLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({ q: cleaned });
        if (biasCenter) {
          params.set('lat', String(biasCenter.lat));
          params.set('lng', String(biasCenter.lng));
        }
        const res = await fetch(`/api/osm/search?${params.toString()}`, {
          signal: ctrl.signal,
        });
        const data = (await res.json()) as { places?: RealPlace[]; error?: string };
        if (ctrl.signal.aborted) return;
        if (!res.ok) {
          setError(data.error ?? 'Search temporarily unavailable.');
          setSuggestions([]);
        } else {
          setSuggestions(Array.isArray(data.places) ? data.places : []);
        }
      } catch {
        if (!ctrl.signal.aborted) {
          setError('Unable to reach Nominatim place search right now.');
          setSuggestions([]);
        }
      } finally {
        if (!ctrl.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, 520);

    return () => {
      window.clearTimeout(timer);
    };
  }, [input, biasCenter?.lat, biasCenter?.lng]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  return { suggestions, isLoading, error, resetSession };
}
