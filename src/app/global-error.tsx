"use client";

export default function GlobalError() {
  return <html lang="pt-BR"><body style={{ fontFamily: "system-ui, sans-serif", color: "#17334d" }}><main style={{ maxWidth: 560, margin: "15vh auto", padding: 32 }}><h1>Não foi possível abrir a loja agora.</h1><p>Tente novamente em alguns instantes.</p><button onClick={() => window.location.reload()} style={{ padding: "12px 20px", cursor: "pointer" }}>Tentar novamente</button></main></body></html>;
}
