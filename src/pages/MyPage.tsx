import { ChevronRight, Download, Heart, Play, Settings, User } from 'lucide-react';
import { useApp } from '../state/store';
import { Cover, EmptyState, PlatformDot } from '../components/Cover';
import { PlaylistCard } from '../components/PlaylistCard';
import { formatCount } from '../utils/format';

export function MyPage() {
  const app = useApp();
  const logged = app.accounts.filter((a) => a.isLoggedIn);
  const main = logged[0];
  const likedList = [...app.liked.values()];

  const playLiked = () => {
    if (likedList.length) app.playTrack(likedList[0], likedList);
    else app.showToast('还没有喜欢的歌曲');
  };

  return (
    <div className="m-page">
      <div className="m-my-head">
        <button type="button" className="m-my-profile min0" onClick={() => app.openDialog('account')}>
          <Cover url={main?.avatarUrl ?? null} className="m-my-avatar" iconSize={26} />
          <span className="min0">
            <span className="m-my-name ellipsis">{main?.nickname ?? '未登录'}</span>
            <span className="m-badges">
              {logged.length > 0 ? (
                logged.map((a) => (
                  <span key={a.platform} className="m-badge">
                    <PlatformDot platform={a.platform} size={6} />
                    {a.vipLabel ?? (a.platform === 'netease' ? '网易云' : 'QQ音乐')}
                  </span>
                ))
              ) : (
                <span className="m-badge as-link">
                  <User size={11} />
                  登录账号
                </span>
              )}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="icon-btn m-my-settings"
          aria-label="设置"
          onClick={() => app.openDialog('settings')}
        >
          <Settings size={18} />
        </button>
      </div>

      <div className="m-duo">
        <button type="button" className="m-stat-card m-like-card" onClick={playLiked}>
          <span className="m-stat-top">
            <span className="m-like-tile">
              <Heart size={15} />
            </span>
            <span className="m-like-play">
              <Play size={11} fill="currentColor" />
            </span>
          </span>
          <span className="m-card-meta min0">
            <span className="m-card-title">我喜欢</span>
            <span className="m-card-sub ellipsis">
              {likedList.length ? `${formatCount(likedList.length)} 首单曲` : '还没有歌曲'}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="m-stat-card m-recent-card"
          onClick={() => app.navigate({ kind: 'recent' })}
        >
          <span className="m-recent-covers">
            {app.recent.slice(0, 3).map((t, i) => (
              <Cover key={`${t.id}-${i}`} url={t.coverUrl} className="m-recent-thumb" iconSize={12} />
            ))}
          </span>
          <span className="m-card-meta min0">
            <span className="m-card-title">最近播放</span>
            <span className="m-card-sub ellipsis">{app.recent.length ? `${app.recent.length} 首` : '还没有记录'}</span>
          </span>
        </button>
      </div>

      <button type="button" className="m-row-link" onClick={() => app.navigate({ kind: 'cache' })}>
        <span className="m-row-icon">
          <Download size={16} />
        </span>
        <span className="m-row-label min0">本地缓存</span>
        <ChevronRight size={16} />
      </button>

      <section className="m-section">
        <div className="m-section-head">
          <h2 className="m-h2">
            创建的歌单
            <span className="m-h2-count tnum">{app.playlists.length}</span>
          </h2>
        </div>
        {app.playlists.length ? (
          <div className="m-pl-grid">
            {app.playlists.map((pl) => (
              <PlaylistCard
                key={pl.id}
                playlist={pl}
                onOpen={(p) => app.navigate({ kind: 'playlist', platform: p.platform, rawId: p.rawId })}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            text={logged.length ? '还没有歌单' : '登录后查看你的歌单'}
            actionLabel={logged.length ? undefined : '登录账号'}
            onAction={() => app.openDialog('account')}
            icon={<Heart size={20} />}
          />
        )}
      </section>
    </div>
  );
}
