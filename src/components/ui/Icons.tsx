// Bootstrap Icons (MIT). Attribution: docs/licenses/bootstrap-icons.txt.
export function WhatsAppIcon() {
  return (
    <svg className="whatsapp-icon" width="28" height="28" viewBox="0 0 16 16" fill="currentColor" stroke="none" aria-hidden="true" focusable="false">
      <path d="M13.601 2.326A7.85 7.85 0 0 0 7.994 0C3.627 0 .068 3.558.064 7.926c0 1.399.366 2.76 1.057 3.965L0 16l4.204-1.102a7.9 7.9 0 0 0 3.79.965h.004c4.368 0 7.926-3.558 7.93-7.93A7.9 7.9 0 0 0 13.6 2.326zM7.994 14.521a6.6 6.6 0 0 1-3.356-.92l-.24-.144-2.494.654.666-2.433-.156-.251a6.56 6.56 0 0 1-1.007-3.505c0-3.626 2.957-6.584 6.591-6.584a6.56 6.56 0 0 1 4.66 1.931 6.56 6.56 0 0 1 1.928 4.66c-.004 3.639-2.961 6.592-6.592 6.592m3.615-4.934c-.197-.099-1.17-.578-1.353-.646-.182-.065-.315-.099-.445.099-.133.197-.513.646-.627.775-.114.133-.232.148-.43.05-.197-.1-.836-.308-1.592-.985-.59-.525-.985-1.175-1.103-1.372-.114-.198-.011-.304.088-.403.087-.088.197-.232.296-.346.1-.114.133-.198.198-.33.065-.134.034-.248-.015-.347-.05-.099-.445-1.076-.612-1.47-.16-.389-.323-.335-.445-.34-.114-.007-.247-.007-.38-.007a.73.73 0 0 0-.529.247c-.182.198-.691.677-.691 1.654s.71 1.916.81 2.049c.098.133 1.394 2.132 3.383 2.992.47.205.84.326 1.129.418.475.152.904.129 1.246.08.38-.058 1.171-.48 1.338-.943.164-.464.164-.86.114-.943-.049-.084-.182-.133-.38-.232" />
    </svg>
  );
}

export function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M46 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h12.4a10.6 10.6 0 0 1-4.6 7v5.7h7.4C43.5 37.2 46 31.4 46 24.5Z"
      />
      <path
        fill="#34A853"
        d="M24 47c6.2 0 11.4-2 15.2-5.8l-7.4-5.7a14 14 0 0 1-21-7.4H3.2v5.9A23 23 0 0 0 24 47Z"
      />
      <path
        fill="#FBBC05"
        d="M10.8 28.1a14 14 0 0 1 0-8.2V14H3.2a23 23 0 0 0 0 20Z"
      />
      <path
        fill="#EA4335"
        d="M24 10.1c3.4 0 6.4 1.1 8.8 3.4l6.6-6.6A23 23 0 0 0 3.2 14l7.6 5.9A14 14 0 0 1 24 10.1Z"
      />
    </svg>
  );
}

export function InstagramIcon() {
  return (
    <img
      className="instagram-icon"
      src="/zenatocell/instagram.svg"
      width="20"
      height="20"
      alt=""
    />
  );
}

export function Icon({ kind }: { kind: "bag" | "search" | "grid" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === "bag" && (
        <>
          <path d="M5 8h14l2 13H3L5 8Z" />
          <path d="M9 10V6a3 3 0 0 1 6 0v4" />
        </>
      )}
      {kind === "search" && (
        <>
          <circle cx="10.5" cy="10.5" r="5.5" />
          <path d="m15 15 5 5" />
        </>
      )}
      {kind === "grid" && (
        <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
      )}
    </svg>
  );
}
