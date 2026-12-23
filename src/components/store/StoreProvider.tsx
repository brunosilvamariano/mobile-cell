"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { StoreConfig } from "@/lib/store/types";

const StoreContext = createContext<StoreConfig | null>(null);

export function StoreProvider({ store, children }: { store: StoreConfig; children: ReactNode }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreConfig {
  const store = useContext(StoreContext);
  if (!store) throw new Error("A loja precisa ser identificada antes de abrir esta página.");
  return store;
}
