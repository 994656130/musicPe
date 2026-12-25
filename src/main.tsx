import { createRoot } from 'react-dom/client';
import App from './App';
import './style.css';

const root = document.getElementById('root');
if (!root) throw new Error('无法打开主窗口');
createRoot(root).render(<App />);
