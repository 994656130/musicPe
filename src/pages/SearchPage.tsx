import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import * as api from '../services/tauri';
import { useApp, type Filter } from '../state/store';
import type { Platform, Playlist, Track } from '../types/music';
import { EmptyState } from '../components/Cover';
import { TrackRow } from '../components/TrackRow';
import { PlaylistCard } from '../components/PlaylistCard';
import { mixLists } from '../utils/format';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'netease', label: '网易云' },
  { key: 'qqmusic', label: 'QQ音乐' },
];

export function SearchPage() {
  const app = useApp();
  const [keyword, setKeyword] = useState('');
  const [tab, setTab] = useState<'tracks' | 'playlists'>('tracks');
  const [result, setResult] = useState<{ tracks: Track[]; playlists: Playlist[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const seqRef = useRef(0);

  useEffect(() => {
    const kw = keyword.trim();
    if (!kw) {
      seqRef.current += 1;
      setResult(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const seq = ++seqRef.current;
    const timer = window.setTimeout(() => {
      const targets: Platform[] = app.filter === 'all' ? ['netease', 'qqmusic'] : [app.filter];
      void Promise.allSettled(targets.map((p) => api.searchMusic(p, kw, 24))).then((results) => {
        if (seq !== seqRef.current) return;
        const ok = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
        setResult({
          tracks: mixLists(ok.map((x) => x.tracks)),
          playlists: mixLists(ok.map((x) => x.playlists)),
        });
        setLoading(false);
      });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [keyword, app.filter]);

  const tracks = result?.tracks ?? [];
  const playlists = result?.playlists ?? [];

  return (
    <div className="page search-page">
      <div className="search-bar">
        <Search size={17} />
        <input
          className="search-input min0"
          value={keyword}
          placeholder="搜索歌曲、歌手、歌单"
          onChange={(e) => setKeyword(e.target.value)}
        />
        {keyword && (
          <button type="button" className="icon-btn sm" aria-label="清空" onClick={() => setKeyword('')}>
            <X size={15} />
          </button>
        )}
      </div>

      <div className="search-tools">
        <div className="seg" role="tablist" aria-label="平台筛选">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={app.filter === f.key}
              className={`seg-btn${app.filter === f.key ? ' on' : ''}`}
              onClick={() => app.setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="search-tabs">
          <button type="button" className={tab === 'tracks' ? 'on' : ''} onClick={() => setTab('tracks')}>
            单曲
          </button>
          <button type="button" className={tab === 'playlists' ? 'on' : ''} onClick={() => setTab('playlists')}>
            歌单
          </button>
        </div>
      </div>

      {loading && !result ? (
        <p className="page-hint">搜索中</p>
      ) : !result ? (
        <EmptyState text="搜索歌曲、歌手、歌单" icon={<Search size={20} />} />
      ) : tab === 'tracks' ? (
        tracks.length ? (
          <ul className="track-list">
            {tracks.map((track, i) => (
              <TrackRow
                key={`${track.id}-${i}`}
                track={track}
                index={i + 1}
                active={app.currentTrack?.id === track.id}
                liked={app.liked.has(track.id)}
                onPlay={(t) => app.playTrack(t, tracks)}
                onNext={app.enqueueNextTrack}
                onLike={app.toggleLike}
              />
            ))}
          </ul>
        ) : (
          <EmptyState text="没有找到相关歌曲" icon={<Search size={20} />} />
        )
      ) : playlists.length ? (
        <div className="pl-grid">
          {playlists.map((pl) => (
            <PlaylistCard
              key={pl.id}
              playlist={pl}
              onOpen={(p) => app.navigate({ kind: 'playlist', platform: p.platform, rawId: p.rawId })}
            />
          ))}
        </div>
      ) : (
        <EmptyState text="没有找到相关歌单" icon={<Search size={20} />} />
      )}
    </div>
  );
}
