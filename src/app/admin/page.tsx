import AdminApp from "@/features/admin/AdminApp";
import { getRequestStore } from "@/lib/store/server";
export default async function AdminPage() {
  const store = await getRequestStore();
  return <AdminApp key={store.id} />;
}
