"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getSupabase } from "@/lib/supabase/browser";
import { useStore } from "@/components/store/StoreProvider";
import type { StorefrontSettings } from "../types";
export type StoreBrand = { displayName: string; logoPath: string | null; logoUrl: string };
type Context = { brand: StoreBrand; settings: StorefrontSettings; available: boolean; loading: boolean; reload: () => Promise<void> };
const BrandContext = createContext<Context | null>(null);
export function BrandProvider({ children }: { children: ReactNode }) {
  const store = useStore();
  const initial = useMemo(() => ({ brand: { displayName: store.name, logoPath: store.logoPath, logoUrl: store.logoPath ? store.logoUrl : store.iconUrl }, settings: { phone: store.phone, instagram: store.instagram, directions: store.directions, google_reviews: store.googleReviews, address: store.address, city: store.city, hours: store.hours, email: store.email } }), [store.id, store.name, store.logoPath, store.logoUrl, store.iconUrl, store.phone, store.instagram, store.directions, store.googleReviews, store.address, store.city, store.hours, store.email]);
  const [brand, setBrand] = useState<StoreBrand>(initial.brand), [settings, setSettings] = useState<StorefrontSettings>(initial.settings), [available, setAvailable] = useState(false), [loading, setLoading] = useState(true);
  const revision = useRef(0);
  const reload = useCallback(async () => {
    const request = ++revision.current;
    setLoading(true);
    const client = getSupabase(store.id);
    if (!client) { setAvailable(false); setLoading(false); return; }
    try {
      const { data, error } = await client.from("tenant_store_branding").select("*").eq("store_id", store.id).maybeSingle();
      if (request !== revision.current) return;
      if (error) { setBrand(initial.brand); setSettings(initial.settings); setAvailable(false); return; }
      if (!data) { setBrand(initial.brand); setSettings(initial.settings); setAvailable(true); return; }
      const legacyBrand = store.isLegacy && data.display_name === "ZenatoCell";
      setBrand({ displayName: legacyBrand ? initial.brand.displayName : data.display_name, logoPath: legacyBrand ? null : data.logo_path, logoUrl: data.logo_path && !legacyBrand ? client.storage.from("brand-assets").getPublicUrl(data.logo_path).data.publicUrl : store.iconUrl });
      setSettings({ phone: data.phone ?? initial.settings.phone, instagram: data.instagram ?? initial.settings.instagram, directions: data.directions ?? initial.settings.directions, google_reviews: data.google_reviews ?? initial.settings.google_reviews, address: data.address ?? initial.settings.address, city: data.city ?? initial.settings.city, hours: data.hours ?? initial.settings.hours, email: data.email ?? initial.settings.email });
      setAvailable(true);
    } catch { if (request === revision.current) { setBrand(initial.brand); setSettings(initial.settings); setAvailable(false); } }
    finally { if (request === revision.current) setLoading(false); }
  }, [store.id, store.isLegacy, store.iconUrl, initial]);
  useEffect(() => { setBrand(initial.brand); setSettings(initial.settings); void reload(); return () => { revision.current++; }; }, [initial, reload]);
  return <BrandContext.Provider value={{ brand, settings, available, loading, reload }}>{children}</BrandContext.Provider>;
}
export function useBrand() { const value = useContext(BrandContext); if (!value) throw new Error("A identidade da loja não foi inicializada."); return value; }
