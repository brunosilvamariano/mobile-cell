export const LEGACY_STORE_ID = "00000000-0000-4000-8000-000000000001";

/** Public store identity resolved on the server. It never authorizes private data. */
export type StoreConfig = {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  logoPath: string | null;
  logoUrl: string;
  iconUrl: string;
  phone: string;
  instagram: string;
  directions: string;
  googleReviews: string;
  address: string;
  city: string;
  hours: string;
  email: string;
  isLegacy: boolean;
};
