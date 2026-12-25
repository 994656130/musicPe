export function HomeSkeleton() {
  return (
    <div className="skel-stage" aria-busy="true" aria-label="加载首页内容">
      <div className="skel skel-hero">
        <div className="skel-hero-left">
          <div className="skel-line skel-hero-title" />
          <div className="skel-line skel-hero-sub" />
          <div className="skel-line skel-hero-pill" />
        </div>
        <div className="skel-hero-art">
          <div className="skel-hero-card back" />
          <div className="skel-hero-card front" />
        </div>
      </div>

      <section className="section">
        <div className="section-head">
          <div className="skel skel-line skel-h2" />
        </div>
        <div className="listen-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skel-listen-item">
              <div className="skel skel-listen-cover" />
              <div className="skel-listen-text">
                <div className="skel skel-line w68" />
                <div className="skel skel-line sm w44" />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <div className="skel skel-line skel-h2 wide" />
        </div>
        <div className="pl-row">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="skel-pl-card">
              <div className="skel skel-pl-cover" />
              <div className="skel skel-line w86" />
              <div className="skel skel-line sm w56" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function MobileHomeSkeleton() {
  return (
    <div className="skel-stage" aria-busy="true" aria-label="加载首页内容">
      <div className="m-duo">
        <div className="skel skel-m-tile" />
        <div className="skel skel-m-tile" />
      </div>

      <section className="m-section">
        <div className="skel skel-line skel-h2" />
        <div className="m-listen-row">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="m-listen-card">
              <div className="skel m-listen-cover" />
              <div className="skel skel-line w80" />
              <div className="skel skel-line sm w52" />
            </div>
          ))}
        </div>
      </section>

      <section className="m-section">
        <div className="skel skel-line skel-h2" />
        <div className="m-pl-grid">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="skel-pl-card">
              <div className="skel skel-pl-cover" />
              <div className="skel skel-line w84" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function PlaylistGridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className="pl-grid skel-stage" aria-busy="true" aria-label="加载列表">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skel-pl-card">
          <div className="skel skel-pl-cover" />
          <div className="skel skel-line w84" />
          <div className="skel skel-line sm w52" />
        </div>
      ))}
    </div>
  );
}

export function TrackListSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="track-list skel-stage" aria-busy="true" aria-label="加载歌曲列表">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skel-track-row">
          <div className="skel skel-line sm skel-idx" />
          <div className="skel skel-track-cover" />
          <div className="skel-listen-text">
            <div className={`skel skel-line ${i % 3 === 0 ? 'w58' : i % 3 === 1 ? 'w72' : 'w48'}`} />
            <div className={`skel skel-line sm ${i % 2 === 0 ? 'w36' : 'w44'}`} />
          </div>
          <div className="skel skel-line sm skel-dur" />
        </div>
      ))}
    </div>
  );
}

export function PlaylistSkeleton() {
  return (
    <div className="skel-stage" aria-busy="true" aria-label="加载歌单">
      <header className="pl-head">
        <div className="skel pl-head-cover" />
        <div className="pl-head-text skel-pl-head-text">
          <div className="skel skel-line skel-pl-title" />
          <div className="skel skel-line sm w48" />
          <div className="skel skel-line sm w76" />
          <div className="skel skel-line skel-hero-pill" />
        </div>
      </header>
      <TrackListSkeleton count={8} />
    </div>
  );
}

export function SidebarPlaylistsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className="side-list skel-stage" aria-busy="true" aria-label="加载歌单">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="side-item side-pl skel-side-item">
          <div className="skel side-thumb" />
          <div className={`skel skel-line sm ${i % 2 === 0 ? 'w72' : 'w56'}`} />
        </div>
      ))}
    </div>
  );
}

export function FallbackSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="fb-list skel-stage" aria-busy="true" aria-label="查找可用音源">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="fb-row skel-fb-row">
          <div className="skel fb-cover" />
          <div className="skel-listen-text">
            <div className={`skel skel-line ${i % 2 === 0 ? 'w62' : 'w48'}`} />
            <div className="skel skel-line sm w44" />
          </div>
          <div className="skel skel-line sm skel-dur" />
        </div>
      ))}
    </div>
  );
}

const LYRIC_BAR_WIDTHS = ['58%', '44%', '74%', '62%', '48%', '66%'];

export function LyricsSkeleton() {
  return (
    <div className="lyrics-scroll" aria-busy="true" aria-label="歌词加载中">
      <div className="lyrics-inner lyrics-skel">
        {LYRIC_BAR_WIDTHS.map((width, i) => (
          <div
            key={i}
            className="lyric-skel-bar"
            style={{ width, animationDelay: `${i * 110}ms` }}
          />
        ))}
      </div>
    </div>
  );
}
