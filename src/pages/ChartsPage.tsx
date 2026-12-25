import { BarChart3 } from 'lucide-react';
import { useApp } from '../state/store';
import { EmptyState } from '../components/Cover';
import { PlaylistCard } from '../components/PlaylistCard';
import { BackButton } from './BackButton';

export function ChartsPage() {
  const app = useApp();
  const charts = app.feed?.charts ?? [];
  return (
    <div className="page">
      <div className="page-head">
        <BackButton />
        <h1 className="page-title">排行榜</h1>
      </div>
      {charts.length ? (
        <div className="pl-grid">
          {charts.map((pl) => (
            <PlaylistCard
              key={pl.id}
              playlist={pl}
              onOpen={(p) => app.navigate({ kind: 'playlist', platform: p.platform, rawId: p.rawId })}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          text={app.feedLoading ? '正在加载' : '暂无榜单'}
          actionLabel={app.feedLoading ? undefined : '登录账号'}
          onAction={() => app.openDialog('account')}
          icon={<BarChart3 size={20} />}
        />
      )}
    </div>
  );
}
