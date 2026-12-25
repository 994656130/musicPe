import { useApp } from '../state/store';
import { HomePage } from './HomePage';
import { SearchPage } from './SearchPage';
import { ChartsPage } from './ChartsPage';
import { RecentPage } from './RecentPage';
import { CachePage } from './CachePage';
import { PlaylistPage } from './PlaylistPage';
import { MyPage } from './MyPage';

export function PageView() {
  const { page } = useApp();
  switch (page.kind) {
    case 'home':
      return <HomePage />;
    case 'my':
      return <MyPage />;
    case 'search':
      return <SearchPage />;
    case 'charts':
      return <ChartsPage />;
    case 'recent':
      return <RecentPage />;
    case 'cache':
      return <CachePage />;
    case 'playlist':
      return page.platform && page.rawId ? (
        <PlaylistPage platform={page.platform} rawId={page.rawId} />
      ) : (
        <HomePage />
      );
  }
}
