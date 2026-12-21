export type Member = {
  display_name?: string | null;
  user_id: string;
  email: string;
  role: "superadmin" | "owner" | "staff";
  active: boolean;
};
export type AdminProduct = {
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
export type OrderEvent = { id: string; order_id: string; actor_name: string; previous_status: string | null; status: string; created_at: string };
export type Entry = {
  id: string;
  kind: "income" | "expense";
  amount: number;
  description: string;
  occurred_on: string;
  order_id: string | null;
};
export type Movement = {
  id: string;
  product_id: string;
  quantity: number;
  reason: string;
  created_at: string;
};
export type OrderItem = {
  id: string;
  order_id: string;
  product_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
};

export type BrandRow = {
  id: boolean;
  display_name: string;
  logo_path: string | null;
};
