"use client";
import { useStore } from "@/components/store/StoreProvider";

export function StoreLogo() {
  const store = useStore();
  const placeholder = !store.isLegacy && !store.logoPath;
  return <><img src={store.logoUrl} alt={store.name} width={placeholder ? 44 : 224} height={placeholder ? 44 : 80} />{placeholder && <span className="store-brand-name">{store.name}</span>}</>;
}
