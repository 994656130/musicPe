import { BarChart3 } from 'lucide-react';
import { useApp } from '../state/store';
import { EmptyState } from '../components/Cover';
import { PlaylistCard } from '../components/PlaylistCard';
import { PlaylistGridSkeleton } from '../components/Skeletons';
import { BackButton } from './BackButton';

export function ChartsPage() {
  const app = useApp();
  const charts = app.feed?.charts ?? [];
  const showSkeleton = app.feedRefreshing || (!charts.length && app.feedLoading);

  return (
    <div className="page">
      <div className="page-head">
        <BackButton />
        <h1 className="page-title">排行榜</h1>
      </div>
      {showSkeleton ? (
        <PlaylistGridSkeleton count={10} />
      ) : charts.length ? (
        <div key={app.filter} className="pl-grid stage-enter">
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
          text="暂无榜单"
          actionLabel="登录账号"
          onAction={() => app.openDialog('account')}
          icon={<BarChart3 size={20} />}
        />
      )}
    </div>
  );
}
