import { useSyncExternalStore } from 'react';
import { getLxSnapshot, subscribeLxSources, type LxSourceView } from '../services/lxSources';

export function useLxSources(): LxSourceView[] {
  return useSyncExternalStore(subscribeLxSources, getLxSnapshot, getLxSnapshot);
}
