import { BrandProvider } from "@/features/admin/branding/BrandProvider";
import "@/styles/admin-auth.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getRequestStore } from "@/lib/store/server";
import "@/styles/admin.css";
import "@/styles/admin-products.css";
import "@/styles/admin-select.css";
import "@/styles/admin-studio.css";
export async function generateMetadata(): Promise<Metadata> {
  const store = await getRequestStore();
  return { title: `Administração | ${store.name}`, robots: { index: false, follow: false } };
}
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const store = await getRequestStore();
  return (
    <>
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@400;500;600;700&display=swap"
        precedence="default"
      />
      <BrandProvider key={store.id}>{children}</BrandProvider>
    </>
  );
}
