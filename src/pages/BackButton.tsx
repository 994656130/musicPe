import { ChevronLeft } from 'lucide-react';
import { useIsMobile } from '../hooks/useMediaQuery';
import { useApp } from '../state/store';

export function BackButton() {
  const isMobile = useIsMobile();
  const app = useApp();
  if (!isMobile) return null;
  return (
    <button type="button" className="icon-btn m-back" aria-label="返回" onClick={() => app.navigate({ kind: 'home' })}>
      <ChevronLeft size={19} />
    </button>
  );
}
