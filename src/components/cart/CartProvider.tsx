"use client";
import { createContext, useCallback, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useStore } from "@/components/store/StoreProvider";
import { cartKeys, persistStoreCart, privacyEventName, readPrivacyChoice, readStoreCart, type Cart, type PrivacyChange } from "./cart-storage";
const Context = createContext<{cart: Cart; setCart: Dispatch<SetStateAction<Cart>>; loaded: boolean} | null>(null);
export function CartProvider({ children }: { children: ReactNode }) {
  const store = useStore();
  const [state, setState] = useState({ storeId: store.id, cart: {} as Cart, loaded: false, remember: false });
  const current = state.storeId === store.id ? state : { storeId: store.id, cart: {} as Cart, loaded: false, remember: false };
  const setCart = useCallback<Dispatch<SetStateAction<Cart>>>((action) => {
    setState(previous => {
      if (previous.storeId !== store.id || !previous.loaded) return previous;
      return { ...previous, cart: typeof action === "function" ? action(previous.cart) : action };
    });
  }, [store.id]);
  useEffect(() => {
    let saved = { cart: {} as Cart, remember: false };
    try {
      saved = readStoreCart(localStorage, store);
    } catch {}
    setState({ storeId: store.id, ...saved, loaded: true });
    const onPrivacy = (event: Event) => {
      const detail = (event as CustomEvent<PrivacyChange>).detail;
      if (detail?.storeId !== store.id || typeof detail.rememberCart !== "boolean") return;
      setState(previous => previous.storeId === store.id ? { ...previous, remember: detail.rememberCart } : previous);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== cartKeys(store.id).privacy) return;
      let remember = false;
      try { remember = readPrivacyChoice(localStorage, store) === true; } catch {}
      setState(previous => previous.storeId === store.id ? { ...previous, remember } : previous);
    };
    window.addEventListener(privacyEventName, onPrivacy);
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener(privacyEventName, onPrivacy); window.removeEventListener("storage", onStorage); };
  }, [store.id, store.isLegacy]);
  useEffect(() => {
    if (state.storeId !== store.id || !state.loaded || !state.remember) return;
    try { persistStoreCart(localStorage, store, state.cart); } catch {}
  }, [state, store.id, store.isLegacy]);
  return <Context.Provider value={{cart: current.cart, setCart, loaded: current.loaded}}>{children}</Context.Provider>;
}
export function useCart() {
  const value = useContext(Context);
  if (!value) throw new Error("Carrinho não inicializado.");
  return value;
}
