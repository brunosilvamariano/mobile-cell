import type { AdminProduct, BrandRow, Member, Order, Entry, Movement, OrderItem, OrderEvent, StorefrontSettings, OrderInstallment, OrderPayment, OrderPaymentPlan, ReceiptMethod, PixSettings } from "@/features/admin/types";
import type { OperationTicket, OperationTicketItem, OperationTicketEvent, OperationReport, OperationTicketDetail, FinanceReport, OperationAction } from "@/features/admin/operations/types";
type Table<T> = { Row: T; Insert: Partial<T>; Update: Partial<T>; Relationships: [] };
type ProductArgs = { p_product: Record<string, unknown> };
type PrivateProductPricing = "card_fee_bps" | "card_fee_payer" | "installment_mode";
type MemberArgs = { p_email: string; p_display_name: string; p_role: string; p_active: boolean };
export type Database = {
  public: {
    Tables: {
      tenant_store_branding: Table<BrandRow>;
      tenant_products: Table<AdminProduct>;
      tenant_order_items: Table<OrderItem>;
      tenant_order_events: Table<OrderEvent>;
      tenant_order_installments: Table<OrderInstallment>;
      tenant_order_payments: Table<OrderPayment>;
      tenant_pix_settings: Table<PixSettings>;
      store_memberships: Table<Member>;
      tenant_orders: Table<Order>;
      tenant_financial_entries: Table<Entry>;
      tenant_stock_movements: Table<Movement>;
      tenant_operation_tickets: Table<OperationTicket>;
      tenant_operation_ticket_items: Table<OperationTicketItem>;
      tenant_operation_ticket_events: Table<OperationTicketEvent>;
      stores: Table<{ id: string; client_id: string; name: string; slug: string; domain: string | null; active: boolean; created_at: string; updated_at: string }>;
    };
    Views: {
      tenant_staff_products: { Row: Omit<AdminProduct, PrivateProductPricing>; Relationships: [] };
      tenant_staff_order_items: { Row: OrderItem; Relationships: [] };
      store_products: { Row: Omit<AdminProduct, "cost" | "stock" | "active" | "store_id" | PrivateProductPricing>; Relationships: [] };
      store_catalog: { Row: Omit<AdminProduct, "cost" | "stock" | "active" | PrivateProductPricing>; Relationships: [] };
    };
    Functions: {
      store_role: { Args: { p_store_id: string }; Returns: string | null };
      storefront_config: { Args: { p_store_id: string }; Returns: (StorefrontSettings & { id: string; name: string; slug: string; domain: string | null; logo_path: string | null })[] };
      tenant_configure_member: { Args: MemberArgs & { p_store_id: string }; Returns: undefined };
      tenant_save_branding: { Args: { p_store_id: string; p_display_name: string; p_logo_path: string | null }; Returns: undefined };
      tenant_save_storefront: { Args: { p_store_id: string; p_settings: Record<string, unknown> }; Returns: undefined };
      tenant_save_product: { Args: ProductArgs & { p_store_id: string }; Returns: undefined };
      tenant_save_product_versions: { Args: { p_store_id: string; p_products: Record<string, unknown>[] }; Returns: undefined };
      tenant_adjust_stock: { Args: { p_store_id: string; p_product_id: string; p_quantity: number; p_reason: string }; Returns: undefined };
      tenant_create_order: { Args: { p_store_id: string; p_customer: string; p_contact: string; p_notes: string; p_items: { product_id: string; quantity: number }[] }; Returns: string };
      tenant_create_order_v2: { Args: { p_store_id: string; p_customer: string; p_contact: string; p_notes: string; p_items: { product_id: string; quantity: number }[]; p_payment: OrderPaymentPlan }; Returns: string };
      tenant_receive_installment: { Args: { p_store_id: string; p_installment_id: string; p_paid_on: string; p_method: ReceiptMethod; p_request_id: string }; Returns: string };
      tenant_void_order_payment: { Args: { p_store_id: string; p_payment_id: string; p_reason: string }; Returns: undefined };
      tenant_save_pix_settings: { Args: { p_store_id: string; p_config: Record<string, unknown> }; Returns: undefined };
      tenant_transition_order: { Args: { p_store_id: string; p_id: string; p_status: string }; Returns: undefined };
      tenant_cancel_order: { Args: { p_store_id: string; p_id: string; p_reason: string }; Returns: undefined };
      tenant_create_operation_ticket: { Args: { p_store_id: string; p_ticket: Record<string, unknown> }; Returns: string };
      tenant_process_operation_ticket: { Args: { p_store_id: string; p_id: string; p_action: OperationAction; p_note?: string; p_date?: string }; Returns: undefined };
      tenant_operation_ticket_detail: { Args: { p_store_id: string; p_id: string }; Returns: OperationTicketDetail };
      tenant_operation_report: { Args: { p_store_id: string; p_from?: string | null; p_to?: string | null; p_kind?: string | null; p_status?: string | null; p_search?: string; p_offset?: number; p_limit?: number }; Returns: OperationReport };
      tenant_finance_report: { Args: { p_store_id: string; p_from?: string | null; p_to?: string | null; p_kind?: string | null; p_search?: string; p_offset?: number; p_limit?: number }; Returns: FinanceReport };
      tenant_add_financial_entry: { Args: { p_store_id: string; p_kind: string; p_amount: number; p_description: string; p_date: string }; Returns: undefined };
      tenant_set_member: { Args: { p_store_id: string; p_user_id: string; p_role: string; p_active: boolean }; Returns: undefined };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
