import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CartProvider } from "@/components/cart/CartProvider";
import { StoreProvider } from "@/components/store/StoreProvider";
import { getRequestStore } from "@/lib/store/server";
import "@/styles/store.css";
import "@/styles/store-header.css";

export async function generateMetadata(): Promise<Metadata> {
  const store = await getRequestStore();
  return {
    icons: { icon: store.iconUrl },
    title: `${store.name} | Celulares e acessórios`,
    description: "Explore celulares e acessórios, monte seu carrinho e envie o pedido pelo WhatsApp.",
  };
}
export default async function RootLayout({ children }: { children: ReactNode }) {
  const store = await getRequestStore();
  return (
    <html lang="pt-BR">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&amp;display=swap"
        />
      </head>
      <body><StoreProvider key={store.id} store={store}><CartProvider key={store.id}>{children}</CartProvider></StoreProvider></body>
    </html>
  );
}
