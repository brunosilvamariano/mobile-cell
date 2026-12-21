"use client";
import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
type Cart = Record<string, number>;
const Context = createContext<{cart: Cart; setCart: Dispatch<SetStateAction<Cart>>; loaded: boolean} | null>(null);
export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart>({});
  const [loaded, setLoaded] = useState(false);
  const [remember, setRemember] = useState(false);
  useEffect(() => {
    try {
      const allowed = JSON.parse(localStorage.getItem("zenatocell-privacy-v1") || "null")?.rememberCart === true;
      setRemember(allowed);
      if (allowed) {
        const saved = JSON.parse(localStorage.getItem("zenatocell-cart") || "{}");
        setCart(Object.fromEntries(Object.entries(saved).filter(([key, value]) => key.length < 240 && Number.isInteger(value) && Number(value) > 0 && Number(value) <= 99)) as Cart);
      }
    } catch {}
    setLoaded(true);
    const onPrivacy = (event: Event) => setRemember((event as CustomEvent<boolean>).detail);
    window.addEventListener("zenatocell-privacy", onPrivacy);
    return () => window.removeEventListener("zenatocell-privacy", onPrivacy);
  }, []);
  useEffect(() => {
    if (!loaded || !remember) return;
    try { localStorage.setItem("zenatocell-cart", JSON.stringify(cart)); } catch {}
  }, [cart, loaded, remember]);
  return <Context.Provider value={{cart, setCart, loaded}}>{children}</Context.Provider>;
}
export function useCart() {
  const value = useContext(Context);
  if (!value) throw new Error("Carrinho não inicializado.");
  return value;
}
