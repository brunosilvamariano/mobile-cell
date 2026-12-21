import { BrandProvider } from "@/features/admin/branding/BrandProvider";
import "@/styles/admin-auth.css";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/styles/admin.css";
import "@/styles/admin-products.css";
import "@/styles/admin-select.css";
import "@/styles/admin-studio.css";
export const metadata: Metadata = {
  title: "Administração | Áuria Mobile",
  robots: { index: false, follow: false },
};
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@400;500;600;700&display=swap"
        precedence="default"
      />
      <BrandProvider>{children}</BrandProvider>
    </>
  );
}
