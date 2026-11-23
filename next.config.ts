import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // O site não tem versão por idioma; quem abrir /pt cai na loja.
  async redirects() {
    return [{ source: "/pt/:path*", destination: "/", permanent: false }];
  },
};

export default nextConfig;
