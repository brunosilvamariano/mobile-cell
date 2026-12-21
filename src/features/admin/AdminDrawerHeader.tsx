import AdminIcon from "./AdminIcon";

type Props = {
  titleId: string;
  title: string;
  eyebrow: string;
  description?: string;
  busy?: boolean;
  onClose: () => void;
};

export default function AdminDrawerHeader({
  titleId,
  title,
  eyebrow,
  description,
  busy = false,
  onClose,
}: Props) {
  return (
    <header className="admin-drawer-heading">
      <div>
        <span className="admin-drawer-eyebrow">{eyebrow}</span>
        <h2 id={titleId}>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      <button
        className="admin-quiet admin-drawer-close"
        type="button"
        aria-label="Fechar"
        title="Fechar"
        disabled={busy}
        onClick={onClose}
      >
        <AdminIcon name="close" />
      </button>
    </header>
  );
}
