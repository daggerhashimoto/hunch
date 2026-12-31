import { useCallback, useEffect, useRef, useState } from "react";
import { fetchPortfolio, fetchState } from "./api";
import { available } from "./market";

export function useLive(address) {
  const [state, setState] = useState(null);
  const [portfolio, setPortfolio] = useState(null);
  const [offline, setOffline] = useState(false);
  const [accountError, setAccountError] = useState(false);
  const request = useRef(0);
  const updated = useRef(0);
  const accept = useCallback((data) => {
    if (!data?.markets || !data.stats) throw Error("No market data");
    updated.current = Math.max(updated.current, data.updatedAt);
    setOffline(false);
    setState((prev) => (prev?.updatedAt > data.updatedAt ? prev : data));
  }, []);
  const refresh = useCallback(async () => {
    try {
      accept(await fetchState());
    } catch {
      setOffline(true);
    }
  }, [accept]);
  useEffect(() => {
    refresh();
    const stream = new EventSource((import.meta.env.VITE_API_BASE || "") + "/api/stream");
    stream.onmessage = (e) => {
      if (!navigator.onLine) return;
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === "state") accept(msg.state);
        if (msg.type === "unavailable") setOffline(true);
      } catch {
        setOffline(true);
      }
    };
    // Mobile browsers can suspend a stream without closing it on screen lock.
    const resume = () => {
      if (
        !document.hidden &&
        navigator.onLine &&
        (stream.readyState !== EventSource.OPEN || Date.now() - updated.current > 25000)
      ) {
        refresh();
      }
    };
    const disconnected = () => {
      updated.current = 0;
      setOffline(true);
    };
    stream.onerror = disconnected;
    const timer = setInterval(resume, 15000);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("offline", disconnected);
    window.addEventListener("online", refresh);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("online", refresh);
      clearInterval(timer);
      stream.close();
    };
  }, [refresh, accept]);
  const reload = useCallback(async () => {
    const id = ++request.current;
    if (!address) {
      setPortfolio(null);
      setAccountError(false);
      return;
    }
    try {
      const data = await fetchPortfolio(address);
      if (data?.address !== address) throw Error("Account unavailable");
      if (id === request.current) {
        setPortfolio(data);
        setAccountError(false);
      }
    } catch {
      if (id === request.current) setAccountError(true);
    }
  }, [address]);
  useEffect(() => {
    reload();
    return () => {
      request.current++;
    };
  }, [reload, state?.updatedAt]);
  const pf = address && portfolio?.address === address ? portfolio : null;
  const markets = state?.markets || [];
  return { state, markets, pf, offline, accountError, reload, refresh, free: available(pf, markets) };
}
