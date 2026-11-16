import { useCallback, useEffect, useRef, useState } from "react";

const PUBLIC_PAGE_SIZE = 20;

interface PublicLink {
  id: string;
  title: string;
}

interface PublicLinksPage {
  data: PublicLink[];
  total: number;
  limit: number;
  offset: number;
}

/** Paged public link list for /links, loaded 20 at a time. */
export function usePublicLinks() {
  const [data, setData] = useState<PublicLink[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [isFetchingNextPage, setIsFetchingNextPage] = useState(false);
  const inFlight = useRef(false);

  const load = useCallback(async (offset: number) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (offset > 0) setIsFetchingNextPage(true);
    try {
      const res = await fetch(`/api/links?limit=${PUBLIC_PAGE_SIZE}&offset=${offset}`);
      if (!res.ok) throw new Error("Failed to fetch links");
      const page = (await res.json()) as PublicLinksPage;
      setData((prev) => (offset === 0 ? page.data : [...prev, ...page.data]));
      const next = page.offset + page.limit;
      setNextOffset(next < page.total ? next : null);
    } catch (e) {
      if (offset === 0) {
        setIsError(true);
        setError(e as Error);
      }
    } finally {
      inFlight.current = false;
      setIsLoading(false);
      setIsFetchingNextPage(false);
    }
  }, []);

  useEffect(() => {
    void load(0);
  }, [load]);

  const fetchNextPage = useCallback(() => {
    if (nextOffset !== null && nextOffset > 0) void load(nextOffset);
  }, [load, nextOffset]);

  return {
    data,
    isLoading,
    isError,
    error,
    hasNextPage: nextOffset !== null && nextOffset > 0,
    isFetchingNextPage,
    fetchNextPage,
  };
}
