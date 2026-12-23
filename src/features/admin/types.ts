export type Member = {
  store_id: string;
  display_name?: string | null;
  user_id: string;
  email: string;
  role: "superadmin" | "owner" | "staff";
  active: boolean;
};
export type AdminProduct = {
  store_id: string;
  id: string;
  name: string;
  category: string;
  photos: string[];
  description: string;
  colors?: string[] | null;
  color_photos?: Record<string, string> | null;
  battery_health?: number | null;
  price: number | null;
  cost: number;
  stock: number;
  installment: number | null;
  months: number;
  warranty: string | null;
  active: boolean;
};
export type Order = {
  store_id: string;
  created_by?: string | null;
  seller_name?: string | null;
  id: string;
  customer: string;
  contact: string;
  status: "pending" | "confirmed" | "paid" | "cancelled";
  total: number;
  created_at: string;
  notes: string;
};
export type OrderEvent = { store_id: string; id: string; order_id: string; actor_name: string; previous_status: string | null; status: string; created_at: string };
export type Entry = {
  store_id: string;
  id: string;
  kind: "income" | "expense";
  amount: number;
  description: string;
  occurred_on: string;
  order_id: string | null;
};
export type Movement = {
  store_id: string;
  id: string;
  product_id: string;
  quantity: number;
  reason: string;
  created_at: string;
};
export type OrderItem = {
  store_id: string;
  id: string;
  order_id: string;
  product_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
};

export type StorefrontSettings = { phone: string; instagram: string; directions: string; google_reviews: string; address: string; city: string; hours: string; email: string };

export type BrandRow = StorefrontSettings & {
  store_id: string;
  display_name: string;
  logo_path: string | null;
};
