import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import App from './App';
import './styles/tokens.css';
import './styles/global.css';
import './styles/desktop.css';
import './styles/immersive.css';
import './styles/mobile.css';
import './styles/dialogs.css';

const root = document.getElementById('root');
if (!root) throw new Error('无法打开主窗口');
createRoot(root).render(<App />);
