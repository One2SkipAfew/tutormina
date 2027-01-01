import { useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** A form section that can be folded away. Keeps long forms scannable without hiding anything. */
export default function Collapsible({
  title,
  badge,
  defaultOpen = true,
  children,
  icon,
}: {
  title: string;
  badge?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  icon?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`sch-collapsible ${open ? 'open' : ''}`}>
      <button type="button" className="sch-collapsible-head" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {icon && <span className="sch-collapsible-icon">{icon}</span>}
        <span className="sch-collapsible-title">{title}</span>
        {badge && <span className="sch-collapsible-badge">{badge}</span>}
        <ChevronDown size={20} className="sch-collapsible-chevron" />
      </button>
      {open && <div className="sch-collapsible-body">{children}</div>}
    </section>
  );
}
