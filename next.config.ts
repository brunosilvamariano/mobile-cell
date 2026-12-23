import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Keep the local integration server independent from a developer's running app.
  distDir: process.env.STOREFRONT_BUILD_DIRECTORY === "isolated" ? ".next-store-tests" : ".next",
  allowedDevOrigins: process.env.STOREFRONT_BUILD_DIRECTORY === "isolated" ? ["127.0.0.2", "127.0.0.3"] : undefined,
  // O site não tem versão por idioma; quem abrir /pt cai na loja.
  async redirects() {
    return [{ source: "/pt/:path*", destination: "/", permanent: false }];
  },
};

export default nextConfig;
